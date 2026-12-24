import { BURN_FIELD_GLSL } from './burnField.glsl';

export const PAGE_FRAGMENT_SHADER = /* glsl */ `
${BURN_FIELD_GLSL}

uniform sampler2D uPageTex;
uniform sampler2D uProtectTex;
uniform float uBurn;
uniform float uEdgeBurn;
uniform float uBurnSeed;
uniform float uEmberIntensity;
uniform float uTime;
uniform float uLightShaftAngle;
uniform float uLightShaftWarmth;
uniform float uAmbientCoolness;
uniform float uCoverAlignBlend;
uniform float uTwinFlameWarmth;
uniform float uAudioEnergy;
uniform float uIsCover;
uniform float uCoverEdgeFade;
uniform float uTurtleVis;
uniform float uTurtleLift;
uniform float uTurtleGlow;
uniform vec2 uTurtlePos;
uniform vec2 uLightDir;
uniform float uSplitLineAlpha;
uniform float uTurnProgress;
uniform float uIncomingTurnShadow;
uniform float uHdrPipeline;
uniform float uQualityTier; // 0=low, 1=medium, 2=high, 3=ultra

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vBurnDelta;
varying float vProtect;
varying float vEdgeDist;
varying float vTurnAmt;

vec3 safeNormalize(vec3 v, vec3 fallback) {
  float l = length(v);
  return (l > 1e-5) ? (v / l) : fallback;
}

vec2 safeNormalize2(vec2 v, vec2 fallback) {
  float l = length(v);
  return (l > 1e-5) ? (v / l) : fallback;
}

// Organic top-right curved corner deckle mask (matches EP photograph silhouettes)
float pageSilhouetteAlpha(vec2 uv, float seed) {
  // Top-right corner curve
  vec2 trCenter = vec2(0.56, 0.44);
  vec2 dTr = (uv - trCenter) / vec2(0.44, 0.56);
  float cornerDist = length(max(dTr, vec2(0.0)));
  float torn = (vnoise(vec2(uv.x * 38.0 + uv.y * 16.0, seed * 4.3)) - 0.5) * 0.024;
  float rightDeckle = (vnoise(vec2(uv.y * 46.0, seed * 2.7)) - 0.5) * 0.014;
  float topDeckle = (vnoise(vec2(uv.x * 42.0, seed * 6.1)) - 0.5) * 0.014;

  if (uv.x > 0.62 && uv.y > 0.60) {
    if (cornerDist + torn > 1.015) return 0.0;
  }
  if (uv.x > 0.992 + rightDeckle) return 0.0;
  if (uv.y > 0.992 + topDeckle) return 0.0;
  if (uv.y < 0.008 - topDeckle * 0.8) return 0.0;
  return 1.0;
}

void main() {
  vec2 uv = clamp(vUv, 0.0, 1.0);

  // Subtle organic deckled outline on non-cover sheets
  if (uIsCover < 0.5) {
    float sil = pageSilhouetteAlpha(uv, uBurnSeed);
    if (sil < 0.5) discard;
  }

  // Dedicated clean path for Dear-Anyone.jpg cover sheet (already photographed/lit!)
  if (uIsCover > 0.5) {
    vec4 coverSample = texture2D(uPageTex, uv);
    vec3 coverCol = coverSample.rgb;

    // Gentle turn shading when cover curls open
    vec3 N = safeNormalize(vNormal, vec3(0.0, 0.0, 1.0));
    vec3 L = safeNormalize(vec3(0.62, 0.54, 0.57), vec3(0.0, 0.0, 1.0));
    float curlShade = mix(1.0, 0.62 + 0.52 * max(dot(N, L), 0.0), smoothstep(0.0, 0.45, vTurnAmt));
    // Soft golden rim along the curling lift edge
    float rim = pow(clamp(1.0 - max(dot(N, vec3(0.0, 0.0, 1.0)), 0.0), 0.0, 1.0), 2.5);
    coverCol = coverCol * curlShade + vec3(0.85, 0.58, 0.24) * rim * 0.22 * vTurnAmt;

    // Slight darkening on back-face of curled cover
    if (!gl_FrontFacing) {
      vec3 backPaper = vec3(0.14, 0.13, 0.11);
      float grain = (vnoise(uv * 95.0) - 0.5) * 0.03;
      coverCol = backPaper + grain;
    }

    // Gentle exposure balance when rendered through HDR ACES Filmic composite
    // so Dear-Anyone.jpg retains its exact photographic contrast without blowing into bloom
    if (uHdrPipeline > 0.5) {
      coverCol = min(coverCol * 1.08, vec3(1.03));
    }

    // Subtle edge feathering during open transition if needed
    float alpha = clamp(1.0 - uCoverEdgeFade, 0.0, 1.0);
    gl_FragColor = vec4(coverCol, alpha);
    if (uHdrPipeline < 0.5) {
      #include <colorspace_fragment>
    }
    return;
  }

  // Smooth organic curved top-right corner silhouette (zero flat seam crease!)
  vec2 trCenter = vec2(0.50, 0.46);
  vec2 dTr = max((uv - trCenter) / vec2(0.50, 0.54), vec2(0.0));
  float cornerDist = length(dTr);
  float cornerClip = 1.02 + (vnoise(uv * 24.0 + vec2(uBurnSeed * 2.7, 5.1)) - 0.5) * 0.014;
  if (cornerDist > cornerClip && uv.x > 0.50 && uv.y > 0.46) {
    discard;
  }

  // Sample pixel-exact burn arrival for cutout & 6-stage char curve
  float protectVal = texture2D(uProtectTex, uv).r;
  float arrival = computeBurnArrival(uv, uBurnSeed, protectVal, uEdgeBurn);
  float d = uBurn - arrival;

  // Stage 6: real cutout revealing next sheet & cast shadow underneath
  if (d > 0.015) {
    discard;
  }

  // Base handmade paper albedo (already contains multiplied ink, highlighter & rules)
  vec3 albedo = texture2D(uPageTex, uv).rgb;

  // Back side of curling/turning page shows warm blank cotton paper reverse
  if (!gl_FrontFacing) {
    float backFiber = (fbm4(uv * 42.0) - 0.5) * 0.045;
    albedo = vec3(0.62, 0.56, 0.47) + backFiber;
  }

  // Cotton paper fiber normal perturbation (high-frequency + toothy medium grain)
  float fScale = (uQualityTier > 0.5) ? 135.0 : 82.0;
  float hC = vnoise(uv * fScale);
  float hX = vnoise((uv + vec2(0.0028, 0.0)) * fScale);
  float hY = vnoise((uv + vec2(0.0, 0.0028)) * fScale);
  float fiberGrain = (fbm4(uv * 22.0 + vec2(3.7, 9.1)) - 0.5) * 0.055;
  float fineGrain = (hC - 0.5) * 0.038;
  albedo *= (1.0 + fiberGrain + fineGrain);

  // Subtle surface roughness variation: slightly smoother where ink/highlighter sits
  float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
  float inkSmooth = smoothstep(0.62, 0.25, luma);

  vec3 N = safeNormalize(vNormal, vec3(0.0, 0.0, 1.0));
  vec3 fiberBump = vec3((hC - hX) * 2.4, (hC - hY) * 2.4, 0.0) * (1.0 - inkSmooth * 0.55);
  N = safeNormalize(N + fiberBump * 0.22, vec3(0.0, 0.0, 1.0));

  // Diagonal warm amber sunlight shaft: upper-right -> lower-left (matching EP photo series)
  float rawAngle = mix(uLightShaftAngle, 0.62, clamp(uCoverAlignBlend, 0.0, 1.0));
  float sunRad = abs(rawAngle);
  if (sunRad < 0.25) sunRad = 0.62;
  vec2 beamAxis = vec2(cos(sunRad), sin(sunRad));
  vec2 beamPerp = vec2(-beamAxis.y, beamAxis.x);

  // Anchor beam through center-right -> lower-left diagonal
  vec2 beamOrigin = mix(vec2(0.54, 0.56), vec2(0.50, 0.54), clamp(uCoverAlignBlend, 0.0, 1.0));
  float perpDist = dot(uv - beamOrigin, beamPerp);
  float alongDist = dot(uv - beamOrigin, beamAxis);

  // Softly dappled window-glass/foliage modulation across the sunlight band (living when uTime > 0)
  float foliageSway = uTime * 0.055;
  float dapple = fbm4(uv * 6.5 + vec2(1.9 + foliageSway, 4.3 - foliageSway * 0.65)) * 0.14 - 0.07;
  float dappleBreath = 1.0 + sin(uTime * 0.34 + uv.x * 3.1 - uv.y * 2.4) * 0.025 * step(0.001, uTime);
  float beamWidth = 0.30 + 0.05 * clamp(uTwinFlameWarmth, 0.0, 1.0);
  float shaftMask = 1.0 - smoothstep(beamWidth * 0.42, beamWidth * 1.18, abs(perpDist + dapple));
  float alongFalloff = smoothstep(-0.72, 0.45, alongDist) * (0.84 + 0.16 * smoothstep(0.1, 0.85, uv.x));
  float sunShaft = clamp(shaftMask * (0.58 + 0.42 * alongFalloff) * dappleBreath, 0.0, 1.0);

  // Twin-flame dual warm reflections approaching gently during twin-flame lines
  float twinReflect = 0.0;
  if (uTwinFlameWarmth > 0.005) {
    float r1 = exp(-pow(length((uv - vec2(0.68, 0.64)) * vec2(1.0, 1.35)) * 3.1, 2.0));
    float r2 = exp(-pow(length((uv - vec2(0.42, 0.34)) * vec2(1.0, 1.35)) * 3.4, 2.0));
    twinReflect = (r1 * 0.65 + r2 * 0.55) * uTwinFlameWarmth;
  }

  // Deep midnight petrol-teal shadow ambient vs warm amber shaft
  vec3 coolPetrol = vec3(0.11, 0.20, 0.23);
  vec3 warmShadow = vec3(0.17, 0.22, 0.21);
  vec3 ambientCol = mix(warmShadow, coolPetrol, clamp(0.62 + uAmbientCoolness * 0.38, 0.0, 1.0));

  vec3 amberBeam = mix(vec3(1.18, 0.90, 0.58), vec3(1.36, 0.99, 0.60), clamp(uLightShaftWarmth, 0.0, 1.0));
  // Gentle audio modulation strictly zero in silence
  amberBeam *= (1.0 + clamp(uAudioEnergy, 0.0, 1.0) * 0.065);

  // Directional Lambert + subtle grazing specular on cotton & ink (sun upper-right)
  vec3 lightDir3 = safeNormalize(vec3(beamAxis.x * 0.68 + 0.22, beamAxis.y * 0.62 + 0.20, 0.62), vec3(0.5, 0.4, 0.7));
  float ndl = max(dot(N, lightDir3), 0.0);
  vec3 V = safeNormalize(cameraPosition - vWorldPos, vec3(0.0, 0.0, 1.0));
  vec3 H = safeNormalize(lightDir3 + V, vec3(0.0, 0.0, 1.0));
  float specPow = mix(18.0, 42.0, inkSmooth);
  float spec = pow(max(dot(N, H), 0.0), specPow) * mix(0.04, 0.14, inkSmooth) * sunShaft;

  // Left-gutter contact occlusion shadow grounding the stitched binding seam
  float gutterAO = smoothstep(0.0, 0.14, uv.x);
  gutterAO = mix(0.28, 1.0, gutterAO * gutterAO * (3.0 - 2.0 * gutterAO));

  // Corner vignette framing deep midnight petrol-teal shadows in outer corners
  float ulDark = smoothstep(0.52, 0.0, uv.x) * smoothstep(0.45, 1.0, uv.y) * 0.42;
  float blDark = smoothstep(0.48, 0.0, uv.x) * smoothstep(0.52, 0.0, uv.y) * 0.34;
  float brDark = smoothstep(0.55, 1.0, uv.x) * smoothstep(0.48, 0.0, uv.y) * 0.28 * (1.0 - smoothstep(-0.08, 0.0, d));
  float cornerShadow = clamp(1.0 - ulDark - blDark - brDark, 0.35, 1.0);

  // Subtle cream rim backlight along top & upper-right deckled edge (iconic in all 3 photos!)
  float topRimBand = smoothstep(0.968, 0.996, uv.y) * smoothstep(0.28, 0.92, uv.x);
  vec2 trC = max((uv - vec2(0.50, 0.46)) / vec2(0.50, 0.54), vec2(0.0));
  float trBand = smoothstep(0.96, 1.015, length(trC)) * step(0.50, uv.x) * step(0.46, uv.y);
  float rimBacklight = max(topRimBand, trBand) * (0.45 + 0.55 * sunShaft);

  // Combine base illumination
  vec3 lighting = ambientCol * (0.58 + 0.48 * ndl) * cornerShadow;
  lighting += amberBeam * (sunShaft * (0.52 + 0.62 * ndl) + twinReflect * 0.55);
  lighting *= gutterAO;

  vec3 col = albedo * lighting + vec3(1.0, 0.85, 0.62) * spec;
  // Slightly push sunlit deckled rim into HDR range so bloom kisses the sunlit edge softly
  float rimHdrBoost = mix(0.52, 0.92, uHdrPipeline);
  col += vec3(1.0, 0.80, 0.44) * rimBacklight * rimHdrBoost;

  // Outgoing page turn cast shadow sweeping smoothly across the newly seated active sheet
  if (uIncomingTurnShadow > 0.001 && uIncomingTurnShadow < 0.999) {
    float frontX = mix(1.12, -0.10, uIncomingTurnShadow);
    float distFromFront = uv.x - frontX;
    float curlShadow = mix(0.30, 1.0, smoothstep(-0.10, 0.28, distFromFront));
    // Soft shadow lip vanishes gracefully right as the outgoing sheet completes its swing
    float envFade = 1.0 - smoothstep(0.86, 1.0, uIncomingTurnShadow);
    col *= mix(1.0, curlShadow, envFade);
  }

  // Gentle vertical hairline split-screen line (Track 2 subtle cue)
  if (uSplitLineAlpha > 0.002) {
    float splitMask = 1.0 - smoothstep(0.0008, 0.0032, abs(uv.x - 0.5));
    col = mix(col, vec3(0.04, 0.08, 0.09), splitMask * uSplitLineAlpha * 0.55);
  }

  // Projected 1:1 Green-and-Gold Teeny Turtle Contact Shadow & Emerald-Lime/Gold Refracted Caustics
  if (uTurtleVis > 0.002 && gl_FrontFacing) {
    vec2 lDir = safeNormalize2(uLightDir, vec2(-0.74, -0.67));
    vec2 lPerp = vec2(-lDir.y, lDir.x);
    vec2 rel = uv - uTurtlePos;
    float along = dot(rel, lDir);
    float across = dot(rel, lPerp);

    // Lifting the turtle softens/widens its contact shadow and gently diffuses the caustics
    float lift = clamp(uTurtleLift, 0.0, 1.0);
    float shadowSpread = mix(1.0, 1.92, lift);
    float shadowStrength = mix(1.0, 0.34, lift);

    // 1. Tight soft dark contact shadow cradling the carapace + long angled shadow beam
    vec2 shOffset = rel - lDir * (0.036 + lift * 0.085);
    float shAlong = dot(shOffset, lDir);
    float shAcross = dot(shOffset, lPerp);
    float contactShadow = exp(-pow(shAlong / (0.088 * shadowSpread), 2.0) - pow(shAcross / (0.068 * shadowSpread), 2.0));
    float castTail = smoothstep(-0.01, 0.045, along) * (1.0 - smoothstep(0.16, 0.42 + lift * 0.08, along))
                   * exp(-pow(across / ((0.062 + max(along, 0.0) * 0.10) * mix(1.0, 1.45, lift)), 2.0));
    float shadowAmt = clamp(contactShadow * 0.78 + castTail * 0.68, 0.0, 0.84) * uTurtleVis * shadowStrength;
    col *= (1.0 - shadowAmt * 0.72);

    // 2. Luminous translucent emerald-lime & warm sunlit gold caustic lace filaments
    float cMask = smoothstep(0.025, 0.075, along) * (1.0 - smoothstep(0.18, 0.40 + lift * 0.08, along));
    if (cMask > 0.001) {
      float taper = (0.044 + along * 0.062) * mix(1.0, 1.55, lift);
      float insideBand = exp(-pow(across / (taper * 0.92), 2.0));

      float tWave = uTime * 0.18;
      // Sharp Voronoi-like ridge caustic network (diffuses softly while turtle is lifted)
      float nA = abs(vnoise(vec2(along * 34.0 - tWave, across * 36.0)) - 0.5) * 2.0;
      float nB = abs(vnoise(vec2(along * 46.0 + tWave * 0.5, across * 44.0 + 3.7)) - 0.5) * 2.0;
      float sharpnessA = mix(4.6, 2.0, lift);
      float sharpnessB = mix(5.2, 2.3, lift);
      float ridgeA = pow(clamp(1.0 - nA, 0.0, 1.0), sharpnessA);
      float ridgeB = pow(clamp(1.0 - nB, 0.0, 1.0), sharpnessB);
      float lace = clamp(ridgeA * 1.15 + ridgeB * 0.95, 0.0, 1.4) * mix(1.0, 0.52, lift);

      // Subtle warm golden side-edge focusing rays along the shadow borders
      float rayWidth = mix(0.011, 0.024, lift);
      float rayL = exp(-pow((across - taper * 0.95) / rayWidth, 2.0)) * (0.45 + 0.55 * ridgeA);
      float rayR = exp(-pow((across + taper * 0.95) / rayWidth, 2.0)) * (0.45 + 0.55 * ridgeB);
      float corePool = exp(-pow((along - 0.14) / mix(0.055, 0.095, lift), 2.0)) * exp(-pow(across / mix(0.028, 0.056, lift), 2.0));

      float boost = (0.78 + uTurtleGlow * 0.65 + uTwinFlameWarmth * 0.35 + sunShaft * 0.30) * mix(1.0, 0.45, lift);
      vec3 emeraldLace = vec3(0.14, 0.96, 0.22) * insideBand * (lace * 0.88 + corePool * 0.58);
      vec3 goldLace = vec3(1.0, 0.78, 0.24) * (rayL * 0.88 + rayR * 0.78 + insideBand * ridgeB * 0.30);
      col += (emeraldLace + goldLace) * cMask * uTurtleVis * boost * 0.88;
    }
  }

  // -------------------------------------------------------------------------
  // 6-Stage Deterministic Slow Burn
  // -------------------------------------------------------------------------
  if (d > -0.145) {
    float craq = vnoise(uv * 118.0 + vec2(uBurnSeed * 4.9, -uBurnSeed * 2.1));
    float emberNoise = vnoise(uv * 68.0 + vec2(uBurnSeed * 7.3, uTime * 0.85));

    // Stage 1: Warming ochre toasted tint [-0.14, -0.048]
    float ochreW = smoothstep(-0.14, -0.048, d);
    col = mix(col, col * vec3(1.10, 0.74, 0.38) * 0.72, ochreW * 0.85);

    // Stage 2: Singed umber chestnut char edge [-0.048, -0.014]
    float umberW = smoothstep(-0.050, -0.013, d);
    vec3 umberCol = vec3(0.24, 0.088, 0.024) * (0.68 + 0.45 * craq);
    col = mix(col, umberCol, umberW * 0.96);

    // Stage 3: Deep velvety matte cracked charcoal (~#0c0806) [-0.014, 0.006]
    float charW = smoothstep(-0.015, -0.002, d);
    vec3 charCol = vec3(0.012, 0.008, 0.006) * (0.55 + 0.65 * step(0.32, craq));
    col = mix(col, charCol, charW);

    // Stage 4: Narrow incandescent orange-gold HDR ember seam [-0.006, 0.009]
    // Pushed cleanly above 1.0 in linear HDR so selective bloom wraps embers in silky cinema glow
    if (uEmberIntensity > 0.001) {
      float seamCore = smoothstep(-0.007, 0.002, d) * (1.0 - smoothstep(0.005, 0.011, d));
      float seamGlow = smoothstep(-0.018, 0.002, d) * (1.0 - smoothstep(0.006, 0.015, d));
      float uneven = smoothstep(0.18, 0.84, emberNoise);
      float flicker = 0.86 + 0.14 * sin(uTime * 5.2 + uv.x * 28.0 + uBurnSeed * 6.0);
      vec3 glowCol = vec3(1.6, 0.30, 0.02) * seamGlow * (0.30 + 0.70 * uneven);
      vec3 coreCol = mix(vec3(3.4, 0.85, 0.08), vec3(4.2, 1.85, 0.32), smoothstep(0.45, 0.92, uneven)) * seamCore;
      col += (glowCol + coreCol * (0.45 + 0.55 * uneven)) * flicker * uEmberIntensity;
    }

    // Stage 5: Subtle thin dark warm ash lip [0.008, 0.015] (never silver-white!)
    float ashW = smoothstep(0.008, 0.014, d);
    vec3 ashCol = vec3(0.12, 0.095, 0.082) * (0.75 + 0.35 * craq);
    col = mix(col, ashCol, ashW * 0.78);
  }

  // Gentle shading on curled upper page during page-turn sweep
  if (vTurnAmt > 0.001) {
    float turnDim = 1.0 - vTurnAmt * 0.22;
    col *= turnDim;
  }

  gl_FragColor = vec4(col, 1.0);
  if (uHdrPipeline < 0.5) {
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
}
`;
