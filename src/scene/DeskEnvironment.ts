import * as THREE from 'three';
import { WINDOW_GLSL } from './shaders/window.glsl';
import { WindowLight } from './WindowLight';
import { FOLD_GLSL } from './shaders/fold.glsl';
// Walnut Veneer 02, Jenelle van Heerden / Poly Haven, CC0.
// https://polyhaven.com/a/walnut_veneer_02 — 2K diffuse map encoded locally as WebP.
import walnutUrl from './walnut.webp';
import walnutPreviewUrl from './walnut-preview.webp?inline';

const DESK_VERTEX_SHADER = /* glsl */ `
varying vec2 vDesk;
varying vec3 vWorld;
void main() {
  vDesk = position.xy;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const DESK_FRAGMENT_SHADER = /* glsl */ `
${FOLD_GLSL}
${WINDOW_GLSL}
uniform float uTurning, uWindowOffset;
uniform sampler2D uWood;
uniform float uLoaded;
uniform float uSunShaftAngle, uWarmth, uAmbientCoolness, uTime;
uniform vec2 uBook;
varying vec2 vDesk;
varying vec3 vWorld;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = r * p * 2.05 + vec2(13.1, 7.9);
    a *= 0.5;
  }
  return s;
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}


void main() {
  vec2 p = vDesk;
  // A single large cut of satin-finished walnut. The photograph carries the grain
  // and vessel detail, so highlights can stay small and soft, even in close-up.
  vec2 st = mat2(.998,.060,-.060,.998) * p / 11.0 + vec2(.42, .46);
  vec3 wood = mix(vec3(.35, .211, .13), texture2D(uWood, st).rgb, uLoaded);
  vec3 pigment = pow(max(wood,vec3(.001)),vec3(1.48,1.53,1.52));
  vec2 relief = vec2(dFdx(wood.r), dFdy(wood.r));
  vec3 N = normalize(vec3(-relief * .94, 1.0));
  vec3 V = normalize(cameraPosition - vWorld);
  float a = abs(uSunShaftAngle);
  a = a < .25 ? .62 : a;
  vec2 L = vec2(cos(a), sin(a));
  vec2 across = vec2(-L.y,L.x);
  float u = dot(p,L);
  float v = dot(p,across) + .09 - uWindowOffset * 4.;

  // Penumbra of window jambs and a slow, out-of-focus leaf canopy.
  float breeze = sin(.255*uTime)*.065 + sin(.63*uTime)*.024;
  float leaves = fbm3(p * vec2(1.15, 1.72) + vec2(breeze, breeze*.31));
  float spill = 1.0 - smoothstep(.8, 3.3, abs(v));
  float mainPane = 1.0 - smoothstep(.73, 1.29, abs(v + .16*(leaves-.5)));
  float sidePane = 1.0 - smoothstep(.28,.59,abs(v + 1.80));
  float canopy = mix(.32,1.,smoothstep(.23,.55,leaves));
  float sun = (mainPane + .48*sidePane) * mix(canopy,1.,.24) * smoothstep(-5.4,4.,u);
  vec3 ambient = mix(vec3(.053,.088,.15),vec3(.026,.063,.125),uAmbientCoolness);
  vec3 warm = mix(vec3(.56,.49,.41),vec3(1.01,.71,.42),uWarmth);
  float shade = smoothstep(.34,.96,uAmbientCoolness);
  warm = mix(warm,vec3(.148,.367,.71), shade);
  ambient *= mix(vec3(1.), vec3(.49,.72,1.28), shade);
  vec3 light = ambient + warm * ((sun * .57 + spill * .045) * (1.-.47*shade));
  vec3 reflected = reflect(-V,N);
  float gloss = exp(-10.5 * pow(length(reflected.xy-vec2(.48,.18)),2.));
  vec3 col = pigment * light;
  col += warm * (gloss * (.010 + .037 * sun) + .003*spill);
  col += vec3(.0014,.0035,.0055) * (1. + .68*gloss);

  col *= (1. - .64 * branchShadow(vWorld)) * (1. - .59 * uWindow.y);

  // The cover and the open spine have different footprints. Contact stays
  // pinned to the boards while the long shadow follows the sun direction.
  vec2 halfBook = vec2(2.02 + uBook.y*.5, 2.03*uBook.x);
  vec2 center = vec2(-uBook.y*.5,0.);
  float radius = p.x > 0. && p.y > 0. ? .33 : .075;
  float ao = sdRoundedBox(p-center,halfBook,radius);
  float castD = sdRoundedBox(p-center+L*.38,halfBook,radius+.055);
  col *= .17 + .83 * smoothstep(-.09,.24,ao);
  col *= mix(.28,.54,1.-mainPane) + mix(.72,.46,1.-mainPane)*smoothstep(-.09,.18,castD);
  if (uTurning > .20 && uTurning < .96) {
    float axis = bendAxis(uTurning, p.y / (4. * uBook.x) + .5);
    float lip = 4. * (2. * axis - 1.) + 3.14159 * bendRadius(uTurning);
    float reach = min(-lip,4.18);
    float shadow = smoothstep(-.67,-.12, p.x + 2. + reach)
      * (1. - smoothstep(1.92,2.25,abs((p.y+.46)/uBook.x)));
    float trailing = 4. * max(0.,axis) - 2. + bendRadius(uTurning);
    shadow *= (1. - smoothstep(trailing-.42,trailing+.05,p.x)) * smoothstep(.2,.34,uTurning);
    col *= 1. - .72 * shadow * (1.-smoothstep(.72,.96,uTurning));
  }
  // Flag the outer edges to keep the journal brightest in the scene.
  col *= 1.0 - .70 * smoothstep(2.45, 5.0, length(p*vec2(.92,1.18)));
  col *= 1.0 - .79 * smoothstep(4.8, 9., length(p));
  gl_FragColor = vec4(col, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// The desk sits below the book boards and the two sleeves rest just above it.
export const DESK_Z = -0.58;

function penShadow(
  group: THREE.Group,
  length: number,
  radius: number,
  angle: number,
  disposables: Array<{ dispose: () => void }>,
  z: number,
): void {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Two blurred silhouettes, one at contact and one cast down-left.
  const direction = 0.63 - angle;
  for (const [blur, offset, alpha] of [
    [7, 31, 0.74],
    [4, 6, 0.88],
  ]) {
    ctx.save();
    ctx.translate(256 - Math.cos(direction) * offset, 64 + Math.sin(direction) * offset);
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = `rgba(4, 3, 2, ${alpha})`;
    ctx.beginPath();
    ctx.roundRect(-202, -16, 404, 32, 16);
    ctx.fill();
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, color: 0x110c05 });
  const geo = new THREE.PlaneGeometry(length * 1.25, radius * 8);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 0, z);
  group.add(mesh);
  disposables.push(geo, mat, map);
}

