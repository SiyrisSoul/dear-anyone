import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { burnSource, BURN_SOURCE_GLSL } from './burnSource.glsl';

const SMOKE_VERTEX_SHADER = /* glsl */ `
${BURN_SOURCE_GLSL}
attribute float aAngle;
varying vec2 vUv;
varying float vSeed;
attribute float aSeed;

void main() {
  vUv = uv;
  vSeed = aSeed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + charSource(aAngle), 1.0);
}
`;

const SMOKE_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uWarmth;
uniform float uHdrPipeline;

varying vec2 vUv;
varying float vSeed;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.03 + vec2(7.3, 13.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;

  // Vertical taper: anchored smoothly at bottom ember seam, dissolving upward
  float vFade = smoothstep(0.0, 0.16, uv.y) * (1.0 - smoothstep(0.42, 1.0, uv.y));
  // Horizontal curling ribbon center (matches delicate rising silk ribbon in track 1 art)
  float drift = sin(uv.y * 4.4 - uTime * 0.72 + vSeed * 6.28318) * (0.09 + 0.12 * uv.y);
  float nShift = (fbm(vec2(uv.x * 2.8 + vSeed * 5.1, uv.y * 3.1 - uTime * 0.34)) - 0.5) * 0.38;
  float ribbonX = uv.x - 0.5 + drift + nShift * (0.35 + uv.y * 0.75);

  float width = mix(0.052, 0.21, uv.y);
  float core = exp(-pow(abs(ribbonX) / width, 2.0));
  float wisp = fbm(vec2(uv.x * 4.5 + vSeed * 3.2, uv.y * 5.2 - uTime * 0.42));
  float strand = smoothstep(0.26, 0.78, wisp);

  // Delicate outer wisps + crisp subtle veil
  float narrow = exp(-pow(abs(ribbonX + nShift * 0.45) / (width * 0.22), 2.0));
  float alpha = (core * 0.51 + narrow * 0.49) * vFade * (0.42 + 0.58 * strand) * uOpacity;
  if (alpha < 0.004) discard;

  // Warm amber sunlit rim lighting catching upper-right edge wisps + bounce tint at base
  vec3 coolSmoke = vec3(0.58, 0.68, 0.72);
  vec3 warmBase = vec3(1.10, 0.64, 0.30);
  vec3 sunlitRim = mix(vec3(1.0, 0.80, 0.48), vec3(1.24, 0.90, 0.52), uHdrPipeline);
  float baseMix = (1.0 - smoothstep(0.0, 0.42, uv.y)) * clamp(uWarmth, 0.0, 1.0) * 0.68;
  float edgeRim = smoothstep(0.18, 0.65, abs(ribbonX) / max(width, 0.05)) * smoothstep(0.10, 0.55, uv.y) * smoothstep(0.25, 0.9, uv.x);
  vec3 col = mix(coolSmoke, warmBase, baseMix);
  col = mix(col, sunlitRim, edgeRim * clamp(uWarmth, 0.0, 1.0) * 0.58);

  gl_FragColor = vec4(col, alpha);
}
`;

export interface SmokeSystem {
  mesh: THREE.Mesh;
  setHdrPipeline: (enabled: boolean) => void;
  update: (timeSec: number, smokeIntensity: number, warmth: number) => void;
  dispose: () => void;
}

/**
 * Sparse translucent curling smoke wisps anchored along the active lower-right burn front.
 * Uses 8 soft layered shader quads with depthWrite: false, matching the delicate ribbon
 * rising along the right margin of I-Wrote-You-Here-Instead.jpg.
 */
export function createSmokeSystem(leaf: THREE.ShaderMaterial, wispCount = 8): SmokeSystem {

  const material = new THREE.ShaderMaterial({
    vertexShader: SMOKE_VERTEX_SHADER,
    fragmentShader: SMOKE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: {
      ...burnSource(leaf),
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uWarmth: { value: 0.75 },
      uHdrPipeline: { value: 0.0 },
    },
  });

  const ribbons: THREE.PlaneGeometry[] = [];

  for (let i = 0; i < wispCount; i++) {
    const t = wispCount > 1 ? i / (wispCount - 1) : 0.5;
    const width = 0.48 + (i % 3) * 0.16;
    const height = 1.65 + (i % 4) * 0.34;
    const geom = new THREE.PlaneGeometry(width, height, 1, 1);

    // Per-wisp deterministic seed attribute for varied curl phases
    const seedVal = 0.17 + i * 0.31;
    const seedArr = new Float32Array(geom.attributes.position.count).fill(seedVal);
    geom.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 1));
    geom.setAttribute('aAngle', new THREE.BufferAttribute(new Float32Array(4).fill(.13 + t * 1.34), 1));
    geom.translate(0, height * .46, 0);
    geom.rotateZ(-.06 + (i % 2 === 0 ? .04 : -.04));
    geom.rotateX(.17);
    ribbons.push(geom);
  }

  const mesh = new THREE.Mesh(mergeGeometries(ribbons), material);
  for (const ribbon of ribbons) ribbon.dispose();
  mesh.name = 'burn-smoke-wisps';
  mesh.renderOrder = 12;
  mesh.frustumCulled = false;
  mesh.visible = false;

  return {
    mesh,
    setHdrPipeline(enabled: boolean) {
      material.uniforms.uHdrPipeline.value = enabled ? 1.0 : 0.0;
    },
    update(timeSec: number, smokeIntensity: number, warmth: number) {
      if (smokeIntensity <= 0.01) {
        mesh.visible = false;
        material.uniforms.uOpacity.value = 0;
        return;
      }

      mesh.visible = true;
      material.uniforms.uTime.value = timeSec;
      // Subtle translucent veil ~0.12-0.22 max alpha so text & edge remain crystal clear
      material.uniforms.uOpacity.value = THREE.MathUtils.clamp(smokeIntensity, 0, 1) * 0.185;
      material.uniforms.uWarmth.value = warmth;
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
