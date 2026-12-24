import { FOLD_GLSL } from './fold.glsl';
import { BURN_FIELD_GLSL } from './burnField.glsl';

/**
 * Shared base open-book arch GLSL matching JournalGeometry.pageSurfaceHeight(u, v)
 * exactly so the glass turtle, spine knots, cover sheet, and under-sheet align seamlessly.
 */
export const PAGE_ARCH_GLSL = /* glsl */ `
float pageBaseHeight(vec2 uv) {
  float u = clamp(uv.x, 0.0, 1.0);
  float v = clamp(uv.y, 0.0, 1.0);

  // Recessed cloth-bound spine gutter at uv.x = 0 rising into gentle page arch
  float spineLift = 0.30 * (1.0 - exp(-u * 6.8));
  float crown = 0.055 * sin(u * 3.14159265) * (0.72 + 0.28 * sin(v * 3.14159265));
  float rightSlope = -0.095 * smoothstep(0.58, 1.0, u);
  float topRightDrop = -0.14 * smoothstep(0.60, 1.0, u) * smoothstep(0.52, 1.0, v);
  float bottomRightDrop = -0.045 * smoothstep(0.68, 1.0, u) * (1.0 - smoothstep(0.0, 0.42, v));
  float gentleWave = 0.012 * sin(v * 4.4 + 0.6) * smoothstep(0.08, 0.45, u);

  return -0.22 + spineLift + crown + rightSlope + topRightDrop + bottomRightDrop + gentleWave;
}
`;