/**
 * Matte-black lacquer & brushed-brass fountain pen resting diagonally near the
 * upper-right walnut desk margin, catching warm amber sunlight on its 18k gold nib.
 */
function createFountainPen(disposables: Array<{ dispose: () => void }>): THREE.Group {
  const pen = new THREE.Group();
  pen.name = 'desk-fountain-pen';

  const matteBlack = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#0d1519'),
    roughness: 0.22,
    metalness: 0.14,
  });
  const satinGrip = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1e2022'),
    roughness: 0.34,
    metalness: 0.22,
  });
  const brushedBrass = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#d2a658'),
    emissive: new THREE.Color('#3a260a'),
    emissiveIntensity: 0.22,
    roughness: 0.32,
    metalness: 0.9,
  });
  const goldNibMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#f0c869'),
    emissive: new THREE.Color('#6b4810'),
    emissiveIntensity: 0.64,
    roughness: 0.395,
    metalness: 0.91,
  });
  const slitMat = new THREE.MeshBasicMaterial({ color: '#0d0904' });
  disposables.push(matteBlack, satinGrip, brushedBrass, goldNibMat, slitMat);

  // Orient body along local X axis (nib pointing -X toward journal)
  const body = new THREE.Group();
  body.position.set(0, 0, 0.0);

  // Main tapered matte-black barrel
  const barrelGeo = new THREE.CylinderGeometry(0.062, 0.072, 1.38, 20);
  barrelGeo.rotateZ(Math.PI * 0.5);
  const barrel = new THREE.Mesh(barrelGeo, matteBlack);
  barrel.position.set(0.28, 0, 0);
  body.add(barrel);
  disposables.push(barrelGeo);

  // Rounded rear finial + brass trim ring
  const finialGeo = new THREE.SphereGeometry(0.062, 16, 12);
  finialGeo.scale(1.45, 1.0, 1.0);
  const finial = new THREE.Mesh(finialGeo, matteBlack);
  finial.position.set(0.98, 0, 0);
  body.add(finial);
  disposables.push(finialGeo);

  const rearRingGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.036, 20);
  rearRingGeo.rotateZ(Math.PI * 0.5);
  const rearRing = new THREE.Mesh(rearRingGeo, brushedBrass);
  rearRing.position.set(0.89, 0, 0);
  body.add(rearRing);
  disposables.push(rearRingGeo);

  // Prominent brushed-brass center band collar
  const bandGeo = new THREE.CylinderGeometry(0.076, 0.076, 0.095, 22);
  bandGeo.rotateZ(Math.PI * 0.5);
  const band = new THREE.Mesh(bandGeo, brushedBrass);
  band.position.set(-0.36, 0, 0);
  body.add(band);
  disposables.push(bandGeo);

  const thinRingGeo = new THREE.CylinderGeometry(0.074, 0.074, 0.022, 22);
  thinRingGeo.rotateZ(Math.PI * 0.5);
  const thinRing = new THREE.Mesh(thinRingGeo, brushedBrass);
  thinRing.position.set(-0.44, 0, 0);
  body.add(thinRing);
  disposables.push(thinRingGeo);

  // Subtle brushed-brass pocket clip along upper side of barrel
  const clipGeo = new THREE.BoxGeometry(0.68, 0.022, 0.018);
  const clip = new THREE.Mesh(clipGeo, brushedBrass);
  clip.position.set(0.46, 0.041, 0.058);
  clip.rotation.z = -0.025;
  body.add(clip);
  disposables.push(clipGeo);

  const clipBallGeo = new THREE.SphereGeometry(0.02, 10, 10);
  const clipBall = new THREE.Mesh(clipBallGeo, brushedBrass);
  clipBall.position.set(0.11, 0.048, 0.065);
  body.add(clipBall);
  disposables.push(clipBallGeo);

  // Tapered grip section
  const gripGeo = new THREE.CylinderGeometry(0.068, 0.046, 0.34, 20);
  gripGeo.rotateZ(Math.PI * 0.5);
  const grip = new THREE.Mesh(gripGeo, satinGrip);
  grip.position.set(-0.62, 0, 0);
  body.add(grip);
  disposables.push(gripGeo);

  // Sculpted 18k gold fountain nib (beveled spade silhouette catching amber glint)
  const nibShape = new THREE.Shape();
  nibShape.moveTo(0, -0.044);
  nibShape.quadraticCurveTo(-0.14, -0.06, -0.21, -0.042);
  nibShape.quadraticCurveTo(-0.31, -0.02, -0.37, 0);
  nibShape.quadraticCurveTo(-0.31, 0.02, -0.21, 0.042);
  nibShape.quadraticCurveTo(-0.14, 0.06, 0, 0.044);
  nibShape.closePath();

  const nibGeo = new THREE.ExtrudeGeometry(nibShape, {
    depth: 0.012,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 14,
  });
  nibGeo.translate(0, 0, -0.006);
  const nib = new THREE.Mesh(nibGeo, goldNibMat);
  nib.position.set(-0.75, 0, 0.028);
  nib.rotation.y = -0.022;
  // A slightly vaulted nib catches a narrow highlight along its length.
  const nibVertices = nibGeo.attributes.position;
  for (let i = 0; i < nibVertices.count; ++i) {
    nibVertices.setZ(i, nibVertices.getZ(i) - 5.1 * nibVertices.getY(i) ** 2);
  }
  nibGeo.computeVertexNormals();
  body.add(nib);
  // Twin curved chased lines on the shoulders, following the actual arch.
  for (const side of [-1, 1]) {
    const fluting = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.788, 0.034 * side, 0.034),
      new THREE.Vector3(-0.879, 0.041 * side, 0.029),
      new THREE.Vector3(-1.018, 0.01 * side, 0.036),
    );
    const engraving = new THREE.TubeGeometry(fluting, 14, 0.0024, 5, false);
    body.add(new THREE.Mesh(engraving, slitMat));
    disposables.push(engraving);
  }
  disposables.push(nibGeo);

  // Fine breather hole & slit detail on top of nib
  const slitGeo = new THREE.BoxGeometry(0.22, 0.0045, 0.005);
  const slit = new THREE.Mesh(slitGeo, slitMat);
  slit.position.set(-1.01, 0, 0.04);
  body.add(slit);
  disposables.push(slitGeo);

  const holeGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 10);
  holeGeo.rotateX(Math.PI * 0.5);
  const hole = new THREE.Mesh(holeGeo, slitMat);
  hole.position.set(-0.9, 0, 0.04);
  body.add(hole);
  disposables.push(holeGeo);

  // Turned ribbing around the section, thin gilt bands, and a gently worn finial.
  for (const [x, r, width] of [
    [-0.755, 0.064, 0.018],
    [-0.286, 0.072, 0.013],
    [0.837, 0.071, 0.009],
    [0.907, 0.071, 0.017],
  ]) {
    const trim = new THREE.CylinderGeometry(r, r, width, 32).rotateZ(Math.PI * 0.5);
    const ring = new THREE.Mesh(trim, brushedBrass);
    ring.position.x = x;
    body.add(ring);
    disposables.push(trim);
  }
  const ridges = new THREE.TorusGeometry(0.057, 0.003, 6, 28).rotateY(Math.PI * 0.5);
  for (let i = 0; i < 5; ++i) {
    const rib = new THREE.Mesh(ridges, matteBlack);
    rib.position.x = -0.55 + i * 0.014;
    body.add(rib);
  }
  disposables.push(ridges);
  pen.add(body);
  pen.position.set(2.99, 1.407, DESK_Z + 0.073);
  pen.rotation.z = 0.911;
  pen.scale.setScalar(0.94);
  penShadow(pen, 2.11, 0.075, pen.rotation.z, disposables, -0.075);

  return pen;
}

