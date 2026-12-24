import * as THREE from 'three';
import type { QualityTier } from '../../types';

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Half-resolution bright-extract pass isolating ONLY incandescent embers,
// sunlit deckled rims, and glass specular pinpoints (never dark ink or lyrics).
const BRIGHT_EXTRACT_FRAG = /* glsl */ `
uniform sampler2D uSceneTex;
uniform float uThreshold;
uniform float uKnee;

varying vec2 vUv;

void main() {
  vec3 col = texture2D(uSceneTex, vUv).rgb;
  // Guard against any NaN/Inf in half-float targets
  col = clamp(col, vec3(0.0), vec3(12.0));

  float peak = max(col.r, max(col.g, col.b));
  float soft = peak - uThreshold + uKnee;
  soft = clamp(soft, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-5);
  float contrib = max(soft, peak - uThreshold) / max(peak, 1e-4);

  gl_FragColor = vec4(col * max(contrib, 0.0), 1.0);
}
`;

// Separable Gaussian blur pass (5-tap bilinear-equivalent wide kernel)
const BLUR_FRAG = /* glsl */ `
uniform sampler2D uTex;
uniform vec2 uDirection;
uniform vec2 uTexelSize;

varying vec2 vUv;

void main() {
  vec2 stepUv = uDirection * uTexelSize;
  vec3 sum = texture2D(uTex, vUv).rgb * 0.2270270270;
  sum += texture2D(uTex, vUv + stepUv * 1.3846153846).rgb * 0.3162162162;
  sum += texture2D(uTex, vUv - stepUv * 1.3846153846).rgb * 0.3162162162;
  sum += texture2D(uTex, vUv + stepUv * 3.2307692308).rgb * 0.0702702703;
  sum += texture2D(uTex, vUv - stepUv * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// Full-resolution composite: linear scene + selective bloom -> ACES Filmic ->
// subtle 35mm micro-grain -> gentle outer vignette -> sRGB output encoding
const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D uSceneTex;
uniform sampler2D uBloomTex;
uniform sampler2D uDepth;
uniform vec4 uLens;
uniform vec2 uPixel;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uTime;
uniform float uGrainAmount;

varying vec2 vUv;

vec3 acesFilmic(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float filmHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 sceneCol = clamp(texture2D(uSceneTex, vUv).rgb, vec3(0.0), vec3(16.0));
  if (uLens.w > .001) {
    // Thin lens circle of confusion. Gather across a small circular aperture
    // only when the paper actually leaves the calibrated plane of focus.
    float z = texture2D(uDepth,vUv).x;
    float distance = uLens.x * uLens.y / (uLens.y - z * (uLens.y - uLens.x));
    float defocus = abs(1. - uLens.z / distance);
    float radius = min(7., 65. * max(0., defocus - .014)) * uLens.w;
    if (radius > .12) {
      vec3 sum = sceneCol;
      vec2 dir = vec2(1.,0.);
      for (int i = 0; i < 12; i++) {
        dir = mat2(-.73737,.67549,-.67549,-.73737) * dir;
        vec2 p = dir * radius * sqrt((float(i) + .5) / 12.) * uPixel;
        sum += texture2D(uSceneTex,vUv + p).rgb;
      }
      sceneCol = mix(sceneCol, sum / 13., smoothstep(.12,.75,radius));
    }
  }
  vec3 bloomCol = clamp(texture2D(uBloomTex, vUv).rgb, vec3(0.0), vec3(8.0));

  vec3 hdr = (sceneCol + bloomCol * uBloomStrength) * uExposure;
  vec3 mapped = acesFilmic(hdr);

  // Subtle 35mm darkroom micro-grain (strongest in mids, gentle in deep shadows & highlights)
  float luma = dot(mapped, vec3(0.299, 0.587, 0.114));
  float grainWeight = smoothstep(0.0, 0.105, luma) * (1.0 - smoothstep(0.48, 0.96, luma));
  float grain = (filmHash(gl_FragCoord.xy + fract(uTime * 17.3) * 113.0) - 0.5) * uGrainAmount;
  mapped = clamp(mapped + grain * (0.06 + 0.94 * grainWeight), 0.0, 1.0);

  // Gentle radial outer vignette framing the walnut desk without darkening lyrics
  vec2 centered = (vUv - 0.5) * vec2(1.06, 1.02);
  float r = length(centered);
  float vig = 1.0 - smoothstep(0.29, 0.81, r) * 0.34;
  mapped *= vig;

  gl_FragColor = vec4(mapped, 1.0);
  #include <colorspace_fragment>
}
`;

