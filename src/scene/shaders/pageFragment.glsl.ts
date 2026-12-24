import { DEW_GLSL } from './dew.glsl';
import { MARKER_GLSL } from './marker.glsl';
import { FOLD_GLSL } from './fold.glsl';
import { BURN_FIELD_GLSL } from './burnField.glsl';

export const PAGE_FRAGMENT_SHADER = /* glsl */ `
${BURN_FIELD_GLSL}
${FOLD_GLSL}
${MARKER_GLSL}
${DEW_GLSL}

uniform sampler2D uPageTex;
uniform sampler2D uProtectTex;
uniform float uBurn;
uniform float uEdgeBurn;
uniform float uBurnSeed;
uniform float uEmberIntensity;
uniform float uTime;
uniform float uWindowOffset;
uniform float uLightShaftAngle;
uniform float uLightShaftWarmth;
uniform float uAmbientCoolness;
uniform float uCoverAlignBlend;
uniform float uTwinFlameWarmth;
uniform float uAudioEnergy;
uniform float uIsCover;
uniform float uCoverEdgeFade;
uniform float uTurtleVis;
uniform float uHeightScale;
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

void main() {
  vec2 uv = clamp(vUv, 0.0, 1.0);
  float edge = paperEdge(uv, uBurnSeed, uIsCover);
  if (edge < 0.0) discard;

  // Dedicated clean path for Dear-Anyone.jpg cover sheet (already photographed/lit!)
  if (uIsCover > 0.5) {
    vec4 coverSample = texture2D(uPageTex, vec2(0.043 + 0.957 * uv.x, uv.y));
    vec3 coverCol = coverSample.rgb;
    // Raking light along a thumb-worn cover, with the cloth at the hinge.
    coverCol *= 0.72 + 0.28 * smoothstep(0.004, 0.049, uv.x);
    float foil = 1.0 - smoothstep(0.0002, 0.0027, edge);
    coverCol += vec3(0.31, 0.18, 0.064) * foil * smoothstep(0.0, 1.25, uv.x + uv.y - 0.25);

    // Gentle turn shading when cover curls open
    vec3 N = safeNormalize(vNormal, vec3(0.0, 0.0, 1.0));
    vec3 L = safeNormalize(vec3(0.62, 0.54, 0.57), vec3(0.0, 0.0, 1.0));
    float curlShade = mix(1.0, 0.62 + 0.52 * max(dot(N, L), 0.0), smoothstep(0.0, 0.45, vTurnAmt));
    // Soft golden rim along the curling lift edge
    float rim = pow(clamp(1.0 - max(dot(N, vec3(0.0, 0.0, 1.0)), 0.0), 0.0, 1.0), 2.5);
    coverCol = coverCol * curlShade + vec3(0.85, 0.58, 0.24) * rim * 0.22 * vTurnAmt;

    // Petrol bookcloth and a narrow inset brass rule on the endpaper.
    if (!gl_FrontFacing) {
      float linen = (vnoise(uv * vec2(590.,141.)) + vnoise(uv * vec2(164.,631.)) - 1.);
      float gloss = pow(max(dot(-N, L), 0.), 2.);
      float gilt = 1. - smoothstep(.0005,.0024,abs(edge - .036));
      coverCol = vec3(.016,.079,.069) * (.65 + .98 * gloss + .38 * linen);
      coverCol += vec3(.51,.29,.074) * gilt * (.48 + gloss * .4 + linen * .31);
    } else if (vTurnAmt > .03) {
      coverCol *= 1. - .54 * flapShadow(vTurnAmt,uv);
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

  float protectVal = texture2D(uProtectTex, uv).r;
  float d = -1.0;
  if (uBurn > 0.0005 && uv.x - uv.y > -0.10) {
    d = uBurn - computeBurnArrival(uv, uBurnSeed, protectVal, uEdgeBurn);
    if (d > 0.015) discard;
  }

  // Base handmade paper albedo (already contains multiplied ink, highlighter & rules)
  vec3 albedo = texture2D(uPageTex, uv).rgb;

  // Diffuse transmission through the fibres carries a faint, softened trace of ink.
  if (!gl_FrontFacing) {
    float backFiber = (fbm4(uv * 42.0) - 0.5) * 0.045;
    vec3 showThrough = (albedo + texture2D(uPageTex, uv + vec2(.0011,.0009)).rgb
                       + texture2D(uPageTex, uv - vec2(.0011,.0009)).rgb) / 3.;
    albedo = mix(vec3(.73,.619,.413), showThrough, .165) + backFiber;
  }

  // Fine roughness rides on the page in object space, independent of DPR.
  vec2 stock = vec2(uv.x, uv.y * uHeightScale);
  float tooth = vnoise(FBM_ROT * stock * 448.0 + vec2(4.7, 1.1));
  float fibres = vnoise(vec2(stock.x * 388.0, stock.y * 734.0)) - 0.5;
  float sizing = vnoise(FBM_ROT * stock * 33.0 + uBurnSeed) - 0.5;
  float relief = ((tooth - 0.5) * 0.16 + fibres * 0.115 + sizing * 0.034);
  if (gl_FrontFacing) albedo = drawMarker(albedo, uv, tooth);
  float inkSmooth = 1.0 - smoothstep(0.018, 0.135, albedo.g);

  vec3 N = safeNormalize(vNormal, vec3(0.0, 0.0, 1.0));
  if (!gl_FrontFacing) N = -N;
  float blueHour = smoothstep(.32,.97,uAmbientCoolness);
  float rawAngle = mix(uLightShaftAngle, .445, uCoverAlignBlend);
  float sunRad = max(abs(rawAngle) * 0.73, 0.29);
  vec2 beamAxis = vec2(cos(sunRad), sin(sunRad));
  vec2 beamPerp = vec2(-beamAxis.y, beamAxis.x);
  float foliage = fbm4(stock * 4.5 + vec2(sin(uTime * 0.17) * 0.12, uTime * 0.011)) - 0.46;
  float perpDist = dot(uv - vec2(.497, .548), beamPerp) + foliage * .101 - uWindowOffset;
  float width = .342 + .031 * uTwinFlameWarmth - .045 * blueHour - .094 * uCoverAlignBlend;
  float shaftMask = 1.0 - smoothstep(0.092, width, abs(perpDist));
  float penumbra = 1.0 - smoothstep(0.31, 0.61, abs(perpDist));
  float spill = exp(-80.0 * (perpDist - 0.49) * (perpDist - 0.49));
  float pane = smoothstep(0.19, 0.31, abs(perpDist)) * (1.0 - smoothstep(0.29, 0.36, abs(perpDist)));
  float sunShaft = shaftMask * (0.98 + 0.14 * foliage - pane * 0.18) + 0.12 * spill;

  // Diffuse light from the open room keeps the whole block of handwriting
  // readable. Only clear stock near the margins falls into deep teal shadow.
  float radius = length((uv - vec2(0.52, 0.54)) * vec2(1.10, 1.22));
  float bounce = 1.0 - smoothstep(0.34, 0.72, radius);
  float window = mix(0.74, 1.0, uLightShaftWarmth);
  float cooler = clamp(uAmbientCoolness * 1.5, 0.0, 1.0);
  vec3 ambient = mix(vec3(0.061, 0.097, 0.115), vec3(0.047, 0.092, 0.136), cooler);
  ambient += vec3(0.225, 0.203, 0.178) * (0.96 * bounce + penumbra * 0.45);
  vec3 direct = mix(vec3(0.83, 0.81, 0.78), vec3(1.08, 0.81, 0.54), uLightShaftWarmth);
  ambient = mix(ambient, vec3(.023,.063,.114) + vec3(.136,.191,.266) * (bounce + penumbra * .39), blueHour);
  direct = mix(direct, vec3(.266,.50,.805), blueHour);
  direct *= window * (1.0 + uAudioEnergy * 0.08);
  ambient = mix(ambient, vec3(.025,.044,.062) + bounce * vec3(.118,.105,.084), uCoverAlignBlend);
  direct = mix(direct, vec3(1.16,.743,.352), uCoverAlignBlend);
  vec3 L = normalize(vec3(0.66, 0.55, 0.62));
  vec3 V = normalize(cameraPosition - vWorldPos);
  float ndl = max(0.0, dot(N, L));
  float spec = pow(max(dot(N, normalize(L + V)), 0.0), 28.0) * 0.068;
  float gutter = smoothstep(0.0, 0.08, uv.x);
  float ao = (0.2 + 0.8 * gutter) * mix(0.62, 1.0, smoothstep(0.01, 0.065, edge));
  float lowSun = smoothstep(0.11, 0.61, uv.x + uv.y * 0.5);
  float separation = mix(.29,.078,uTwinFlameWarmth);
  vec2 sunA = (uv - vec2(.515-separation,.53-separation*.48)) * vec2(.89,1.19);
  vec2 sunB = (uv - vec2(.515+separation,.53+separation*.48)) * vec2(.91,1.25);
  float twin = uTwinFlameWarmth * (exp(-67.0 * dot(sunA,sunA)) + exp(-74.0 * dot(sunB,sunB)));
  vec3 irradiance = ambient * (0.8 + 0.3 * ndl);
  irradiance += direct * (sunShaft + 0.35 * twin) * (0.42 + 0.95 * ndl) * (0.64 + 0.36 * lowSun);
  // Cooler indirect light preserves the deep blue-black ink. A paper
  // margin can go dark while the center remains readable under cloud.
  vec3 col = albedo * irradiance * ao * (1.0 + relief);
  col += albedo * vec3(.057,.033,.009) * twin;
  if (!gl_FrontFacing) {
    float graze = pow(1. - clamp(dot(N,V),0.,1.),2.);
    float sky = .46 + .54 * smoothstep(-.16,.85, vWorldPos.z);
    float softbox = .46 + .54 * smoothstep(-1.35,1.,.63*vWorldPos.y - .35*vWorldPos.x);
    vec3 transmitted = vec3(.545,.385,.218) * (sky * softbox) * (.63 + .4 * graze);
    transmitted *= mix(vec3(1.),vec3(.35,.76,1.70),blueHour);
    col = albedo * (irradiance * .46 + transmitted) * (1. + relief);
    col += vec3(.16,.084,.029) * (graze + .74 * (1. - smoothstep(.0002,.003,edge)));
    float cylinder = smoothstep(-.10, .80, N.x);
    float sheen = exp(-37. * (N.x-.59) * (N.x-.59)) * smoothstep(0., .4, N.z);
    col = col * (1. - .57 * cylinder) + vec3(.245,.177,.091) * sheen;
    col *= smoothstep(-.53, .28, vWorldPos.z);
  } else if (vTurnAmt > .03) {
    col *= 1. - vec3(.68,.64,.56) * flapShadow(vTurnAmt,uv);
  }
  // Ink skips over the raised fibre tips. Keep its deepest strokes blue-black.
  col += vec3(0.006, 0.008, 0.011) * inkSmooth * smoothstep(0.32, 0.94, tooth);
  col += spec * vec3(0.9, 0.75, 0.52) * sunShaft * (1.0 - inkSmooth * 0.83);
  float bevel = 1.0 - smoothstep(0.0004, 0.0034, edge);
  col += vec3(1.0, 0.73, 0.34) * bevel * (0.21 + 0.56 * tooth) * smoothstep(0.72, 1.6, uv.x + uv.y);

  // The curled lip leads the shadow, which falls away softly from the paper.
  if (uIncomingTurnShadow > 0.001 && uIncomingTurnShadow < 0.999) {
    col *= 1. - vec3(1.,.94,.84) * foldShadow(uIncomingTurnShadow,uv);
  }

  if (gl_FrontFacing) col = onPaper(col, uv, tooth, V, uHeightScale);

  // Gentle vertical hairline split-screen line (Track 2 subtle cue)
  if (uSplitLineAlpha > 0.002) {
    float splitMask = 1.0 - smoothstep(0.0008, 0.0032, abs(uv.x - 0.5));
    col = mix(col, vec3(0.04, 0.08, 0.09), splitMask * uSplitLineAlpha * 0.55);
  }

  // Shadow and chromatic refraction are anchored to the actual glass footprint.
  if (uTurtleVis > 0.002 && gl_FrontFacing) {
    vec2 axis = safeNormalize2(uLightDir, vec2(-0.77, -0.64));
    vec2 rel = (uv - uTurtlePos) * vec2(1.0, uHeightScale) / min(1.0, uHeightScale + 0.15);
    float along = dot(rel, axis);
    float across = dot(rel, vec2(-axis.y, axis.x));
    float lift = uTurtleLift;
    vec2 base = vec2(along - 0.014, across) / vec2(0.077, 0.039);
    float contact = exp(-dot(base,base) * 1.4) * (1.0 - lift);
    vec2 castPoint = vec2(along - 0.082 - 0.11 * lift, across) / vec2(0.125, 0.057);
    float shade = 1.0 - smoothstep(0.31, 1.32, length(castPoint) / (1.0 + lift * 0.65));
    col *= 1.0 - min(0.89, (contact * 0.84 + shade * (0.69 - lift * 0.42)) * uTurtleVis);
    if (along > 0.003 && along < 0.285 && abs(across) < 0.1) {
      float k = smoothstep(.028, .09, along) * (1.0 - smoothstep(.108, .199, along));
      float light = .69 * uTurtleVis * (1.0 - lift) * (.73 + uTurtleGlow * .38);
      float ripple = (tooth - .5)*.0021 + sin(along*131.)*.0026 + sin(across*178.)*.0016;
      vec2 head = vec2(along - .112, across + .009 + ripple);
      vec2 focus = head / vec2(.043, .027);
      float rim = exp(-9.2*abs(length(focus) - .995)) * smoothstep(.09,.152,along);
      float fringe = exp(-398.*abs(across - .031 + ripple + head.x * .21));
      vec3 pool = vec3(.045,.354,.126) * exp(-dot(focus,focus)*.72);
      vec3 glints = vec3(.49,.73,.175)*rim + vec3(.68,.49,.194)*fringe*.53;
      col += (pool + glints) * k * light * (1.0 + fibres * .68);
    }
  }

  // Carbon fractures and burns in islands, leaving ash between ember clusters.
  // All changes happen at a fixed position on the moving sheet.
  if (d > -0.112) {
    float flakes = fbm4(stock * 139.0 + vec2(uBurnSeed, 8.27));
    float heat = vnoise(stock * 43.0 + vec2(3.5, uTime * 0.59));
    float fissure = vnoise(stock * 89.0 + uBurnSeed);
    float charDist = d + (flakes - 0.5) * 0.016;
    float toast = smoothstep(-0.112, -0.024, charDist);
    col *= mix(vec3(1.0), vec3(0.71, 0.37, 0.156), toast);
    vec3 coal = vec3(0.0135, 0.008, 0.006) * (0.36 + 1.7 * flakes);
    col = mix(col, coal, smoothstep(-0.038, -0.009, charDist));
    float chalk = smoothstep(0.39, 0.81, fissure) * smoothstep(-0.009, 0.014, d);
    col += vec3(0.069, 0.048, 0.029) * chalk;
    float embers = smoothstep(0.34, 0.79, heat * 0.8 + flakes * 0.57 - 0.12);
    float hot = exp(-255.0 * abs(charDist - 0.005)) * embers;
    float aura = exp(-56.0 * abs(d - 0.004)) * (0.24 + embers);
    float spark = smoothstep(0.49, 0.85, tooth) * smoothstep(0.28, 0.83, fissure);
    vec3 glow = vec3(0.32, 0.041, 0.002) * aura + vec3(3.7, 0.39, 0.024) * hot;
    glow += vec3(2.9, 1.21, 0.18) * hot * spark * 3.9;
    col += glow * uEmberIntensity;
    col *= 1.0 - smoothstep(0.010, 0.015, d) * (0.72 - 0.3 * spark);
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
