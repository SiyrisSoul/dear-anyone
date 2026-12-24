import type { ShaderMaterial } from 'three';
import { BURN_FIELD_GLSL } from './burnField.glsl';
import { PAGE_ARCH_GLSL } from './pageVertex.glsl';

// Share the uniform objects themselves. Page changes, alternate stock and
// immediate seeks should attach the smoke and flecks to the same charred lip.
export function burnSource(leaf: ShaderMaterial) {
  const { uPageWidth, uPageHeight, uProtectTex, uBurnSeed, uBurn, uEdgeBurn, uReply } = leaf.uniforms;
  return { uPageWidth, uPageHeight, uProtectTex, uBurnSeed, uBurn, uEdgeBurn, uReply };
}

export const BURN_SOURCE_GLSL = /* glsl */ `
${BURN_FIELD_GLSL}
${PAGE_ARCH_GLSL}
uniform float uPageWidth;
uniform float uPageHeight;
uniform sampler2D uProtectTex;
uniform float uBurn;
uniform float uBurnSeed;
uniform float uEdgeBurn;

// Only evaluated at the vertices of a few flecks and smoke ribbons.
// Walk out from the hot corner to the point where paper survives.
vec3 charSource(float angle) {
  vec2 anchor = vec2(.96, uReply > .5 ? .343 : .04);
  vec2 dir = vec2(-cos(angle), sin(angle));
  float lo = 0.;
  float hi = min(.92, .21 + uBurn);
  for (int i = 0; i < 7; ++i) {
    float r = (lo + hi) * .5;
    vec2 uv = anchor + dir * r;
    float hold = texture2D(uProtectTex, uv).r;
    float arrival = computeBurnArrival(uv, uBurnSeed, hold, uEdgeBurn);
    if (arrival < uBurn - .005) lo = r;
    else hi = r;
  }
  vec2 lip = anchor + dir * lo;
  vec2 xy = (lip - .5) * vec2(uPageWidth, uPageHeight) + vec2(-.036,.031);
  return vec3(xy, pageBaseHeight(lip) + .113);
}
`;
