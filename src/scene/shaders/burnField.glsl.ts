/**
 * Shared GLSL arrival-time burn field.
 * Imported identically by pageVertex, pageFragment, and underPageFragment so the
 * physically curled lip, cutout discard edge, and cast shadow match pixel-for-pixel.
 */
export const BURN_FIELD_GLSL = /* glsl */ `
// 0 for full leaves, 1 for his short notes, 2 for a turning short note.
uniform float uReply;
float noteEdge(vec2 uv) {
  return uv.y - .303 - .0045 * sin(uv.x * 5.7 + .5)
    - .002 * sin(uv.x * 26. + .72) - .0008 * sin(uv.x * 184.1);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 FBM_ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm4(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise(p);
    p = FBM_ROT * p * 2.04 + vec2(17.13, 31.71);
    amp *= 0.5;
  }
  return sum;
}

/**
 * Computes the deterministic burn arrival time for a page UV coordinate.
 * Lower values burn first (anchored at the lower-right corner).
 * Returns a scalar in roughly [0.0, 1.4].
 */
float computeBurnArrival(vec2 uv, float seed, float protectVal, float edgeBurn) {
  if (uReply > .5) {
    uv.y = noteEdge(uv);
    if (uv.y < 0.) return 2.;
  }
  vec2 anchor = vec2(0.96, 0.04);
  vec2 diff = (uv - anchor) * vec2(1.08, 0.96);
  float radial = length(diff);

  // Lower-right focused diagonal pull matching I-Wrote-You-Here-Instead.jpg
  float diag = (1.0 - uv.x) * 0.72 + uv.y * 0.68;
  float baseDist = mix(radial, diag, 0.34);

  // 4-octave seeded FBM for organic irregular advance
  float macroNoise = fbm4(uv * 5.2 + vec2(seed * 3.71, seed * 1.93)) - 0.5;

  // Anisotropic cotton-fiber aligned horizontal ripple
  float fiberNoise = fbm4(vec2(uv.x * 11.0, uv.y * 24.0) + vec2(seed * 5.17, -seed * 2.43)) - 0.5;

  // Fine jagged bite along the active char margin
  float jagged = (vnoise(uv * 48.0 + vec2(seed * 9.13, -seed * 6.37)) - 0.5) * 0.042;

  // Outer-edge gentle singeing progression driven by edgeBurn
  float rightRim = smoothstep(0.87, 1.0, uv.x);
  float bottomRim = 1.0 - smoothstep(0.0, 0.12, uv.y);
  float topCornerRim = smoothstep(0.86, 1.0, uv.y) * smoothstep(0.74, 1.0, uv.x);
  float rimFactor = clamp(rightRim * 0.85 + bottomRim * 0.75 + topCornerRim * 0.35, 0.0, 1.15);

  // Keep uBurn == 0 && edgeBurn == 0 strictly intact everywhere
  float fray = (vnoise(uv * 225.0 + seed) - 0.5) * 0.008;
  float rawArrival = baseDist * 1.25 + macroNoise * 0.22 + fiberNoise * 0.105 + jagged + fray + 0.08;
  rawArrival -= rimFactor * edgeBurn * 0.12;

  // Protect active & upcoming lyric lines so text resists burning until cleared
  rawArrival += clamp(protectVal, 0.0, 1.0) * 0.45;

  // Allow slight rim singe when edgeBurn > 0, otherwise keep positive floor
  float floorVal = mix(0.062, 0.014, smoothstep(0.0, 0.35, edgeBurn));
  return max(floorVal, rawArrival);
}

// Signed distance to the deckle. A few loose fibres interrupt the cut line
// without stealing a large circular bite from the writing area.
float paperEdge(vec2 uv, float seed, float cover) {
  vec2 q = abs(uv - 0.5);
  float radius = uv.x > 0.5 && uv.y > 0.5 ? mix(0.077, 0.049, cover) : 0.018;
  vec2 r = q - (0.496 - radius);
  float contour = length(max(r, 0.0)) + min(max(r.x, r.y), 0.0) - radius;
  if (contour > -0.024) {
    float ripple = (vnoise(uv * 46.0 + seed) - 0.5) * 0.0036
                 + (vnoise(uv * 314.0 - seed) - 0.5) * 0.0019;
    contour += ripple * mix(1.0, 0.19, cover);
  }
  return -contour;
}
`;
