// The ink-free page seen through a hole and that same page at the very
// start of the turn must be lit identically. The heat belongs to the lip.
export const STOCK_LIGHT_GLSL = /* glsl */ `
vec3 stockLight(vec2 uv, vec3 albedo, sampler2D protection, vec4 burn) {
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

  // Wood bounce through the opening, modulated by the same branches that
  // cross the facing page. Keep the lower sheet in shade under the lip.
  float shade = branchShadow(vWorldPos);
  vec2 toDesk = vec2(1. - uv.x,uv.y);
  float pool = exp(-7.1 * dot(toDesk,toDesk)) * smoothstep(.01,.19,length(toDesk));
  ambientCol += vec3(.24,.137,.074) * (.38 + .62 * pool);
  ambientCol *= 1. - .46 * shade;
  shaftMask *= 1. - .77 * shade;

  // Subtle drop occlusion from the sheet sitting above this one
  float gutterAO = mix(0.26, 1.0, smoothstep(0.0, 0.16, uv.x));
  vec3 lighting = (ambientCol * (0.62 + 0.42 * ndl) + amberBeam * shaftMask * (0.48 + 0.52 * ndl)) * gutterAO;

  // Soft cast shadow & contact occlusion from the upper sheet's curled burnt rim
  vec2 shadowDir = safeNormalize2(uLightDir, vec2(-0.82, -0.57));
  vec2 sampleUv = clamp(uv - shadowDir * 0.032, 0.0, 1.0);
  float protectVal = texture2D(protection, sampleUv).r;
  float upperArrival = computeBurnArrival(sampleUv, burn.z, protectVal, burn.y);
  float dShadow = burn.x - upperArrival;

  float directArrival = computeBurnArrival(uv, burn.z, texture2D(protection, uv).r, burn.y);
  float dDirect = burn.x - directArrival;

  float rimCastShadow = 1.0;
  if (burn.x > 0.001 || burn.y > 0.001) {
    // Grounding AO hugging directly beneath the lifted charred paper overhang
    float lipAO = 1.0 - smoothstep(-0.015, 0.075, abs(dDirect));
    float dirShadow = 1.0 - smoothstep(-0.015, 0.068, dShadow);
    rimCastShadow = mix(1.0, 0.10, clamp(max(lipAO * 1.04, dirShadow * 0.76), 0.0, 1.0));
    // Warm tiny bounce glow from active orange ember seam right under the lip
    if (burn.w > 0.005) {
      float lipBounce = exp(-pow(abs(dDirect - 0.018) / 0.034, 2.0)) * burn.w;
      float flicker = vnoise(uv * 36. + vec2(3.5, uTime * .59));
      vec3 reflected = vec3(1.27, .34, .036) * (.41 + flicker) * burn.w;
      lighting += reflected * (.71 * lipBounce + .33 * exp(-10. * abs(dDirect)));

      // A few scorched cotton flecks settle where the fire has passed.
      float soot = smoothstep(.805,.977,vnoise(uv * 192. + burn.z));
      float patchiness = smoothstep(.48,.76,vnoise(uv * 34. - burn.z));
      albedo *= 1. - .62 * patchiness * soot * smoothstep(.01,.065,dDirect);
    }
  }

  return albedo * lighting * rimCastShadow * .69;
}
`;
