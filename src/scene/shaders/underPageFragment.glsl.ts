import { BURN_FIELD_GLSL } from './burnField.glsl';

/**
 * Renders the real next sheet underneath the burning / turning active page.
 * Evaluates the upper sheet's exact computeBurnArrival shifted opposite the
 * sunlight vector so the curled charred rim casts a grounded physical shadow.
 */
export const UNDER_PAGE_FRAGMENT_SHADER = /* glsl */ `
${BURN_FIELD_GLSL}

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

void main() {
  vec2 uv = clamp(vUv, 0.0, 1.0);

  // Smooth organic top-right corner silhouette matching active page
  vec2 trCenter = vec2(0.50, 0.46);
  vec2 dTr = max((uv - trCenter) / vec2(0.50, 0.54), vec2(0.0));
  float cornerDist = length(dTr);
  if (cornerDist > 1.025 && uv.x > 0.50 && uv.y > 0.46) {
    discard;
  }

  vec3 albedo = texture2D(uUnderTex, uv).rgb;

  // Paper tooth grain identical to top sheet
  float fineGrain = (vnoise(uv * 110.0) - 0.5) * 0.036;
  float fiberGrain = (fbm4(uv * 22.0 + vec2(3.7, 9.1)) - 0.5) * 0.052;
  albedo *= (1.0 + fineGrain + fiberGrain);

  vec3 N = safeNormalize(vNormal, vec3(0.0, 0.0, 1.0));
  float rawAngle = mix(uLightShaftAngle, 0.62, clamp(uCoverAlignBlend, 0.0, 1.0));
  float sunRad = abs(rawAngle);
  if (sunRad < 0.25) sunRad = 0.62;
  vec2 beamAxis = vec2(cos(sunRad), sin(sunRad));
  vec2 beamPerp = vec2(-beamAxis.y, beamAxis.x);

  vec2 beamOrigin = vec2(0.54, 0.56);
  float perpDist = dot(uv - beamOrigin, beamPerp);
  float foliageSway = uTime * 0.055;
  float dapple = fbm4(uv * 6.5 + vec2(1.9 + foliageSway, 4.3 - foliageSway * 0.65)) * 0.14 - 0.07;
  float shaftMask = 1.0 - smoothstep(0.14, 0.38, abs(perpDist + dapple));

  vec3 ambientCol = mix(vec3(0.16, 0.21, 0.21), vec3(0.10, 0.19, 0.22), clamp(0.62 + uAmbientCoolness * 0.38, 0.0, 1.0));
  vec3 amberBeam = mix(vec3(1.14, 0.88, 0.56), vec3(1.30, 0.96, 0.58), clamp(uLightShaftWarmth, 0.0, 1.0));

  vec3 lightDir3 = safeNormalize(vec3(beamAxis.x * 0.68 + 0.22, beamAxis.y * 0.62 + 0.20, 0.62), vec3(0.5, 0.4, 0.7));
  float ndl = max(dot(N, lightDir3), 0.0);

  // Subtle drop occlusion from the sheet sitting above this one
  float gutterAO = mix(0.26, 1.0, smoothstep(0.0, 0.16, uv.x));
  vec3 lighting = (ambientCol * (0.62 + 0.42 * ndl) + amberBeam * shaftMask * (0.48 + 0.52 * ndl)) * gutterAO;

  // Soft cast shadow & contact occlusion from the upper sheet's curled burnt rim
  vec2 shadowDir = safeNormalize2(uLightDir, vec2(-0.82, -0.57));
  vec2 sampleUv = clamp(uv - shadowDir * 0.032, 0.0, 1.0);
  float protectVal = texture2D(uProtectTex, sampleUv).r;
  float upperArrival = computeBurnArrival(sampleUv, uBurnSeed, protectVal, uEdgeBurn);
  float dShadow = uBurn - upperArrival;

  float directArrival = computeBurnArrival(uv, uBurnSeed, texture2D(uProtectTex, uv).r, uEdgeBurn);
  float dDirect = uBurn - directArrival;

  float rimCastShadow = 1.0;
  if (uBurn > 0.001 || uEdgeBurn > 0.001) {
    // Grounding AO hugging directly beneath the lifted charred paper overhang
    float lipAO = 1.0 - smoothstep(-0.015, 0.075, abs(dDirect));
    float dirShadow = 1.0 - smoothstep(-0.015, 0.068, dShadow);
    rimCastShadow = mix(1.0, 0.36, clamp(max(lipAO * 0.78, dirShadow * 0.62), 0.0, 1.0));
    // Warm tiny bounce glow from active orange ember seam right under the lip
    if (uEmberIntensity > 0.005) {
      float lipBounce = exp(-pow((dDirect - 0.018) / 0.034, 2.0)) * uEmberIntensity;
      lighting += vec3(0.95, 0.42, 0.08) * lipBounce * 0.48;
    }
  }

  // Sweep shadow during page-turn / outgoing curl so lower page emerges gracefully
  float turnShadow = 1.0;
  float sweep = max(uTurnProgress, uIncomingTurnShadow);
  if (sweep > 0.001 && sweep < 0.999) {
    float frontX = mix(1.08, -0.08, sweep);
    float distFromFront = uv.x - frontX;
    turnShadow = mix(0.28, 1.0, smoothstep(-0.08, 0.26, distFromFront));
  }

  vec3 col = albedo * lighting * rimCastShadow * turnShadow;

  gl_FragColor = vec4(col, 1.0);
  if (uHdrPipeline < 0.5) {
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
}
`;