export const PAGE_VERTEX_SHADER = /* glsl */ `
${BURN_FIELD_GLSL}
${FOLD_GLSL}
${PAGE_ARCH_GLSL}

uniform float uPageWidth;
uniform float uSettle;
uniform float uPageHeight;
uniform float uBurn;
uniform float uEdgeBurn;
uniform float uBurnSeed;
uniform float uTurnProgress;
uniform float uIsUnderSheet;
uniform float uIsCover;
uniform float uStackOffsetZ;
uniform sampler2D uProtectTex;

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying float vBurnDelta;
varying float vProtect;
varying float vEdgeDist;
varying float vTurnAmt;

vec3 displacePage(vec2 uv, float protectVal, out float outBurnDelta, out float outEdgeDist) {
  vec2 clampedUv = clamp(uv, 0.0, 1.0);

  // Organic deckled border displacement along right, top, and bottom margins
  float rightMask = smoothstep(0.92, 1.0, clampedUv.x);
  float topMask = smoothstep(0.92, 1.0, clampedUv.y);
  float bottomMask = 1.0 - smoothstep(0.0, 0.08, clampedUv.y);

  float deckleR = (vnoise(vec2(clampedUv.y * 26.0, uBurnSeed * 3.1)) - 0.5) * 0.030;
  float deckleT = (vnoise(vec2(clampedUv.x * 24.0, uBurnSeed * 5.7 + 4.0)) - 0.5) * 0.026;
  float deckleB = (vnoise(vec2(clampedUv.x * 22.0, uBurnSeed * 7.3 + 9.0)) - 0.5) * 0.022;

  float deckleX = deckleR * rightMask * (1.0 - uIsCover * 0.65);
  float deckleY = (deckleT * topMask + deckleB * bottomMask) * (1.0 - uIsCover * 0.65);

  float localX = (clampedUv.x - 0.5) * uPageWidth + deckleX * 0.56;
  float localY = (clampedUv.y - 0.5) * uPageHeight + deckleY * 0.56;

  float z = pageBaseHeight(clampedUv) + uStackOffsetZ;

  // Under-sheet rests cleanly below the active sheet AND above the page stack
  if (uIsUnderSheet > 0.5) {
    z -= 0.052 + 0.018 * smoothstep(0.25, 0.95, clampedUv.x);
  }

  // Burn rim curl (only on active/top sheet, never on cover or under-sheet)
  outBurnDelta = -1.0;
  if (uIsUnderSheet < 0.5 && uIsCover < 0.5 && uBurn > 0.0005) {
    float arrival = computeBurnArrival(clampedUv, uBurnSeed, protectVal, uEdgeBurn);
    float d = uBurn - arrival;
    outBurnDelta = d;

    // Lift charred rim smoothly up (+Z) and slightly inward toward sheet center
    float liftZone = smoothstep(-0.10, 0.006, d);
    float microRipple = (vnoise(clampedUv * 28.0 + uBurnSeed * 4.3) - 0.5) * 0.028;
    float curlHeight = liftZone * (0.078 + 0.037 * smoothstep(-0.02, 0.015, d) + microRipple);
    z += curlHeight;

    // Pull curling edge slightly toward upper-left sheet center for believable shrinkage
    vec2 inwardDir = normalize(vec2(-0.62, 0.52));
    localX += inwardDir.x * liftZone * 0.048;
    localY += inwardDir.y * liftZone * 0.048;
  }

  // In the short intake between two lines, only the free corner is moving.
  // The upper margin catches the light as the paper relaxes into the stack.
  if (uSettle > 0.0) {
    float flutter = smoothstep(1.41, 1.98, clampedUv.x + clampedUv.y) * uSettle;
    z += 0.28 * flutter;
    localX -= 0.115 * flutter;
    localY -= 0.096 * flutter;
  }

  // Roll the sheet around a travelling cylinder, then let the free edge
  // drape down around the binding. Arc length is conserved through the bend.
  float t = clamp(uTurnProgress, 0.0, 1.0);
  if (t > 0.0) {
    float hinge = -0.5 * uPageWidth;
    // Once the bend reaches the gutter the roll pivots about the seam.
    // The bound edge cannot travel through the stitches, even at the top.
    float sweep = bendAxis(t, clampedUv.y);
    float axis = max(0.0, sweep) * uPageWidth;
    float release = smoothstep(0.0, .486, -sweep);
    float start = release * 3.14159;
    float radius = bendRadius(t);
    float distance = max(0.0, localX - hinge - axis);
    float angle = min(3.14159, start + distance / radius);
    float tail = max(0.0, distance - (3.14159 - start) * radius);
    float travel = distance - radius * (sin(angle) - sin(start)) + tail;
    localX -= travel;
    localY -= travel * 0.031 * sin(t * 3.14159);

    // Relax the arch in the turned part before wrapping it beneath the
    // boards. In particular the old ink must never resurface above the desk.
    float relaxed = smoothstep(.55, 1.62, distance);
    z = mix(z, mix(-.043, -.22, release) + uStackOffsetZ, relaxed);
    z += radius * (cos(start) - cos(angle));
    float fold = hinge - wrapReach(t);
    float wrap = max(0.0, fold - localX);
    float rollRadius = mix(.78, .23, release);
    float backAngle = min(3.14159, wrap / rollRadius);
    float backTail = max(0.0, wrap - 3.14159 * rollRadius);
    localX += wrap - rollRadius * sin(backAngle) + backTail;
    z -= rollRadius * (1.0 - cos(backAngle)) + .28 * smoothstep(0.0, .35, backTail);
  }

  // Distance to outer borders (used for hairline deckled edge silhouette & rim highlight)
  outEdgeDist = min(min(clampedUv.x, 1.0 - clampedUv.x), min(clampedUv.y, 1.0 - clampedUv.y));
  return vec3(localX, localY, z);
}

void main() {
  vUv = uv;
  vTurnAmt = clamp(uTurnProgress, 0.0, 1.0);

  // Sample protection mask once (guard against uninitialized black textures with fallback)
  float protectVal = (uIsCover > 0.5 || uIsUnderSheet > 0.5) ? 0.0 : texture2D(uProtectTex, uv).r;
  vProtect = protectVal;

  float burnDelta = -1.0;
  float edgeDist = 0.5;
  vec3 pos = displacePage(uv, protectVal, burnDelta, edgeDist);
  vBurnDelta = burnDelta;
  vEdgeDist = edgeDist;

  // Finite-difference normals for accurate lighting across the arch, turn curl, and charred lip
  float eps = 0.0085;
  float dummyB = 0.0;
  float dummyE = 0.0;
  vec2 uvX = clamp(uv + vec2(eps, 0.0), 0.0, 1.0);
  vec2 uvXm = clamp(uv - vec2(eps, 0.0), 0.0, 1.0);
  vec2 uvY = clamp(uv + vec2(0.0, eps), 0.0, 1.0);
  vec2 uvYm = clamp(uv - vec2(0.0, eps), 0.0, 1.0);

  vec3 posX = displacePage(uvX, protectVal, dummyB, dummyE);
  vec3 posXm = displacePage(uvXm, protectVal, dummyB, dummyE);
  vec3 posY = displacePage(uvY, protectVal, dummyB, dummyE);
  vec3 posYm = displacePage(uvYm, protectVal, dummyB, dummyE);

  vec3 dx = posX - posXm;
  vec3 dy = posY - posYm;
  vec3 rawN = cross(dx, dy);
  float nLen = length(rawN);
  vec3 localNormal = (nLen > 1e-5) ? (rawN / nLen) : vec3(0.0, 0.0, 1.0);

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vNormal = normalize(mat3(modelMatrix) * localNormal);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;
