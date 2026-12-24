import * as THREE from 'three';
import type { QualityTier } from '../types';

const MAX_MOTES = 140;

const MOTES_PER_TIER: Record<QualityTier, number> = {
  ultra: 140,
  high: 100,
  medium: 60,
  low: 0,
};

const DUST_VERTEX_SHADER = /* glsl */ `
attribute float aSeed;
attribute float aSpeed;
attribute float aSize;

uniform float uTime;
uniform float uPixelRatio;
uniform float uSunShaftAngle;
uniform float uIntensity;

varying float vAlpha;
varying float vWarmthMix;
varying float vDefocus;

void main() {
  // Lazy curved laminar drift hovering above the journal & desk
  float t = uTime * aSpeed;
  float phase = aSeed * 6.2831853;
  vec3 pos = position;

  pos.x += sin(t * 0.42 + phase) * 0.42 + cos(t * 0.19 + phase * 1.7) * 0.24;
  pos.y += cos(t * 0.34 + phase * 1.3) * 0.30 + sin(t * 0.16 + phase * 0.8) * 0.18;
  pos.z += sin(t * 0.51 + phase * 2.1) * 0.14;

  // Determine how strongly this speck sits inside the diagonal warm amber sunlight shaft
  float sunRad = abs(uSunShaftAngle);
  if (sunRad < 0.25) sunRad = 0.62;
  vec2 beamAxis = vec2(cos(sunRad), sin(sunRad));
  vec2 beamPerp = vec2(-beamAxis.y, beamAxis.x);

  vec2 beamOrigin = vec2(0.25, 0.25);
  float perpDist = dot(pos.xy - beamOrigin, beamPerp);
  float alongDist = dot(pos.xy - beamOrigin, beamAxis);

  float beamMask = 1.0 - smoothstep(0.65, 2.35, abs(perpDist));
  float alongMask = smoothstep(-5.2, 3.8, alongDist);

  // Subtle slow shimmer like tumbling sunlit fibers
  float twinkle = 0.62 + 0.38 * sin(uTime * (0.9 + aSpeed * 1.4) + phase * 5.3);

  // Brightest inside the diagonal amber sunbeam, near-invisible in midnight-petrol shadows
  float visibility = mix(0.035, 1.0, beamMask * (0.48 + 0.52 * alongMask));
  vAlpha = visibility * twinkle * uIntensity * (0.35 + 0.65 * fract(aSeed * 13.7));
  vWarmthMix = clamp(beamMask * 0.85 + 0.15, 0.0, 1.0);

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  // Gentle depth-based point size with subtle bokeh feel close to camera
  // Close fibres lose contrast and broaden softly beyond the focal plane.
  vDefocus = smoothstep(.50,2.14,pos.z);
  vAlpha *= mix(1.03,.41,vDefocus);
  float distScale = 24.0 / max(-mvPos.z, 0.8);
  gl_PointSize = clamp(aSize * uPixelRatio * distScale * (1.+vDefocus*1.85), 1.0, 38.0);
}
`;

const DUST_FRAGMENT_SHADER = /* glsl */ `
uniform float uWarmth;
uniform float uHdrBoost;

varying float vAlpha;
varying float vWarmthMix;
varying float vDefocus;

void main() {
  if (vAlpha < 0.008) discard;

  vec2 c = gl_PointCoord - vec2(0.5);
  float r = length(c) * 2.0;
  if (r > 1.0) discard;

  // Soft radial lens-defocused glowing dust speck
  float soft = pow(1.0 - r, 2.35);
  float hotCore = exp(-r * r * 6.5) * 0.55;
  float disc = (1.-smoothstep(.35,.92,r))*.35;
  float mask = mix(soft + hotCore,disc,vDefocus);

  vec3 coolSpeck = vec3(0.52, 0.72, 0.74);
  vec3 goldSpeck = mix(vec3(1.0, 0.82, 0.46), vec3(1.22, 0.88, 0.42), clamp(uWarmth, 0.0, 1.0));
  vec3 col = mix(coolSpeck, goldSpeck, vWarmthMix) * (1.0 + hotCore * uHdrBoost);

  gl_FragColor = vec4(col, mask * vAlpha * .57);
}
`;

function det(i: number, salt: number): number {
  const x = Math.sin(i * 91.73 + salt * 317.19) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Floating golden dust motes drifting across the volume above the journal & walnut desk.
 * Brightest inside the diagonal warm amber sunlight shaft, fading smoothly into the
 * midnight-petrol shadows. Strictly 0 motes on `low` tier or `reducedMotion`.
 */
export class DustMotes {
  public readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;

  constructor(qualityTier: QualityTier) {
    this.geometry = new THREE.BufferGeometry();

    const positions = new Float32Array(MAX_MOTES * 3);
    const seeds = new Float32Array(MAX_MOTES);
    const speeds = new Float32Array(MAX_MOTES);
    const sizes = new Float32Array(MAX_MOTES);

    for (let i = 0; i < MAX_MOTES; i++) {
      // Cluster slightly more motes near the upper-right to lower-left sunlit diagonal
      const u = det(i, 1) * 2 - 1;
      const v = det(i, 2) * 2 - 1;
      const bias = det(i, 7) > 0.35 ? 0.68 : 1.0;
      positions[i * 3 + 0] = u * 4.6 * bias + 0.15;
      positions[i * 3 + 1] = v * 2.9 * bias + 0.1;
      positions[i * 3 + 2] = 0.08 + det(i, 3) * 2.15;

      seeds[i] = det(i, 4);
      speeds[i] = 0.18 + det(i, 5) * 0.32;
      sizes[i] = 0.48 + Math.pow(det(i, 6), 2.2) * 1.45;
    }

    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.geometry.setDrawRange(0, MOTES_PER_TIER[qualityTier]);

    this.material = new THREE.ShaderMaterial({
      vertexShader: DUST_VERTEX_SHADER,
      fragmentShader: DUST_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uSunShaftAngle: { value: -0.58 },
        uIntensity: { value: 0 },
        uWarmth: { value: 0.85 },
        uHdrBoost: { value: 0.72 },
      },
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'sunbeam-dust-motes';
    this.points.renderOrder = 13;
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  public setPixelRatio(dpr: number): void {
    this.material.uniforms.uPixelRatio.value = dpr;
  }

  public setHdrPipeline(enabled: boolean): void {
    this.material.uniforms.uHdrBoost.value = enabled ? 0.82 : 0.25;
  }

  public update(
    timeSec: number,
    intensity: number,
    warmth: number,
    qualityTier: QualityTier,
    reducedMotion: boolean,
    sunShaftAngle = -0.58,
  ): void {
    const count = reducedMotion ? 0 : MOTES_PER_TIER[qualityTier];
    if (count === 0 || intensity <= 0.008) {
      this.points.visible = false;
      this.material.uniforms.uIntensity.value = 0;
      return;
    }

    this.points.visible = true;
    this.geometry.setDrawRange(0, count);
    this.material.uniforms.uTime.value = timeSec;
    this.material.uniforms.uIntensity.value = THREE.MathUtils.clamp(intensity, 0, 1);
    this.material.uniforms.uWarmth.value = THREE.MathUtils.clamp(warmth, 0, 1);
    this.material.uniforms.uSunShaftAngle.value = sunShaftAngle;
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
