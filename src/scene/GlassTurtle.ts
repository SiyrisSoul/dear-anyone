import * as THREE from 'three';
import { keepsakeLift } from './keepsakeLift';
import type { QualityTier } from '../types';
import { getPageSurfacePointAndNormal } from './JournalGeometry';

// Amber window and cool room reflected in a cast-green charm. Analytic
// refraction approximates the scatter from the paper underneath, avoiding a
// full scene transmission pass each time the tiny charm is visible.
const JADE_VERTEX = /* glsl */ `
varying vec3 vN, vView, vLocal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  vN = normalize(mat3(modelMatrix)*normal);
  vView = cameraPosition - world.xyz;
  vLocal = position;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const JADE_FRAGMENT = /* glsl */ `
uniform float uGlow, uOpacity;
varying vec3 vN, vView, vLocal;

float fleck(vec3 p) {
  p = fract(p * .1031);
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}

// Interpolate in casting space. The pattern cannot swim when the camera moves.
float marbling(vec3 point) {
  vec3 i = floor(point);
  vec3 f = fract(point);
  f = f*f*(3.-2.*f);
  vec2 offsets = vec2(0.,1.);
  vec4 lower = vec4(fleck(i),fleck(i+offsets.yxx),fleck(i+offsets.xyx),fleck(i+offsets.yyx));
  vec4 upper = vec4(fleck(i+offsets.xxy),fleck(i+offsets.yxy),fleck(i+offsets.xyy),fleck(i+1.));
  vec4 layer = mix(lower,upper,f.z);
  vec2 row = mix(layer.xz,layer.yw,f.x);
  return mix(row.x,row.y,f.y);
}

