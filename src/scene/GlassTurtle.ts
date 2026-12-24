import * as THREE from 'three';
import { castCharm, LIGHT_SIZE, type CharmSurface } from './charmCasting';
import { keepsakeLift } from './keepsakeLift';
import type { QualityTier } from '../types';
import { getPageSurfacePointAndNormal } from './JournalGeometry';

// Analytic transport through the glass. The far interface and the pressed
// underside redirect the view to the floor. One short ray per shaded pixel
// avoids a second full-resolution scene render on phones.
const JADE_VERTEX = /* glsl */ `
varying vec3 vN, vWorld, vLocal;
varying vec2 vUV;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.);
  vN = normalize(mat3(modelMatrix)*normal);
  vWorld = world.xyz;
  vLocal = position;
  vUV = uv;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const JADE_FRAGMENT = /* glsl */ `
uniform float uGlow, uOpacity, uDesk;
uniform sampler2D uWood, uCaustic;
uniform mat4 modelMatrix;
#ifdef ENAMEL
uniform sampler2D uPaint;
#endif
varying vec3 vN, vWorld, vLocal;
varying vec2 vUV;

float fleck(vec3 p) {
  p = fract(p * .1031);
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}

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

// A divided casement and the narrow cool reflection of a sky-facing door.
// Panes stay fixed in the room as the listener changes viewing angle.
vec3 windowLight(vec3 ray, float blur) {
  vec3 light = normalize(vec3(.81,.55,.94));
  vec3 along = normalize(cross(vec3(0.,0.,1.),light));
  vec3 across = cross(light,along);
  vec2 p = vec2(dot(ray,along),dot(ray,across));
  float facing = dot(ray,light);
  float n = max(blur, .009);
  vec2 edge = 1.-smoothstep(vec2(.31,.20)-n,vec2(.31,.20)+n,abs(p));
  float pane = edge.x * edge.y * smoothstep(.50,.70,facing);
  float bars = smoothstep(.003,.015+n,abs(p.x-.064))*smoothstep(.005,.02+n,abs(p.y+.077));
  float hot = clamp(dot(ray,normalize(vec3(.77,.47,1.))),0.,1.);
  float dawn = smoothstep(-.13,.44,ray.z);
  vec3 sky = mix(vec3(.21,.12,.06),vec3(.11,.19,.23),dawn);
  sky += vec3(.23,.45,.61) * smoothstep(-.92,-.44,ray.y) * smoothstep(.15,.43,-ray.x);
  sky += vec3(.77,1.52,1.94) * (1. - smoothstep(.009,.056+n,abs(ray.z-.17))) * smoothstep(.38,.78,-ray.x);
  vec3 lightBox = vec3(1.,.86,.63) * (.86*pow(max(0.,facing),11.) + 38.*pow(hot,457.));
  lightBox += pane * (.09+.96*bars) * mix(vec3(4.,6.,8.),vec3(11.,9.2,6.),smoothstep(-.16,.04,p.y));
  return sky + lightBox;
}