/**
 * Translucent yellow chisel highlighter barrel resting quietly in the moody
 * lower-left walnut desk shadow.
 */
function createHighlighter(disposables: Array<{ dispose: () => void }>): THREE.Group {
  const hl = new THREE.Group();
  hl.name = 'desk-yellow-highlighter';

  const barrelMat = new THREE.MeshPhysicalMaterial({
    clearcoat: 0.57,
    clearcoatRoughness: 0.17,
    color: new THREE.Color('#9a7e26'),
    emissive: new THREE.Color('#281f05'),
    emissiveIntensity: 0.14,
    roughness: 0.24,
    metalness: 0.05,
    transparent: true,
    opacity: 0.86,
  });
  const innerCoreMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#8a6810'),
    emissive: new THREE.Color('#3a2c08'),
    emissiveIntensity: 0.16,
    roughness: 0.65,
    metalness: 0.0,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#181c1d'),
    roughness: 0.48,
    metalness: 0.12,
  });
  const feltTipMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b8941a'),
    roughness: 0.88,
    metalness: 0.0,
  });
  disposables.push(barrelMat, innerCoreMat, trimMat, feltTipMat);

  // Inner ink reservoir visible softly through translucent barrel
  const coreGeo = new THREE.CylinderGeometry(0.056, 0.056, 0.92, 14);
  coreGeo.rotateZ(Math.PI * 0.5);
  const core = new THREE.Mesh(coreGeo, innerCoreMat);
  core.position.set(-0.08, 0, 0);
  hl.add(core);
  disposables.push(coreGeo);

  // Flat-sided oval translucent yellow barrel
  const barrelGeo = new THREE.CylinderGeometry(0.088, 0.095, 1.12, 18);
  barrelGeo.rotateZ(Math.PI * 0.5);
  barrelGeo.scale(1.0, 1.0, 0.78);
  const barrel = new THREE.Mesh(barrelGeo, barrelMat);
  barrel.position.set(-0.08, 0, 0);
  hl.add(barrel);
  disposables.push(barrelGeo);

  // Matte printed wrap and foil gauge mark.
  const stripeGeo = new THREE.CylinderGeometry(0.096, 0.095, 0.37, 32);
  stripeGeo.rotateZ(Math.PI * 0.5);
  stripeGeo.scale(1.0, 1.0, 0.79);
  const stripe = new THREE.Mesh(stripeGeo, trimMat);
  stripe.position.set(-0.09, 0, 0);
  hl.add(stripe);
  disposables.push(stripeGeo);
  const label = document.createElement('canvas');
  label.width = 384;
  label.height = 128;
  const ctx = label.getContext('2d')!;
  ctx.fillStyle = '#e8d28b';
  ctx.fillRect(12, 7, 360, 3);
  ctx.fillRect(12, 118, 360, 3);
  ctx.beginPath();
  ctx.moveTo(42, 39);
  ctx.lineTo(121, 39);
  ctx.lineTo(91, 90);
  ctx.lineTo(42, 90);
  ctx.fill();
  ctx.font = 'bold 55px Arial, sans-serif';
  ctx.fillText('2–5 mm', 135, 84);
  const print = new THREE.CanvasTexture(label);
  print.colorSpace = THREE.SRGBColorSpace;
  const ink = new THREE.MeshStandardMaterial({
    color: 0xe3c87f,
    map: print,
    transparent: true,
    roughness: 0.46,
    metalness: 0.21,
    depthWrite: false,
  });
  const gauge = new THREE.PlaneGeometry(0.346, 0.128, 1, 12);
  const pos = gauge.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = pos.getY(i) / 0.096;
    pos.setXYZ(i, pos.getX(i), 0.097 * Math.sin(t), 0.077 * Math.cos(t));
  }
  gauge.computeVertexNormals();
  const inkMesh = new THREE.Mesh(gauge, ink);
  inkMesh.position.x = -0.09;
  inkMesh.renderOrder = 2;
  hl.add(inkMesh);
  disposables.push(gauge, ink, print);

  // Rear end plug
  const plugGeo = new THREE.CylinderGeometry(0.084, 0.088, 0.14, 16);
  plugGeo.rotateZ(Math.PI * 0.5);
  plugGeo.scale(1.0, 1.0, 0.78);
  const plug = new THREE.Mesh(plugGeo, trimMat);
  plug.position.set(-0.68, 0, 0);
  hl.add(plug);
  disposables.push(plugGeo);

  // Tapered front collar
  const collarGeo = new THREE.CylinderGeometry(0.089, 0.056, 0.18, 32);
  collarGeo.rotateZ(Math.PI * 0.5);
  collarGeo.scale(1.0, 1.0, 0.78);
  const collar = new THREE.Mesh(collarGeo, trimMat);
  collar.position.set(0.54, 0, 0);
  hl.add(collar);
  disposables.push(collarGeo);
  for (const x of [0.45, 0.47, 0.491]) {
    const rib = new THREE.CylinderGeometry(0.092, 0.092, 0.012, 30).rotateZ(Math.PI * 0.5).scale(1, 1, 0.78);
    const ridge = new THREE.Mesh(rib, trimMat);
    ridge.position.x = x;
    hl.add(ridge);
    disposables.push(rib);
  }

  // Angled chisel felt nib peeking out
  const tipShape = new THREE.Shape();
  tipShape.moveTo(0, -0.042);
  tipShape.lineTo(0.14, -0.042);
  tipShape.lineTo(0.09, 0.042);
  tipShape.lineTo(0, 0.042);
  tipShape.closePath();
  const tipGeo = new THREE.ExtrudeGeometry(tipShape, {
    depth: 0.044,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 2,
  });
  tipGeo.translate(0, 0, -0.022);
  const tip = new THREE.Mesh(tipGeo, feltTipMat);
  tip.position.set(0.61, 0, 0);
  hl.add(tip);
  disposables.push(tipGeo);

  const endRing = new THREE.CylinderGeometry(0.096, 0.096, 0.016, 24).rotateZ(Math.PI * 0.5);
  endRing.scale(1, 1, 0.79);
  const band = new THREE.Mesh(endRing, trimMat);
  band.position.x = -0.555;
  hl.add(band);
  disposables.push(endRing);
  hl.position.set(-3.31, -1.05, DESK_Z + 0.087);
  hl.rotation.z = 0.84;
  hl.scale.setScalar(1.16);
  penShadow(hl, 1.47, 0.092, hl.rotation.z, disposables, -0.072);

  return hl;
}

