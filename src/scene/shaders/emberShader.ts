import * as THREE from 'three';

const EMBER_VERTEX_SHADER = /* glsl */ `
attribute vec3 aAnchor;
attribute float aPhase;
attribute float aSpeed;
attribute float aSize;

uniform float uTime;
uniform float uBurn;
uniform float uEmberIntensity;
uniform float uPixelRatio;
uniform float uPageWidth;
uniform float uPageHeight;

varying float vLife;
varying float vHeat;

void main() {
  float life = fract(aPhase + uTime * aSpeed);
  vLife = life;

  // Track diagonal lower-right burn front as burn progresses
  float progress = clamp(uBurn, 0.0, 0.82);
  vec2 uv = clamp(aAnchor.xy + vec2(-progress * 0.32, progress * 0.22), vec2(0.05), vec2(0.99));

  vec3 pos = vec3(
    (uv.x - 0.5) * uPageWidth,
    (uv.y - 0.5) * uPageHeight,
    aAnchor.z + 0.05
  );

  // Drift gently up-right along thermal curl while cooling
  float sway = sin(uTime * 1.9 + aPhase * 12.566) * 0.08 * life;
  pos.x += life * (0.18 + 0.14 * sin(aPhase * 19.0)) + sway;
  pos.y += life * (0.58 + 0.26 * aSpeed);
  pos.z += life * 0.22 + sin(life * 3.14159265) * 0.07;

  // Peak brightness shortly after detachment, fading to dim soot
  float fadeIn = smoothstep(0.0, 0.12, life);
  float fadeOut = 1.0 - smoothstep(0.32, 1.0, life);
  vHeat = fadeIn * fadeOut * uEmberIntensity;

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;

  float distScale = 26.0 / max(-mvPos.z, 0.5);
  gl_PointSize = aSize * uPixelRatio * distScale * (0.55 + 0.45 * fadeOut);
}
`;

const EMBER_FRAGMENT_SHADER = /* glsl */ `
varying float vLife;
varying float vHeat;

void main() {
  if (vHeat < 0.01) discard;

  vec2 c = gl_PointCoord - vec2(0.5);
  float r = length(c) * 2.0;
  if (r > 1.0) discard;

  float glow = pow(1.0 - r, 2.1);
  // Cool from bright amber-gold (#ffbe55) through deep orange (#ff5a10) to fading soot
  vec3 hot = vec3(1.0, 0.78, 0.34);
  vec3 warm = vec3(1.0, 0.36, 0.06);
  vec3 soot = vec3(0.24, 0.11, 0.05);
  vec3 col = mix(hot, warm, smoothstep(0.08, 0.48, vLife));
  col = mix(col, soot, smoothstep(0.55, 0.95, vLife));

  gl_FragColor = vec4(col * (1.2 + glow * 0.9), glow * vHeat * 0.92);
}
`;

export interface EmberSystem {
  points: THREE.Points;
  update: (timeSec: number, emberIntensity: number, burnAmount: number, pixelRatio: number) => void;
  dispose: () => void;
}

/**
 * 24 tiny deterministic incandescent ember flecks detaching from the active burn front
 * and drifting gently up-right while cooling from amber-gold to soot.
 */
export function createEmberSystem(pageWidth: number, pageHeight: number, count = 24): EmberSystem {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const anchors = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  const sizes = new Float32Array(count);

  // Deterministic pseudo-random helper (no Math.random so captures are reproducible)
  const det = (i: number, salt: number) => {
    const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453123;
    return x - Math.floor(x);
  };

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const u = 0.72 + t * 0.25 + (det(i, 1) - 0.5) * 0.05;
    const v = 0.04 + t * 0.26 + (det(i, 2) - 0.5) * 0.05;
    anchors[i * 3 + 0] = u;
    anchors[i * 3 + 1] = v;
    anchors[i * 3 + 2] = 0.04 + det(i, 3) * 0.06;

    positions[i * 3 + 0] = (u - 0.5) * pageWidth;
    positions[i * 3 + 1] = (v - 0.5) * pageHeight;
    positions[i * 3 + 2] = 0.06;

    phases[i] = det(i, 4);
    speeds[i] = 0.22 + det(i, 5) * 0.26;
    sizes[i] = 0.55 + det(i, 6) * 0.72;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aAnchor', new THREE.BufferAttribute(anchors, 3));
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader: EMBER_VERTEX_SHADER,
    fragmentShader: EMBER_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBurn: { value: 0 },
      uEmberIntensity: { value: 0 },
      uPixelRatio: { value: 1 },
      uPageWidth: { value: pageWidth },
      uPageHeight: { value: pageHeight },
    },
  });

  const points = new THREE.Points(geometry, material);
  points.name = 'burn-ember-flecks';
  points.renderOrder = 14;
  points.frustumCulled = false;
  points.visible = false;

  return {
    points,
    update(timeSec: number, emberIntensity: number, burnAmount: number, pixelRatio: number) {
      if (emberIntensity <= 0.01) {
        points.visible = false;
        material.uniforms.uEmberIntensity.value = 0;
        return;
      }
      points.visible = true;
      material.uniforms.uTime.value = timeSec;
      material.uniforms.uBurn.value = burnAmount;
      material.uniforms.uEmberIntensity.value = THREE.MathUtils.clamp(emberIntensity, 0, 1);
      material.uniforms.uPixelRatio.value = pixelRatio;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