void main() {
  float fine = 1. - smoothstep(.0005,.006,length(fwidth(vLocal)));
  float mist = marbling(vLocal*33.7)-.5;
  float pulp = marbling(vLocal*113.4)-.5;
  float dust = (fleck(floor(vLocal*434.))-.5)*fine;
  vec3 n = vN + vec3(pulp, mist, dust) * vec3(.026, .023, .014);
  vec3 N = normalize(n);
  vec3 V = normalize(vView);
  vec3 L = normalize(vec3(.78,.54,.81));
  vec3 R = reflect(-V,N);
  vec3 T = refract(-V,N,1./1.49);
  float facing = clamp(dot(N,V),0.,1.);
  float grazing = 1. - facing;
  // Inner echoes from the underside of the casting. The far surface redirects
  // light to a thin off-centre crescent opposite the window.
  vec3 back = normalize(N + 2. * dot(-T,N)*T);
  vec3 exitRay = refract(T,-back,1.49);
  float focus = max(dot(normalize(vec3(.64,.50,-.46)),exitRay),0.);
  float beam = smoothstep(-.53,1.,dot(N,L));
  float path = max(.15,dot(-T,N)) * (1.8 + .14*mist + .08*pulp);
  vec3 through = exp(-vec3(2.04,.67,1.65)*path);
  vec3 jade = through * vec3(.87,1.,.64) * (.20+.64*beam+.11*uGlow + .068*dust);
  float opposite = max(0.,dot(N,normalize(vec3(-.72,-.73,.12))));
  float crest = exp(-58.*abs(grazing-.46-.074*mist));
  float flare = pow(focus,9.) + (.74+.57*pulp)*crest;
  jade += vec3(.17,.40,.032)*flare*(.14+.86*opposite);
  jade += vec3(.079,.25,.051)*opposite*pow(1.-abs(grazing-.35),4.);
  jade *= 1.-.83*smoothstep(.46,.86,grazing);
  // Shade the neck/shell join and where the paws tuck under the rim.
  float head = smoothstep(.094,.120,vLocal.z);
  float seam = smoothstep(-.006,.045,vLocal.x - .045*head);
  float occlusion = (.28+.72*seam)*(.53+.47*smoothstep(.001,.14,vLocal.z));
  jade *= occlusion;
  // A directional bank of imperfect glass panes and a second cooler edge
  // reflection break across the subtle ripples of the cast surface.
  vec2 q = mat2(.91,-.42,.42,.91)*(R.xy-L.xy);
  q.y += .25*q.x*q.x+.04*pulp;
  float pane = (1.-smoothstep(.125,.168,abs(q.x))) *
               (1.-smoothstep(.032,.073,abs(q.y))) * smoothstep(.15,.3,R.z);
  float bars = smoothstep(.003,.018,abs(q.x+.045))*smoothstep(.001,.009,abs(q.x-.079));
  float glint = clamp(dot(R,L)+.0012*dust,0.,1.);
  float spark = clamp(dot(R,normalize(vec3(.41,.67,1.))),0.,1.);
  vec3 light = vec3(1.,.88,.67) *
    (.22*pow(glint,17.) + 1.85*pow(glint,385.) + .66*pane*bars + .48*pow(spark,332.));
  float rim = clamp(dot(R,normalize(vec3(-.81,.25,-.45))),0.,1.);
  light += vec3(.49,.8,.93) * (.33*pow(rim,51.) + .045*pow(grazing,5.));
  light *= mix(.38,1.,seam);
  // Sparse flecks suspended below the polished surface, filtered in wide shots.
  float bubble = smoothstep(.37,.54,pulp+.09*mist);
  light += vec3(.087,.15,.057)*bubble*fine*beam;
  gl_FragColor = vec4(jade + light, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function hash2D(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Draws a softly wobbled hand-painted polyline between two canvas points so
 * painted carapace seams match the organic lacquer brushwork of the real toy.
 */
function traceOrganicSegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  seed: number,
  wobbleAmp = 3.2,
  moveToFirst = true,
): void {
  const steps = 14;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const envelope = Math.sin(t * Math.PI);
    const wave =
      (Math.sin(t * 9.5 + seed * 3.1) * 0.6 + Math.cos(t * 17.0 - seed * 5.7) * 0.4) * wobbleAmp * envelope;
    const px = x0 + dx * t + nx * wave;
    const py = y0 + dy * t + ny * wave;
    if (i === 0 && moveToFirst) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
}

interface ShellTextureSet {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
}

/**
 * Generates the 512x512 polar-mapped carapace textures.
 *   1. Central rounded pentagon plate at dome apex
 *   2. Wide front collar plate facing the head (+X / right of canvas)
 *   3. Two lateral side plates
 *   4. Two rear wedge plates split along the center spine seam (-X / left of canvas)
 * Separated by thick hand-painted charcoal-black grooves and framed by a thick
 * glossy black equator band.
 */
function createShellTextures(): ShellTextureSet {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rimR = size * 0.457; // maps to polar UV edge r=0.457

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  const emissiveCanvas = document.createElement('canvas');
  emissiveCanvas.width = size;
  emissiveCanvas.height = size;
  const eCtx = emissiveCanvas.getContext('2d')!;

  // Helper converting normalized dome polar coords (nx=+front, ny=+left) -> canvas px
  const pt = (nx: number, ny: number): [number, number] => [cx + nx * rimR, cy - ny * rimR];

  // Base fill: deep glossy charcoal-black lacquer covering rim and seams cleanly
  aCtx.fillStyle = '#111512';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#626262';
  bCtx.fillRect(0, 0, size, size);

  // Black painted enamel: satin-gloss (~0.18 -> 46/255)
  rCtx.fillStyle = 'rgb(46,46,46)';
  rCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Fill green plate interior circle inside thick equator band
  const innerRimR = rimR * 0.805;

  // Base rich vivid emerald-lime gradient mimicking translucent green resin dome
  const greenGrad = aCtx.createRadialGradient(cx + 28, cy - 16, 20, cx, cy, innerRimR * 1.06);
  greenGrad.addColorStop(0.0, '#26ab66');
  greenGrad.addColorStop(0.42, '#0c8e53');
  greenGrad.addColorStop(0.78, '#0d7e48');
  greenGrad.addColorStop(1.0, '#065638');

  const drawInnerRimPath = (ctx: CanvasRenderingContext2D, rScale = 1.0) => {
    ctx.beginPath();
    const segs = 96;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const wobble = 1.0 + Math.sin(th * 6.0 + 0.4) * 0.012 + Math.cos(th * 11.0 - 0.7) * 0.008;
      // Slightly wider front-back oval softness matching real painted band
      const rad = innerRimR * rScale * wobble;
      const px = cx + Math.cos(th) * rad;
      const py = cy + Math.sin(th) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Paint green plate base on albedo, emissive, bump, roughness
  aCtx.save();
  drawInnerRimPath(aCtx, 1.0);
  aCtx.fillStyle = greenGrad;
  aCtx.fill();

  // Subtle organic internal resin clouding & micro air-bubble mottling inside green plates
  aCtx.clip();
  for (let i = 0; i < 65; i++) {
    const angle = hash2D(i, 1.7) * Math.PI * 2;
    const dist = Math.sqrt(hash2D(i, 4.3)) * innerRimR * 0.92;
    const bx = cx + Math.cos(angle) * dist;
    const by = cy + Math.sin(angle) * dist;
    const br = 12 + hash2D(i, 9.1) * 36;
    const g = aCtx.createRadialGradient(bx, by, 2, bx, by, br);
    const bright = i % 2 === 0;
    g.addColorStop(0, bright ? 'rgba(92, 255, 86, 0.14)' : 'rgba(6, 118, 22, 0.15)');
    g.addColorStop(1, 'rgba(20, 210, 38, 0)');
    aCtx.fillStyle = g;
    aCtx.beginPath();
    aCtx.arc(bx, by, br, 0, Math.PI * 2);
    aCtx.fill();
  }
  aCtx.restore();

  // Emissive green base (strictly green plates glow, black lines stay deep crisp black)
  drawInnerRimPath(eCtx, 1.0);
  const eGrad = eCtx.createRadialGradient(cx + 22, cy - 10, 12, cx, cy, innerRimR);
  eGrad.addColorStop(0.0, '#168747');
  eGrad.addColorStop(0.75, '#05642e');
  eGrad.addColorStop(1.0, '#064a20');
  eCtx.fillStyle = eGrad;
  eCtx.fill();

  // Glossy ~0.07 roughness on emerald green plates (18/255)
  drawInnerRimPath(rCtx, 1.0);
  rCtx.fillStyle = 'rgb(34,34,34)';
  rCtx.fill();

  // Bump map: plates gently pillowed upward (+bright), seams recessed subtly (-dark), outer rim lip slightly proud
  drawInnerRimPath(bCtx, 1.0);
  bCtx.fillStyle = '#c4c4c4';
  bCtx.fill();

  // Six plate boundaries from the charm.
  const vFrontL = pt(0.35, 0.25);
  const vFrontR = pt(0.35, -0.25);
  const vBackR = pt(-0.08, -0.35);
  const vRear = pt(-0.37, 0.0);
  const vBackL = pt(-0.08, 0.35);

  // Radial seam endpoints anchored cleanly into the outer thick black band
  const rFrontL = pt(0.62, 0.6);
  const rFrontR = pt(0.62, -0.6);
  const rBackL = pt(-0.29, 0.81);
  const rBackR = pt(-0.29, -0.81);
  const rRear = pt(-0.88, 0.0);

  const paintSeamsOnContext = (ctx: CanvasRenderingContext2D, color: string, lineWidth: number) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth * 0.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Central rounded pentagon plate seam
    ctx.beginPath();
    traceOrganicSegment(ctx, vFrontL[0], vFrontL[1], vFrontR[0], vFrontR[1], 1.1, 3.8, true);
    traceOrganicSegment(ctx, vFrontR[0], vFrontR[1], vBackR[0], vBackR[1], 2.3, 3.4, false);
    traceOrganicSegment(ctx, vBackR[0], vBackR[1], vRear[0], vRear[1], 3.7, 3.2, false);
    traceOrganicSegment(ctx, vRear[0], vRear[1], vBackL[0], vBackL[1], 4.9, 3.2, false);
    traceOrganicSegment(ctx, vBackL[0], vBackL[1], vFrontL[0], vFrontL[1], 6.2, 3.4, false);
    ctx.closePath();
    ctx.stroke();

    // 5 outward dividing seams creating front collar + 2 lateral side + 2 rear wedge plates
    const rays: Array<[[number, number], [number, number], number]> = [
      [vFrontL, rFrontL, 7.1],
      [vFrontR, rFrontR, 8.4],
      [vBackL, rBackL, 9.6],
      [vBackR, rBackR, 10.8],
      [vRear, rRear, 12.2],
    ];
    for (const [p0, p1, seed] of rays) {
      ctx.beginPath();
      traceOrganicSegment(ctx, p0[0], p0[1], p1[0], p1[1], seed, 3.0, true);
      ctx.stroke();
    }

    // Thick outer glossy black equator band ring
    drawInnerRimPath(ctx, 1.015);
    ctx.lineWidth = 9;
    ctx.stroke();

    ctx.restore();
  };

  // Soft darker emerald inner meniscus bleed right beside each black groove
  paintSeamsOnContext(aCtx, 'rgba(6, 52, 12, 0.55)', 68);
  // Crisp thick hand-painted charcoal-black grooves (#111512)
  paintSeamsOnContext(aCtx, '#111512', 46);
  // Tiny subtle gloss-edge brush texture inside black paint
  paintSeamsOnContext(aCtx, '#171b18', 22);

  // Subtle black outer rim darkening
  aCtx.save();
  drawInnerRimPath(aCtx, 1.12);
  aCtx.strokeStyle = '#0e120f';
  aCtx.lineWidth = 56;
  aCtx.stroke();
  aCtx.restore();

  // Slightly raised lacquered outer rim ridge & gently recessed black groove seams on bump map
  paintSeamsOnContext(bCtx, '#7d7d7d', 62);
  paintSeamsOnContext(bCtx, '#3f3f3f', 42);
  bCtx.save();
  drawInnerRimPath(bCtx, 1.09);
  bCtx.strokeStyle = '#a8a8a8';
  bCtx.lineWidth = 38;
  bCtx.stroke();
  bCtx.restore();

  // Roughness: black grooves satin-gloss (46/255 = 0.18), plates wet-gloss (18/255 = 0.07)
  paintSeamsOnContext(rCtx, 'rgb(66,66,66)', 50);

  // Emissive: strictly kill glow on all black seams & outer rim border
  paintSeamsOnContext(eCtx, '#000000', 54);

  // Extra subtle hand-painted glossy flecks along the black enamel grooves
  for (let i = 0; i < 120; i++) {
    const th = hash2D(i, 15.2) * Math.PI * 2;
    const rad = innerRimR * (0.98 + hash2D(i, 21.8) * 0.16);
    const sx = cx + Math.cos(th) * rad;
    const sy = cy + Math.sin(th) * rad;
    aCtx.fillStyle = `rgba(38, 44, 40, ${0.14 + hash2D(i, 3.3) * 0.18})`;
    aCtx.beginPath();
    aCtx.arc(sx, sy, 0.9 + hash2D(i, 5.1) * 1.5, 0, Math.PI * 2);
    aCtx.fill();
  }

  // The painted dome is softer and less reflective than the cast body.
  // Pigment density and finish vary at the same locations.
  for (let i = 0; i < 2100; i++) {
    const x = hash2D(i, 7.8) * size;
    const y = hash2D(i, 14.4) * size;
    const d = 0.4 + hash2D(i, 28) * 1.4;
    aCtx.fillStyle = i % 4 === 0 ? 'rgba(243,241,156,.17)' : 'rgba(0,34,19,.11)';
    aCtx.fillRect(x, y, d, d);
    rCtx.fillStyle = 'rgba(152,152,152,.56)';
    rCtx.fillRect(x, y, d, d);
    bCtx.fillStyle = 'rgba(192,192,192,.27)';
    bCtx.fillRect(x, y, d, d);
  }
  const configure = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: configure(albedoCanvas, true),
    bump: configure(bumpCanvas, false),
    roughness: configure(roughCanvas, false),
    emissive: configure(emissiveCanvas, true),
  };
}

/**
 * Sculpts the oversized low-slung round bulbous head with a softly flattened chin
 * resting flush on z=0.0 and a cute recessed oval mouth dimple low on the front snout.
 */
function createHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.152, 64, 48);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  // Transform into turtle local coords (center z=0.146, +X forward, +Z up)
  const cx = 0.162;
  const cz = 0.137;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i) * 0.96; // slightly oblate front-to-back
    let y = pos.getY(i) * 1.03; // generously wide chubby cheeks
    let z = pos.getZ(i) * 0.92;

    // Slight gentle snout puff forward-low
    x *=
      1 +
      0.038 * THREE.MathUtils.smoothstep(x, 0, 0.075) * (1 - THREE.MathUtils.smoothstep(z, -0.022, 0.046));
    // Minute casting asymmetries soften the edges of the specular streak.
    x += 0.0014 * Math.sin(43 * y + 14 * z) * Math.cos(28 * z);
    y += 0.0008 * Math.sin(44 * x - 16 * z);

    // Slight soft flattening along the lower chin so it rests flush on z=0.0
    const worldZ = z + cz;
    let clampedZ = worldZ;
    if (worldZ < 0.032) {
      const t = THREE.MathUtils.clamp((0.032 - worldZ) / 0.036, 0, 1);
      clampedZ = THREE.MathUtils.lerp(worldZ, 0.002, t * 0.88);
    }
    clampedZ = Math.max(0.001, clampedZ);

    // Subtle cute recessed oval mouth dimple low on the front snout
    const wx = x + cx;
    const wy = y;
    const wz = clampedZ;
    if (wx > 0.235) {
      const dy = wy / 0.024;
      const dz = (wz - 0.044) / 0.015;
      const d2 = dy * dy + dz * dz;
      if (d2 < 1.0) {
        const indent = Math.pow(1.0 - d2, 1.8) * 0.019;
        x -= indent;
      }
    }

    pos.setXYZ(i, x + cx, y, clampedZ);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts the high-domed round-oval carapace dome with polar theta/phi UV layout
 * so all 6 painted plates and the thick black equator band wrap with zero distortion.
 */