function createHalfFloatTarget(
  width: number,
  height: number,
  samples: number,
  depthBuffer: boolean,
): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer,
    stencilBuffer: false,
    samples,
  });
}

/**
 * Custom WebGL2 HDR post-processing pipeline:
 * 1) HalfFloatType offscreen scene target (MSAA 4x on ultra/high with clean fallback to 0)
 * 2) Half-res bright-extract pass (threshold 1.06, knee 0.35)
 * 3) Separable half-res Gaussian ping-pong blur
 * 4) Full-res ACES Filmic composite with 35mm micro-grain, subtle vignette & output colorspace
 */
export class HdrPostComposer {
  public readonly isAvailable: boolean;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly quadScene: THREE.Scene;
  private readonly quadCam: THREE.OrthographicCamera;
  private readonly quadMesh: THREE.Mesh;

  private readonly brightMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly compositeMat: THREE.ShaderMaterial;

  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private bloomRT_A: THREE.WebGLRenderTarget | null = null;
  private bloomRT_B: THREE.WebGLRenderTarget | null = null;

  private qualityTier: QualityTier;
  private width: number;
  private height: number;
  private halfWidth: number;
  private halfHeight: number;
  private activeSamples = 0;

  constructor(
    renderer: THREE.WebGLRenderer,
    pixelWidth: number,
    pixelHeight: number,
    qualityTier: QualityTier,
  ) {
    this.renderer = renderer;
    this.qualityTier = qualityTier;
    this.width = Math.max(1, Math.round(pixelWidth));
    this.height = Math.max(1, Math.round(pixelHeight));
    this.halfWidth = Math.max(1, Math.floor(this.width * 0.5));
    this.halfHeight = Math.max(1, Math.floor(this.height * 0.5));

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene = new THREE.Scene();

    this.brightMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BRIGHT_EXTRACT_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSceneTex: { value: null },
        uThreshold: { value: 1.06 },
        uKnee: { value: 0.35 },
      },
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLUR_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTex: { value: null },
        uDirection: { value: new THREE.Vector2(1, 0) },
        uTexelSize: { value: new THREE.Vector2(1 / this.halfWidth, 1 / this.halfHeight) },
      },
    });

    this.compositeMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uSceneTex: { value: null },
        uBloomTex: { value: null },
        uDepth: { value: null },
        uLens: { value: new THREE.Vector4() },
        uPixel: { value: new THREE.Vector2() },
        uBloomStrength: { value: 0.42 },
        uExposure: { value: 1.05 },
        uTime: { value: 0 },
        uGrainAmount: { value: 0.010 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.compositeMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    this.isAvailable = this.allocateTargets();
  }

  private checkTargetComplete(rt: THREE.WebGLRenderTarget): boolean {
    const gl = this.renderer.getContext();
    const prevTarget = this.renderer.getRenderTarget();
    try {
      this.renderer.setRenderTarget(rt);
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      this.renderer.setRenderTarget(prevTarget);
      return status === gl.FRAMEBUFFER_COMPLETE;
    } catch {
      this.renderer.setRenderTarget(prevTarget);
      return false;
    }
  }

  private allocateTargets(): boolean {
    const gl = this.renderer.getContext();
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    if (!isWebGL2) return false;

    const extColorBufferFloat =
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    if (!extColorBufferFloat) return false;

    const maxSamples = this.renderer.capabilities.maxSamples || 0;
    const wantMsaa =
      (this.qualityTier === 'ultra' || this.qualityTier === 'high') && maxSamples >= 4 && this.width * this.height < 3_000_000;

    // Safely attempt samples: 4 on ultra/high, falling back cleanly to 0 without console errors
    const candidateSamples = wantMsaa ? [4, 0] : [0];
    let sceneTarget: THREE.WebGLRenderTarget | null = null;
    let chosenSamples = 0;

    for (const s of candidateSamples) {
      const candidate = createHalfFloatTarget(this.width, this.height, s, true);
      candidate.depthTexture = new THREE.DepthTexture(this.width, this.height, THREE.UnsignedIntType);
      if (this.checkTargetComplete(candidate)) {
        sceneTarget = candidate;
        chosenSamples = s;
        break;
      }
      candidate.dispose();
    }

    if (!sceneTarget) return false;

    const rtA = createHalfFloatTarget(this.halfWidth, this.halfHeight, 0, false);
    const rtB = createHalfFloatTarget(this.halfWidth, this.halfHeight, 0, false);

    if (!this.checkTargetComplete(rtA) || !this.checkTargetComplete(rtB)) {
      sceneTarget.dispose();
      rtA.dispose();
      rtB.dispose();
      return false;
    }

    this.sceneRT?.dispose();
    this.bloomRT_A?.dispose();
    this.bloomRT_B?.dispose();

    this.sceneRT = sceneTarget;
    this.bloomRT_A = rtA;
    this.bloomRT_B = rtB;
    this.activeSamples = chosenSamples;

    this.blurMat.uniforms.uTexelSize.value.set(1 / this.halfWidth, 1 / this.halfHeight);
    return true;
  }

  public getSamples(): number {
    return this.activeSamples;
  }

  public setQualityTier(tier: QualityTier): void {
    if (this.qualityTier === tier) return;
    this.qualityTier = tier;
    if (this.isAvailable) {
      this.allocateTargets();
    }
  }

  public resize(pixelWidth: number, pixelHeight: number): void {
    const w = Math.max(1, Math.round(pixelWidth));
    const h = Math.max(1, Math.round(pixelHeight));
    if (w === this.width && h === this.height) return;

    this.width = w;
    this.height = h;
    this.halfWidth = Math.max(1, Math.floor(w * 0.5));
    this.halfHeight = Math.max(1, Math.floor(h * 0.5));

    if (!this.sceneRT || !this.bloomRT_A || !this.bloomRT_B) return;

    this.sceneRT.setSize(this.width, this.height);
    this.bloomRT_A.setSize(this.halfWidth, this.halfHeight);
    this.bloomRT_B.setSize(this.halfWidth, this.halfHeight);
    this.blurMat.uniforms.uTexelSize.value.set(1 / this.halfWidth, 1 / this.halfHeight);
  }

  public render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    timeSec: number,
    bloomStrength = 0.42,
    focusDistance = 0,
    aperture = 0,
  ): void {
    if (!this.isAvailable || !this.sceneRT || !this.bloomRT_A || !this.bloomRT_B) {
      this.renderer.render(scene, camera);
      return;
    }

    const prevToneMapping = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // 1. Render linear HDR scene into HalfFloat offscreen render target
    this.renderer.setRenderTarget(this.sceneRT);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    // 2. Half-res bright-extract pass (only embers, deckled rim & glass glints > 1.06)
    this.quadMesh.material = this.brightMat;
    this.brightMat.uniforms.uSceneTex.value = this.sceneRT.texture;
    this.renderer.setRenderTarget(this.bloomRT_A);
    this.renderer.render(this.quadScene, this.quadCam);

    // 3. Separable Gaussian blur ping-pong (2 iterations on ultra/high, 1 on medium)
    const iterations = this.qualityTier === 'ultra' || this.qualityTier === 'high' ? 2 : 1;
    this.quadMesh.material = this.blurMat;

    for (let i = 0; i < iterations; i++) {
      // Horizontal
      this.blurMat.uniforms.uTex.value = this.bloomRT_A.texture;
      this.blurMat.uniforms.uDirection.value.set(1.0 + i * 0.45, 0.0);
      this.renderer.setRenderTarget(this.bloomRT_B);
      this.renderer.render(this.quadScene, this.quadCam);

      // Vertical
      this.blurMat.uniforms.uTex.value = this.bloomRT_B.texture;
      this.blurMat.uniforms.uDirection.value.set(0.0, 1.0 + i * 0.45);
      this.renderer.setRenderTarget(this.bloomRT_A);
      this.renderer.render(this.quadScene, this.quadCam);
    }

    // 4. Composite full-res HDR + selective bloom -> ACES Filmic -> micro-grain -> vignette
    this.quadMesh.material = this.compositeMat;
    this.compositeMat.uniforms.uSceneTex.value = this.sceneRT.texture;
    this.compositeMat.uniforms.uBloomTex.value = this.bloomRT_A.texture;
    this.compositeMat.uniforms.uBloomStrength.value = bloomStrength;
    this.compositeMat.uniforms.uTime.value = timeSec;
    const u = this.compositeMat.uniforms;
    u.uDepth.value = this.sceneRT.depthTexture;
    u.uLens.value.set(camera.near, camera.far, focusDistance, aperture);
    const scale = Math.max(1, Math.min(this.width, this.height) / 960);
    u.uPixel.value.set(scale / this.width, scale / this.height);

    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);

    this.renderer.toneMapping = prevToneMapping;
  }

  public dispose(): void {
    this.sceneRT?.dispose();
    this.bloomRT_A?.dispose();
    this.bloomRT_B?.dispose();
    this.quadGeo.dispose();
    this.brightMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
  }
}