void main() {
  float footprint = length(fwidth(vLocal));
  float detail = 1. - smoothstep(.001,.008,footprint);
  float glaze = marbling(vLocal * 51.6) - .5;
  float speck = marbling(vLocal * 232.1) - .5;
  float mist = marbling(vLocal * 15.3 + .71) - .5;
  vec3 N = normalize(vN + vec3(glaze,mist,speck) * vec3(.033,.033,.025));
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 L = normalize(vec3(.78,.54,.81));
  vec3 R = reflect(-V,N);
  float facing = clamp(dot(N,V),0.,1.);
  float fresnel = .04 + .96 * pow(1. - facing,5.);
  float direct = clamp(dot(N,L),0.,1.);
  float blur = min(.073,.013+footprint*6.);
  vec3 reflected = windowLight(R,blur) * fresnel;
  vec3 result;
  #ifdef ENAMEL
    // Thin black brushwork over green paint. The outer glaze crosses the
    // painted edges so its environment reflection moves independently.
    vec2 st = vUV + vec2(glaze,speck) * (.0072 * detail + .003);
    vec3 paint = texture2D(uPaint,st).rgb;
    float pigment = smoothstep(.012,.132,paint.g);
    float tooth = (speck+.5) * detail;
    paint *= .91 + .26 * glaze + .29 * tooth;
    float occlusion = .41 + .59 * smoothstep(.083,.192,vLocal.z);
    vec3 bounced = vec3(.23,.31,.35) + vec3(.65,.591,.48) * direct;
    result = paint * bounced * occlusion;
    result += vec3(.009,.032,.008) * pigment * (.71 + .38*uGlow) * occlusion;
    result += reflected * (.69 + .31 * pigment) * (.74 + .52 * tooth) * occlusion;
  #else
    vec3 T = refract(-V,N,1./1.495);
    mat3 basis = mat3(modelMatrix);
    float objectScale = length(basis[0]);
    vec3 direction = normalize(T * basis);
    // Solve the two-interface path through the bulb. Off-axis toes get
    // their own shorter paths into the same plane of flattened glass.
    vec3 center = vec3(.178,0.,.133);
    vec3 axes = vec3(.156,.155,.147);
    if (vLocal.x < .06 || abs(vLocal.y) > .157) {
      center = vec3(-.092,0.,.074);
      axes = vec3(.176,.169,.094);
      if (abs(vLocal.y) > .151 || vLocal.x < -.257) {
        center.xy = vLocal.xy - (normalize(vN * basis)).xy*.050;
        center.z = .025;
        axes = vec3(.05,.052,.048);
      }
    }
    vec3 origin = (vLocal-center)/axes;
    vec3 d = direction/axes;
    float b = dot(origin,d), a = dot(d,d), c = dot(origin,origin)-1.;
    float path = max(.012,(sqrt(max(.0,b*b-a*c))-b)/a);
    vec3 farPoint = vLocal + direction * path;
    vec3 normal = normalize(basis * ((farPoint-center)/(axes*axes)));
    float floorHit = 1. - smoothstep(-.007,.006,farPoint.z);
    if (direction.z < -.001 && farPoint.z < .0) {
      path = max(.002, -vLocal.z/direction.z);
      farPoint = vLocal + direction * path;
      normal = -normalize(basis[2]);
    }
    float incidence = clamp(dot(T,normal),0.,1.);
    float trapped = 1.-smoothstep(.725,.761,incidence);
    vec3 outgoing = refract(T,-normal,1.495);
    vec3 bounce = reflect(T,-normal);
    vec3 floorCol = vec3(.75,.66,.39);
    if (uDesk > .001) {
      vec3 hit = vWorld + T * path * objectScale;
      vec2 projected = hit.xy + outgoing.xy * max(hit.z,.0) / max(.12,-outgoing.z);
      vec2 st = mat2(.995,.099,-.099,.995) * projected / 8.8 + vec2(.68,.46);
      vec3 wood = texture2D(uWood,st,1.).rgb;
      float spot = texture2D(uCaustic,farPoint.xy + vec2(.382,.5)).r;
      floorCol = mix(floorCol, .055 + vec3(1.31,1.22,.82) * wood + spot * vec3(.074,.226,.054), uDesk);
    }
    vec3 room = windowLight(outgoing,.100);
    vec3 through = mix(floorCol,room,smoothstep(-.26,.04,outgoing.z));
    through = mix(through, .16 + .34*windowLight(bounce,.087),trapped);
    // Small inclusions and cooler shadows are fixed inside the casting.
    float fog = marbling((vLocal+direction*.034)*35. + glaze*.47)-.5;
    float seam = smoothstep(-.045,.148,vLocal.x + abs(vLocal.y)*.26);
    float pocket = smoothstep(.013,.163,vLocal.z);
    float gather = smoothstep(.018,.129,farPoint.x);
    float transmitted = .18 + .69 * gather + .11*floorHit;
    vec3 filterColor = exp(-vec3(11.7,3.95,13.8)*path*(1. + fog*.25 + mist*.09));
    float backlit = max(dot(-N,L),.0);
    vec3 body = vec3(.038,.301,.021) * (.26 + direct * .48 + backlit*.13 + .11*uGlow);
    body *= .88 + .23 * fog + .15 * mist + .13 * speck;
    body += filterColor * through * transmitted * (.395 + .118*direct);
    // A thin caustic crescent opposite the key, focused by the curved
    // surface. Its edge contracts at the first critical angle.
    float opposite = max(0.,dot(N,normalize(vec3(-.67,-.59,.22))));
    float edge = exp(-68. * abs(incidence - .744));
    float pool = pow(opposite,2.) * smoothstep(.15,.65,facing);
    body += vec3(.26,.46,.021)*pool*(.56 + edge + .32*fog);
    body *= (.62+.38*seam) * (.71+.29*pocket) * (.35+.65*smoothstep(.04,.49,facing));
    float air = smoothstep(.384,.483,speck+.06*glaze)*detail;
    result = body * (1. - fresnel) + reflected * (.72 + .30*seam);
    // Occlude the underside and narrow fillet in contact with the receiver.
    result *= .22 + .78 * smoothstep(.001,.023,vLocal.z);
    result += vec3(.127,.187,.075) * air * (.27 + direct);
  #endif
  gl_FragColor = vec4(result, uOpacity);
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

/**
 * Generates the 512x512 polar-mapped carapace textures.
 *   1. Central rounded pentagon plate at dome apex
 *   2. Wide front collar plate facing the head (+X / right of canvas)
 *   3. Two lateral side plates
 *   4. Two rear wedge plates split along the center spine seam (-X / left of canvas)
 * Separated by thick hand-painted charcoal-black grooves and framed by a thick
 * glossy black equator band.
 */
function createShellPaint(): THREE.CanvasTexture {
  const size = 512;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const rimR = size * 0.457; // maps to polar UV edge r=0.457

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  // Helper converting normalized dome polar coords (nx=+front, ny=+left) -> canvas px
  const pt = (nx: number, ny: number): [number, number] => [cx + nx * rimR, cy - ny * rimR];

  // Base fill: deep glossy charcoal-black lacquer covering rim and seams cleanly
  aCtx.fillStyle = '#111512';
  aCtx.fillRect(0, 0, size, size);

  // Fill green plate interior circle inside thick equator band
  const innerRimR = rimR * 0.805;

  // Base rich vivid emerald-lime gradient mimicking translucent green resin dome
  const greenGrad = aCtx.createRadialGradient(cx + 28, cy - 16, 20, cx, cy, innerRimR * 1.06);
  greenGrad.addColorStop(0.0, '#56ad69');
  greenGrad.addColorStop(0.42, '#39a957');
  greenGrad.addColorStop(0.78, '#37904a');
  greenGrad.addColorStop(1.0, '#266038');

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

  // Soft painted base held inside the brushwork at the rim.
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
  }
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/**
 * Sculpts the high-domed round-oval carapace dome with polar theta/phi UV layout
 * so all 6 painted plates and the thick black equator band wrap with zero distortion.
 */
function createShellDomeGeometry(): THREE.BufferGeometry {
  const rx = 0.175;
  const ry = 0.163;
  const rz = 0.122;
  const phiMax = Math.PI * .49;
  const geo = new THREE.SphereGeometry(1, 56, 32, 0, Math.PI * 2, 0, phiMax);
  // Rotate so pole (apex) faces +Z instead of +Y
  geo.rotateX(Math.PI * 0.5);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  const cx = -0.098;
  const baseZ = .086;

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
    const rimFlare = 1.0 + Math.pow(phi / phiMax, 3.0) * 0.025;
    pos.setXYZ(i, cx + nx * rx * rimFlare, ny * ry * rimFlare, Math.max(0.036, baseZ + domeZ));
  }

  geo.computeVertexNormals();
  return geo;
}