export class DeskEnvironment {
  public readonly group = new THREE.Group();
  public readonly ready: Promise<void>;
  readonly window = new WindowLight();
  private readonly pen: THREE.Group;
  private readonly marker: THREE.Group;
  private readonly deskMat: THREE.ShaderMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor() {
    this.group.name = 'desk-environment';
    const deskGeo = new THREE.PlaneGeometry(40, 26);
    this.deskMat = new THREE.ShaderMaterial({
      vertexShader: DESK_VERTEX_SHADER,
      fragmentShader: DESK_FRAGMENT_SHADER,
      uniforms: {
        ...this.window.uniforms,
        uWood: { value: null },
        uLoaded: { value: 0 },
        uTurning: { value: 0 },
        uWindowOffset: { value: 0 },
        uBook: { value: new THREE.Vector2(1, 0.35) },
        uSunShaftAngle: { value: -0.58 },
        uWarmth: { value: 0.85 },
        uAmbientCoolness: { value: 0.3 },
        uTime: { value: 0 },
      },
    });
    const loader = new THREE.TextureLoader();
    let sharp = false;
    const surface = (url: string, preview: boolean) => new Promise<void>(resolve => {
      const texture = loader.load(url, () => {
        if (!sharp || !preview) {
          this.deskMat.uniforms.uWood.value = texture;
          this.deskMat.uniforms.uLoaded.value = 1;
          sharp = !preview;
        }
        resolve();
      }, undefined, () => resolve());
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      this.disposables.push(texture);
    });
    this.ready = surface(walnutPreviewUrl, true);
    void surface(walnutUrl, false);

    const desk = new THREE.Mesh(deskGeo, this.deskMat);
    desk.name = 'walnut-desk-plane';
    desk.position.z = DESK_Z;
    this.pen = createFountainPen(this.disposables);
    this.marker = createHighlighter(this.disposables);
    // The pen and marker cross the same light as the desk. Compress only
    // bright metal reflections at grazing angles so the nib retains its slit.
    const materials = new Set<THREE.MeshStandardMaterial>();
    for (const prop of [this.pen, this.marker]) {
      prop.traverse(o => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
          materials.add(o.material);
        }
      });
    }
    for (const material of materials) {
      material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, this.window.uniforms);
        shader.vertexShader = 'varying vec3 vPropPos;\n' + shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\n vPropPos = (modelMatrix * vec4(transformed, 1.)).xyz;',
        );
        shader.fragmentShader = WINDOW_GLSL + 'varying vec3 vPropPos;\n' + shader.fragmentShader.replace(
          '#include <opaque_fragment>', /* glsl */ `
            float bright = max(0., dot(outgoingLight, vec3(.213,.715,.072)) - .29);
            float shoulder = 1.3 * smoothstep(.0,.27,uWindow.x);
            outgoingLight *= (1. - .82 * branchShadow(vPropPos)) * (1. - .52 * uWindow.y)
              / (1. + shoulder * bright);
            #include <opaque_fragment>`,
        );
      };
    }
    this.group.add(desk, this.pen, this.marker);
    this.disposables.push(deskGeo, this.deskMat);
  }

  get wood(): THREE.Texture {
    return this.deskMat.uniforms.uWood.value;
  }

  public setBookSize(heightScale: number, bindingInset = 0.35, width = 8): void {
    this.deskMat.uniforms.uBook.value.set(heightScale, bindingInset);
    const narrow = Math.max(1 - THREE.MathUtils.smoothstep(width, 5.05, 5.86), THREE.MathUtils.smoothstep(heightScale, 1, 1.14));
    this.pen.position.x = 2.99 + 0.24 * narrow;
    this.marker.position.x = -3.31 - 0.22 * narrow;
    this.marker.position.y = -1.05 + .58 * (1 - THREE.MathUtils.smoothstep(heightScale, .65, .99));
    this.pen.position.x += .28 * narrow;
  }

  public setHdrPipeline(enabled: boolean): void {
    // Only the direct framebuffer needs tone mapping. Linear offscreen targets
    // are transformed once at the end of the post-processing chain.
    this.deskMat.toneMapped = !enabled;
    this.deskMat.needsUpdate = true;
  }

  public update(sunShaftAngle: number, warmth: number, ambientCoolness: number, timeSec: number, turn: number, offset: number): void {
    const u = this.deskMat.uniforms;
    u.uSunShaftAngle.value = sunShaftAngle;
    u.uWarmth.value = warmth;
    u.uAmbientCoolness.value = ambientCoolness;
    u.uTime.value = timeSec;
    u.uTurning.value = turn;
    u.uWindowOffset.value = offset;
  }

  public dispose(): void {
    this.window.dispose();
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
