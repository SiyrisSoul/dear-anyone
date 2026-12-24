import { MAX_MARKS } from '../../canvas/Highlighter';

export const MARKER_GLSL = /* glsl */ `
uniform vec4 uGrid;
uniform vec4 uScript;
uniform vec4 uStrokes[${MAX_MARKS}];
uniform vec4 uPigment[${MAX_MARKS}];
uniform vec4 uAccents[${MAX_MARKS}];
uniform float uInk[${MAX_MARKS}];
uniform float uInkBias;

float inkRow(vec2 uv) {
  float y = 1. - uv.y + (uv.x - .5) * uScript.x;
  return clamp(floor((y - uGrid.x) / uGrid.y + uInkBias), 0., uGrid.z - 1.);
}

// Warp the entire joined stroke coherently, preserving cursive joins while
// letting repeated letters pick up a different bend and paper tooth.
vec2 scriptUV(vec2 uv) {
  if (uGrid.z < 0.5) return uv;
  float y = 1. - uv.y + (uv.x - .5) * uScript.x;
  if (y < uGrid.x - uGrid.y || y > uGrid.x + uGrid.z * uGrid.y) return uv;
  // One continuous field across the sheet, even through a long descender.
  float em = uStrokes[0].z;
  vec2 pageEm = vec2(em * uGrid.w, em);
  vec2 p = uv / pageEm + uAccents[0].z;
  vec2 bend = vec2(vnoise(p * 3.4), vnoise(p * 2.5 + 9.3)) - .5;
  float tooth = vnoise(p * 29.0) - .5;
  return uv + pageEm * (bend * .027 + tooth * .007);
}

vec3 drawMarker(vec3 paper, vec2 uv, float grain) {
  if (uGrid.z < 0.5) return paper;
  float y = 1.0 - uv.y + (uv.x - .5) * uScript.x;
  float row = floor((y - uGrid.x) / uGrid.y + 0.71);
  if (row < 0.0 || row >= uGrid.z) return paper;
  int i = int(row);
  vec4 stroke = uStrokes[i];
  if (stroke.y < stroke.x) return paper;
  float em = stroke.z * uGrid.w;
  vec4 dye = uPigment[i];
  vec4 accents = uAccents[i];
  float localY = (y - uGrid.x - row * uGrid.y) / stroke.z + stroke.w;
  if (abs(localY) > 0.52) return paper;
  float shift = accents.z;
  float pulse = vnoise(vec2(uv.x * 15.0, shift));
  float pressure = vnoise(vec2(uv.x * 33.0 - shift, shift + 0.75));
  localY += (pulse - 0.5) * 0.078 + (accents.w - .5) * .024;
  // A chisel nib rocks as it is drawn across the fibres. Pressure widens
  // its footprint and leaves a slightly denser stripe at the leading lip.
  float nib = .207 + .18 * fract(shift);
  float x = uv.x + localY * em * nib;
  float tip = (stroke.y - x) / em;
  float left = (x - stroke.x) / em;
  float bristle = vnoise(vec2(x * 5.0 + shift, localY * 27.0 + shift));
  float deckle = (pressure - 0.5) * 0.047 + (grain - 0.5) * 0.054;
  float breadth = .321 + .066 * accents.w + .019 * pulse;
  float edge = min(tip, left) + (bristle - .5) * .082;
  float dist = min(edge, breadth - abs(localY)) + deckle;
  float aa = max(fwidth(y) / stroke.z * 0.60, 0.008);
  float wet = smoothstep(-aa, aa, dist);
  if (wet <= 0.0) return paper;

  float keep = smoothstep(-0.1, 0.1, (x - accents.x) / em) * smoothstep(-0.1, 0.1, (accents.y - x) / em);
  float skip = smoothstep(dye.z, dye.z + em * 0.04, x)
    * (1.0 - smoothstep(dye.z + dye.w, dye.z + dye.w + em * 0.05, x));
  float lip = 1. - smoothstep(.004, .053, abs(dist - .027));
  float drag = .805 + .28 * bristle + .12 * pressure + .11 * (grain - .5);
  float fresh = (1.0 - dye.x) * (0.11 + 0.29 * dye.y) * exp(-8.0 * abs(tip));
  vec3 color = mix(vec3(0.998, 0.687, 0.014), vec3(0.855, 0.658, 0.153), dye.x);
  color -= vec3(.056, .155, .009) * (fresh + .62 * lip);
  float strength = mix(.952, mix(.392, .741, keep), dye.x);
  wet *= (1.0 - 0.82 * skip) * clamp(strength * drag + fresh + .095 * lip, 0.0, 1.0);
  // Pigment settles into exposed paper. The dark fountain-pen lettering stays blue.
  return paper * mix(vec3(1.0), color, wet * smoothstep(0.028, 0.16, paper.g));
}
`;