function createShellDomeGeometry(): THREE.BufferGeometry {
  const rx = 0.175;
  const ry = 0.163;
  const rz = 0.122;
  const phiMax = Math.PI * 0.56;
  const geo = new THREE.SphereGeometry(1, 56, 32, 0, Math.PI * 2, 0, phiMax);
  // Rotate so pole (apex) faces +Z instead of +Y
  geo.rotateX(Math.PI * 0.5);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  const cx = -0.098;
  const baseZ = 0.093;

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = THREE.MathUtils.clamp(pos.getZ(i), -1, 1);

    // Exact spherical polar UV mapping for distortion-free 6-plate layout
    const phi = Math.acos(nz);
    const rUv = (phi / phiMax) * 0.457;
    const angle = Math.atan2(ny, nx);
    uv.setXY(i, 0.5 + Math.cos(angle) * rUv, 0.5 + Math.sin(angle) * rUv);

    // Slight gentle organic saddle curve
    const domeZ = nz * rz + 0.012 * (1.0 - nx * nx);
    const rimFlare = 1.0 + Math.pow(phi / phiMax, 3.0) * 0.04;
    pos.setXYZ(i, cx + nx * rx * rimFlare, ny * ry * rimFlare, Math.max(0.036, baseZ + domeZ));
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts a chubby rounded stubby paw or plump rear bulb tail flattened cleanly
 * flush onto z = 0.0 along its underside.
 */
function createRoundedPawGeometry(lenX: number, radY: number, heightZ: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 32, 24);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);

    // Slightly plumper toward the rounded outer tip
    const tipBoost = nx > 0 ? 1.0 + Math.sin(nx * Math.PI * 0.5) * 0.06 : 1.0;
    const x = nx * lenX;
    const y = ny * radY * tipBoost;
    let z = (nz * 0.5 + 0.5) * heightZ;
    // Flatten underside nicely flush to paper plane z=0.0
    if (nz < -0.15) {
      const f = THREE.MathUtils.clamp((-0.15 - nz) / 0.85, 0, 1);
      z = THREE.MathUtils.lerp(z, 0.001, f * 0.92);
    }
    pos.setXYZ(i, x, y, Math.max(0.001, z));
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted Teeny Turtle charm seated on the curved journal surface.
 */
