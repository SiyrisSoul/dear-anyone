import { MAX_MARKS } from '../../canvas/Highlighter';

export const MARKER_GLSL = /* glsl */ `
uniform vec4 uGrid;
uniform vec4 uScript;
uniform vec4 uStrokes[${MAX_MARKS}];
uniform vec4 uPigment[${MAX_MARKS}];
uniform vec4 uAccents[${MAX_MARKS}];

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
  localY += (pulse - 0.5) * 0.062;
  float x = uv.x + localY * em * 0.303;
  float tip = (stroke.y - x) / em;
  float left = (x - stroke.x) / em;
  float deckle = (pressure - 0.5) * 0.038 + (grain - 0.5) * 0.045;
  float dist = min(min(tip, left), 0.362 - abs(localY)) + deckle;
  float aa = max(fwidth(y) / stroke.z * 0.60, 0.008);
  float wet = smoothstep(-aa, aa, dist);
  if (wet <= 0.0) return paper;

  float keep = smoothstep(-0.1, 0.1, (x - accents.x) / em) * smoothstep(-0.1, 0.1, (accents.y - x) / em);
  float skip = smoothstep(dye.z, dye.z + em * 0.04, x)
    * (1.0 - smoothstep(dye.z + dye.w, dye.z + dye.w + em * 0.05, x));
  float bristle = vnoise(vec2(x * 6.0 + shift, localY * 21.0 + shift));
  float drag = 0.88 + 0.22 * bristle + 0.08 * (pressure - 0.5) + 0.09 * (grain - 0.5);
  float fresh = (1.0 - dye.x) * (0.12 + 0.17 * dye.y) * exp(-7.0 * abs(tip));
  vec3 color = mix(vec3(0.995, 0.664, 0.014), vec3(0.84, 0.64, 0.146), dye.x);
  color -= vec3(0.05, 0.13, 0.03) * fresh;
  float strength = mix(0.967, mix(0.485, 0.792, keep), dye.x);
  wet *= (1.0 - 0.82 * skip) * clamp(strength * drag + fresh, 0.0, 1.0) * accents.w;
  // Pigment settles into exposed paper. The dark fountain-pen lettering stays blue.
  return paper * mix(vec3(1.0), color, wet * smoothstep(0.028, 0.16, paper.g));
}
`;