export class GlassTurtle {
  public readonly group: THREE.Group;
  private readonly innerGroup: THREE.Group;
  private readonly contact: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly bodyMat: THREE.ShaderMaterial;
  private readonly shellMat: THREE.ShaderMaterial;
  private readonly eyeMat: THREE.MeshPhysicalMaterial;
  private readonly body = new THREE.BufferGeometry();
  private worker?: Worker;
  private readonly coarse: boolean;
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
    this.coarse = qualityTier === 'low';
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

    const paint = createShellPaint();
    const shader = (shell: boolean) => new THREE.ShaderMaterial({
      vertexShader: JADE_VERTEX,
      fragmentShader: JADE_FRAGMENT,
      transparent: true,
      defines: shell ? { ENAMEL: 1 } : {},
      uniforms: {
        uGlow: { value: 0 },
        uOpacity: { value: 0 },
        uDesk: { value: 0 },
        uWood: { value: null },
        uCaustic: { value: null },
        uPaint: { value: paint },
      },
    });
    this.bodyMat = shader(false);
    this.shellMat = shader(true);
    this.disposables.push(paint, this.bodyMat, this.shellMat, this.body);

    const body = new THREE.Mesh(this.body, this.bodyMat);
    body.name = 'turtle-casting';
    body.renderOrder = 2;
    this.innerGroup.add(body);
    if (typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./charm.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }: MessageEvent<CharmSurface>) => this.loadCasting(data);
        this.worker.onerror = () => this.stopWorker();
        this.worker.postMessage(this.coarse);
      } catch {
        // Restricted embedded browsers can build on first use instead.
        this.stopWorker();
      }
    }

    // The original has two tiny black dots on the sides of the head. Eye
    // highlights are real reflections, so they move with the camera.
    this.eyeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#070604'),
      roughness: .125,
      metalness: .03,
      clearcoat: this.coarse ? 0 : .61,
      clearcoatRoughness: .064,
      envMapIntensity: .82,
      transparent: true,
    });
    const eyeGeo = new THREE.SphereGeometry(.0172, 28, 18);
    this.disposables.push(this.eyeMat, eyeGeo);
    for (const sign of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
      eye.position.set(.271, sign * .100, .201);
      eye.quaternion.setFromUnitVectors(this.scratchUp, new THREE.Vector3(.093, sign*.100, .068).normalize());
      eye.scale.z = .66;
      eye.renderOrder = 4;
      this.innerGroup.add(eye);
    }

    // High-domed round-oval painted carapace shell with exact 6 green plates
    const shellGeo = createShellDomeGeometry();
    const shell = new THREE.Mesh(shellGeo, this.shellMat);
    shell.name = 'turtle-shell-dome';
    shell.renderOrder = 3;
    this.innerGroup.add(shell);
    this.disposables.push(shellGeo);

    this.innerGroup.rotation.z = this.baseRotZ;
    this.seatOnPage(0, 0);
    this.group.visible = false;
  }

  private stopWorker(): void {
    if (!this.worker) return;
    this.worker.onmessage = this.worker.onerror = null;
    this.worker.terminate();
    this.worker = undefined;
  }

  private loadCasting(surface: CharmSurface): void {
    this.stopWorker();
    const flux = new THREE.DataTexture(surface.light, LIGHT_SIZE, LIGHT_SIZE, THREE.RedFormat);
    flux.minFilter = flux.magFilter = THREE.LinearFilter;
    flux.needsUpdate = true;
    this.bodyMat.uniforms.uCaustic.value = flux;
    this.disposables.push(flux);
    this.body.setAttribute('position', new THREE.BufferAttribute(surface.positions, 3));
    this.body.setAttribute('normal', new THREE.BufferAttribute(surface.normals, 3));
    this.body.setIndex(new THREE.BufferAttribute(surface.indices, 1));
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
    _timeSec?: number,
    turnProgress = 0,
  ): void {
    const vis = THREE.MathUtils.clamp(visibility, 0, 1);
    if (vis <= 0.002) {
      this.group.visible = false;
      return;
    }

    if (!this.body.hasAttribute('position')) this.loadCasting(castCharm(this.coarse));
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

    this.innerGroup.position.z = (1.0 - easedVis) * 0.06 + keepsakeLift(lift, turnProgress);
    this.innerGroup.rotation.set(arcTilt * 0.65, -arcTilt, this.baseRotZ + rotOffset);

    const glow = glowBoost + twinFlameWarmth * 0.45;
    this.bodyMat.uniforms.uOpacity.value = easedVis;
    this.bodyMat.uniforms.uGlow.value = glow;
    this.shellMat.uniforms.uOpacity.value = this.eyeMat.opacity = easedVis;
    this.contact.position.set(0.009, 0, 0.009);
    this.contact.rotation.z = this.baseRotZ + rotOffset;
    this.contact.scale.setScalar(scale);
    this.contact.material.opacity =
      0.8 * easedVis * (1 - THREE.MathUtils.smoothstep(this.innerGroup.position.z, 0, 0.36));
    this.contact.visible = this.contact.material.opacity > 0.002;
  }

  public dispose(): void {
    this.stopWorker();
    for (const item of this.disposables) {
      item.dispose();
    }
  }
}