export class GlassTurtle {
  public readonly group: THREE.Group;
  private readonly innerGroup: THREE.Group;
  private readonly contact: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly eyeLight: THREE.MeshBasicMaterial;
  private readonly bodyMat: THREE.ShaderMaterial;
  private readonly shellMat: THREE.MeshPhysicalMaterial;
  private readonly rimBandMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  private readonly eyeMat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;
  private readonly mouthMat: THREE.MeshStandardMaterial;
  private readonly shellTextures: ShellTextureSet;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private readonly scratchPos = new THREE.Vector3();
  private readonly scratchNormal = new THREE.Vector3();
  private readonly scratchUp = new THREE.Vector3(0, 0, 1);
  private readonly scratchQuat = new THREE.Quaternion();

  private uvU = 0.56;
  private uvV = 0.25;
  private lastOffsetU = Number.NaN;
  private lastOffsetV = Number.NaN;
  private baseScale = 1.11;
  private heightScale = 1;
  private readonly baseRotZ = -2.28;

  constructor(qualityTier: QualityTier) {
    this.group = new THREE.Group();
    this.group.name = 'teeny-turtle-anchor';
    this.innerGroup = new THREE.Group();
    this.innerGroup.name = 'teeny-turtle-body';
    this.group.add(this.innerGroup);

    // A soft local footprint supplements the long directional page shadow.
    // It follows the actual toes and chin, and dissipates as the sheet lifts.
    const stamp = document.createElement('canvas');
    stamp.width = 384;
    stamp.height = 320;
    const ctx = stamp.getContext('2d')!;
    ctx.translate(192, 160);
    ctx.scale(480, -480);
    const patch = (x: number, y: number, w: number, h: number, angle: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(w, h);
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      gradient.addColorStop(0, 'rgba(10,7,4,.93)');
      gradient.addColorStop(0.61, 'rgba(10,7,4,.89)');
      gradient.addColorStop(0.79, 'rgba(10,7,4,.57)');
      gradient.addColorStop(1, 'rgba(10,7,4,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    };
    patch(0.178, 0, 0.211, 0.203, 0);
    patch(-0.092, 0, 0.235, 0.202, 0);
    for (const k of [-1, 1]) {
      patch(0.033, k * 0.181, 0.094, 0.068, k * 1.18);
      patch(-0.201, k * 0.147, 0.085, 0.069, k * 2.38);
    }
    patch(-0.255, 0, 0.085, 0.071, 0);
    const footMap = new THREE.CanvasTexture(stamp);
    this.contact = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.667),
      new THREE.MeshBasicMaterial({ map: footMap, transparent: true, depthWrite: false, color: 0x271506 }),
    );
    this.contact.name = 'turtle-contact';
    this.contact.renderOrder = 0;
    this.group.add(this.contact);
    this.disposables.push(footMap, this.contact.geometry, this.contact.material);

    this.bodyMat = new THREE.ShaderMaterial({
      vertexShader: JADE_VERTEX,
      fragmentShader: JADE_FRAGMENT,
      transparent: true,
      uniforms: { uGlow: { value: 0 }, uOpacity: { value: 0 } },
    });
    this.shellTextures = createShellTextures();
    this.disposables.push(
      this.shellTextures.albedo,
      this.shellTextures.bump,
      this.shellTextures.roughness,
      this.shellTextures.emissive,
    );

    this.shellMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      map: this.shellTextures.albedo,
      bumpMap: this.shellTextures.bump,
      bumpScale: 0.0031,
      roughnessMap: this.shellTextures.roughness,
      roughness: 1.0, // modulated by roughnessMap (0.07 plates / 0.18 black seams)
      metalness: 0.02,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: this.shellTextures.emissive,
      emissiveIntensity: 0.56,
      clearcoat: qualityTier === 'low' ? 0 : 0.68,
      clearcoatRoughness: 0.113,
      envMapIntensity: 0.76,
      transparent: true,
      opacity: 1.0,
    });

    this.rimBandMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#111512'),
      roughness: 0.16,
      metalness: 0.04,
      clearcoat: qualityTier === 'low' ? 0 : 0.68,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.15,
      transparent: true,
      opacity: 1.0,
    });

    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#050706'),
      roughness: 0.11,
      metalness: 0.08,
      clearcoat: qualityTier === 'low' ? 0 : 0.68,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.2,
      transparent: true,
      opacity: 1.0,
    });

    this.eyeLight = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.45, 1.23, 0.91),
      transparent: true,
    });
    this.disposables.push(this.eyeLight);
    this.mouthMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#123c0a'),
      emissive: new THREE.Color('#06360a'),
      emissiveIntensity: 0.25,
      roughness: 0.69,
      metalness: 0.0,
      transparent: true,
      opacity: 0.92,
    });

    this.disposables.push(this.bodyMat, this.shellMat, this.rimBandMat, this.eyeMat, this.mouthMat);

    // 1. Oversized low-slung round bulbous head (snout reaches ~+0.305)
    const headGeo = createHeadGeometry();
    const head = new THREE.Mesh(headGeo, this.bodyMat);
    head.name = 'turtle-head';
    head.renderOrder = 2;
    this.innerGroup.add(head);
    this.disposables.push(headGeo);

    // Raise the eyes along the hand-cast cheeks so they remain readable
    // from the journal's high camera, with a shallow curved snout dimple.
    const lipPath = new THREE.CatmullRomCurve3(
      Array.from({ length: 13 }, (_, i) => {
        const u = i / 6 - 1;
        const y = 0.035 * u;
        const z = 0.208 + 0.012 * u * u;
        const x = 0.162 + 0.146 * Math.sqrt(1 - (y / 0.157) ** 2 - ((z - 0.137) / 0.14) ** 2);
        return new THREE.Vector3(x, y, z);
      }),
    );
    const lipGeo = new THREE.TubeGeometry(lipPath, 24, 0.0058, 10, false);
    const mouth = new THREE.Mesh(lipGeo, this.mouthMat);
    mouth.renderOrder = 4;
    this.innerGroup.add(mouth);
    this.disposables.push(lipGeo);

    const eyeGeo = new THREE.SphereGeometry(0.023, 26, 18);
    const eyePin = new THREE.SphereGeometry(0.0042, 12, 10);
    const lipCorner = new THREE.SphereGeometry(0.0056, 10, 8);
    this.disposables.push(eyeGeo, eyePin, lipCorner);
    for (const sign of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
      eye.position.set(0.234, sign * 0.088, 0.232);
      eye.renderOrder = 4;
      this.innerGroup.add(eye);
      const pin = new THREE.Mesh(eyePin, this.eyeLight);
      pin.position.copy(eye.position);
      pin.position.x -= 0.007;
      pin.position.y += sign * 0.004;
      pin.position.z += 0.019;
      pin.renderOrder = 5;
      this.innerGroup.add(pin);
      const end = new THREE.Mesh(lipCorner, this.mouthMat);
      end.position.copy(lipPath.getPoint(sign === 1 ? 1 : 0));
      end.renderOrder = 4;
      this.innerGroup.add(end);
    }

    // 4. Thick short rounded neck smoothly bridging head into front collar of shell
    const neckGeo = new THREE.SphereGeometry(0.114, 28, 20);
    neckGeo.scale(1.06, 0.94, 0.66);
    const neckPos = neckGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < neckPos.count; i++) {
      const z = neckPos.getZ(i) + 0.068;
      neckPos.setZ(i, Math.max(0.002, z));
    }
    neckGeo.computeVertexNormals();
    const neck = new THREE.Mesh(neckGeo, this.bodyMat);
    neck.position.set(0.046, 0.0, 0.0);
    neck.renderOrder = 1;
    this.innerGroup.add(neck);
    this.disposables.push(neckGeo);

    // 5. Molded rounded lower green torso & flat underside belly resting on z=0.0
    const bellyGeo = new THREE.SphereGeometry(1, 32, 18);
    const bellyPos = bellyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bellyPos.count; i++) {
      const nx = bellyPos.getX(i);
      const ny = bellyPos.getY(i);
      const nz = bellyPos.getZ(i);
      const x = -0.092 + nx * 0.168;
      const y = ny * 0.152;
      let z = (nz * 0.5 + 0.5) * 0.118;
      if (nz < 0.0) {
        z = THREE.MathUtils.lerp(z, 0.001, Math.min(1, -nz * 1.4));
      }
      bellyPos.setXYZ(i, x, y, Math.max(0.001, z));
    }
    bellyGeo.computeVertexNormals();
    const belly = new THREE.Mesh(bellyGeo, this.bodyMat);
    belly.name = 'turtle-belly';
    belly.renderOrder = 1;
    this.innerGroup.add(belly);
    this.disposables.push(bellyGeo);

    // 6. High-domed round-oval painted carapace shell with exact 6 green plates
    const shellGeo = createShellDomeGeometry();
    const shell = new THREE.Mesh(shellGeo, this.shellMat);
    shell.name = 'turtle-shell-dome';
    shell.renderOrder = 3;
    this.innerGroup.add(shell);
    this.disposables.push(shellGeo);

    // 7. Physical glossy charcoal-black equator rim lip framing the shell edge
    const rimGeo = new THREE.TorusGeometry(1.0, 0.088, 12, 52);
    const rimPos = rimGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rimPos.count; i++) {
      const tx = rimPos.getX(i);
      const ty = rimPos.getY(i);
      const tz = rimPos.getZ(i);
      const angle = Math.atan2(ty, tx);
      // Gentle natural arch
      const archLift = 0.011 * Math.cos(angle * 2.0);
      rimPos.setXYZ(i, -0.098 + tx * 0.175, ty * 0.163, Math.max(0.042, 0.083 + tz * 0.14 + archLift));
    }
    rimGeo.computeVertexNormals();
    const rimBand = new THREE.Mesh(rimGeo, this.rimBandMat);
    rimBand.name = 'turtle-shell-rim';
    rimBand.renderOrder = 3;
    this.innerGroup.add(rimBand);
    this.disposables.push(rimGeo);

    // 8. Four short chubby rounded stubby paws flush with z = 0.0
    const frontPawGeo = createRoundedPawGeometry(0.072, 0.046, 0.068);
    const rearPawGeo = createRoundedPawGeometry(0.058, 0.044, 0.062);
    this.disposables.push(frontPawGeo, rearPawGeo);

    const flLeft = new THREE.Mesh(frontPawGeo, this.bodyMat);
    flLeft.position.set(0.022, 0.172, 0.0);
    flLeft.rotation.z = 1.18; // slightly forward-outward
    flLeft.renderOrder = 2;

    const flRight = new THREE.Mesh(frontPawGeo, this.bodyMat);
    flRight.position.set(0.022, -0.172, 0.0);
    flRight.rotation.z = -1.18;
    flRight.renderOrder = 2;

    const rrLeft = new THREE.Mesh(rearPawGeo, this.bodyMat);
    rrLeft.position.set(-0.201, 0.148, 0.0);
    rrLeft.rotation.z = 2.38; // chubby angled back-outward
    rrLeft.renderOrder = 2;

    const rrRight = new THREE.Mesh(rearPawGeo, this.bodyMat);
    rrRight.position.set(-0.201, -0.148, 0.0);
    rrRight.rotation.z = -2.38;
    rrRight.renderOrder = 2;

    this.innerGroup.add(flLeft, flRight, rrLeft, rrRight);

    // 9. Plump rounded rear bulb tail centered at the back (reaches ~-0.312, total length ~0.62!)
    const tailGeo = createRoundedPawGeometry(0.062, 0.052, 0.078);
    const tail = new THREE.Mesh(tailGeo, this.bodyMat);
    tail.name = 'turtle-tail';
    tail.position.set(-0.252, 0.0, 0.0);
    tail.rotation.z = Math.PI;
    tail.renderOrder = 2;
    this.innerGroup.add(tail);
    this.disposables.push(tailGeo);

    this.innerGroup.rotation.z = this.baseRotZ;
    this.seatOnPage(0, 0);
    this.group.visible = false;
  }

  public setPageScale(heightScale: number): void {
    if (this.heightScale === heightScale) return;
    this.heightScale = heightScale;
    this.baseScale = 1.11 * Math.min(1, heightScale + 0.15);
    this.lastOffsetV = Number.NaN;
  }

  public setUv(u: number, v: number): void {
    this.uvU = u;
    this.uvV = v;
    this.lastOffsetU = Number.NaN;
    this.lastOffsetV = Number.NaN;
    this.seatOnPage(0, 0);
  }

  public getUv(): { u: number; v: number } {
    return { u: this.uvU, v: this.uvV };
  }

  private seatOnPage(du: number, dv: number): void {
    const targetU = this.uvU + du;
    const targetV = this.uvV + dv;
    if (Math.abs(targetU - this.lastOffsetU) < 1e-5 && Math.abs(targetV - this.lastOffsetV) < 1e-5) {
      return;
    }
    this.lastOffsetU = targetU;
    this.lastOffsetV = targetV;

    getPageSurfacePointAndNormal(targetU, targetV, this.scratchPos, this.scratchNormal);
    this.group.position.copy(this.scratchPos);
    this.group.position.y *= this.heightScale;
    this.scratchNormal.y /= this.heightScale;
    this.scratchNormal.normalize();
    this.scratchQuat.setFromUnitVectors(this.scratchUp, this.scratchNormal);
    this.group.quaternion.copy(this.scratchQuat);
  }

  public update(
    visibility: number,
    liftHeight: number,
    glowBoost: number,
    twinFlameWarmth: number,
    posOffset?: { du: number; dv: number; rotZ: number },
    timeSec?: number,
    turnProgress = 0,
  ): void {
    const vis = THREE.MathUtils.clamp(visibility, 0, 1);
    if (vis <= 0.002) {
      this.group.visible = false;
      return;
    }

    this.group.visible = true;

    const du = posOffset?.du ?? 0;
    const dv = posOffset?.dv ?? 0;
    const rotOffset = posOffset?.rotZ ?? 0;
    this.seatOnPage(du, dv);

    // Smooth non-bouncy settle on appearance
    const easedVis = vis * vis * (3 - 2 * vis);
    const scale = this.baseScale * (0.88 + 0.12 * easedVis);
    this.innerGroup.scale.set(scale, scale, scale);

    // Rise along the page normal as the paper peels away.
    const lift = THREE.MathUtils.clamp(liftHeight, 0, 1);
    const arcTilt = Math.sin(lift * Math.PI) * 0.08;
    const gentleBreath = timeSec !== undefined && lift < 0.01 ? Math.sin(timeSec * 1.15) * 0.0025 : 0;

    this.innerGroup.position.z = (1.0 - easedVis) * 0.06 + keepsakeLift(lift, turnProgress) + gentleBreath;
    this.innerGroup.rotation.set(arcTilt * 0.65, -arcTilt, this.baseRotZ + rotOffset);

    const glow = glowBoost + twinFlameWarmth * 0.45;
    this.bodyMat.uniforms.uOpacity.value = easedVis;
    this.bodyMat.uniforms.uGlow.value = glow;
    this.shellMat.emissiveIntensity = 0.13 + glow * 0.19;
    this.shellMat.opacity = this.rimBandMat.opacity = this.eyeMat.opacity = easedVis;
    this.eyeLight.opacity = 0.86 * easedVis;
    this.mouthMat.opacity = 0.94 * easedVis;
    this.contact.position.set(0.009, 0, 0.009);
    this.contact.rotation.z = this.baseRotZ + rotOffset;
    this.contact.scale.setScalar(scale);
    this.contact.material.opacity =
      0.8 * easedVis * (1 - THREE.MathUtils.smoothstep(this.innerGroup.position.z, 0, 0.36));
    this.contact.visible = this.contact.material.opacity > 0.002;
  }

  public dispose(): void {
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
