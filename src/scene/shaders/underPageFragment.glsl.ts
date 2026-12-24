import { WINDOW_GLSL } from './window.glsl';
import { STOCK_LIGHT_GLSL } from './stockLight.glsl';
import { FOLD_GLSL } from './fold.glsl';
import { BURN_FIELD_GLSL } from './burnField.glsl';

/**
 * Renders the real next sheet underneath the burning / turning active page.
 * Evaluates the upper sheet's exact computeBurnArrival shifted opposite the
 * sunlight vector so the curled charred rim casts a grounded physical shadow.
 */
export const UNDER_PAGE_FRAGMENT_SHADER = /* glsl */ `
${BURN_FIELD_GLSL}
${FOLD_GLSL}
${WINDOW_GLSL}

uniform sampler2D uUnderTex;
uniform sampler2D uProtectTex;
uniform float uBurn;
uniform float uEdgeBurn;
uniform float uBurnSeed;
uniform float uLightShaftAngle;
uniform float uLightShaftWarmth;
uniform float uAmbientCoolness;
uniform float uCoverAlignBlend;
uniform float uTurnProgress;
uniform float uIncomingTurnShadow;
uniform float uEmberIntensity;
uniform float uTime;
uniform float uHdrPipeline;
uniform vec2 uLightDir;

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;

vec3 safeNormalize(vec3 v, vec3 fallback) {
  float l = length(v);
  return (l > 1e-5) ? (v / l) : fallback;
}

vec2 safeNormalize2(vec2 v, vec2 fallback) {
  float l = length(v);
  return (l > 1e-5) ? (v / l) : fallback;
}

${STOCK_LIGHT_GLSL}

void main() {
  vec2 uv = clamp(vUv, 0.0, 1.0);

  if (paperEdge(uv, uBurnSeed + 2.71, 0.1) < 0.0) discard;

  vec3 albedo = texture2D(uUnderTex, uv).rgb;

  // Sweep shadow during page-turn / outgoing curl so lower page emerges gracefully
  float turnShadow = 1.0;
  float sweep = max(uTurnProgress, uIncomingTurnShadow);
  if (sweep > 0.001 && sweep < 0.999) {
    turnShadow = 1. - foldShadow(sweep,uv);
  }

  vec4 burn = vec4(uBurn, uEdgeBurn, uBurnSeed, uEmberIntensity);
  vec3 col = stockLight(uv, albedo, uProtectTex, burn) * turnShadow;

  gl_FragColor = vec4(col, 1.0);
  if (uHdrPipeline < 0.5) {
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
}
`;
