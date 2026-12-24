import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../canvas/PaperGrain';

type Height = (u: number, v: number) => number;
const V = THREE.Vector3;
const TAU = Math.PI * 2;

/** Two plies of waxed thread. Transport the normal along the cord to
 * keep the twist continuous through the eye of a stitch. All the plies
 * and flyaway fibres share one material and one draw call. */
export function bookThread(pageHeight: Height) {
  const random = mulberry32(180715);
  const jitter = (scale: number) => (random() - .5) * scale;
  const thread: THREE.BufferGeometry[] = [];
  const eyes: THREE.BufferGeometry[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 2048;
  const c = canvas.getContext('2d')!;
  c.setTransform(512, 0, 0, -512, 2.25 * 512, 2 * 512);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = '#100600';

  function shadow(points: THREE.Vector3[], radius: number) {
    // Low light from the right. The small projection sits on the actual
    // paper arch so the shade disappears under a passing leaf.
    for (const [width, opacity, offset] of [[6,.11,.022],[3.7,.16,.016],[2.2,.25,.010]]) {
      c.beginPath();
      c.lineWidth = width * radius;
      c.globalAlpha = opacity;
      for (const p of points) c.lineTo(p.x - offset, p.y - offset * .81);
      c.stroke();
    }
  }

  function strand(curve: THREE.Curve<THREE.Vector3>, steps: number, radius: number, light: number) {
    const geo = new THREE.TubeGeometry(curve, steps, radius, 5);
    const coords = geo.getAttribute('uv');
    const rgb = new Float32Array(coords.count * 3);
    for (let i = 0; i < coords.count; i++) {
      const t = coords.getX(i);
      const pressure = .55 + .45 * THREE.MathUtils.smoothstep(Math.min(t, 1 - t), 0, .18);
      const tone = light * pressure * (1 + jitter(.32));
      rgb.set([tone, tone, tone * .98], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    thread.push(geo);
  }

  function stitch(coords: number[][], radius: number, tension: number) {
    const curve = new THREE.CatmullRomCurve3(coords.map(p => new V(...p)));
    curve.arcLengthDivisions = 48;
    const turns = curve.getLength() / (.070 + jitter(.009));
    const steps = Math.max(14, Math.ceil(turns * 7));
    const frame = curve.computeFrenetFrames(steps, false);
    const core = curve.getSpacedPoints(steps);
    const phase = random() * TAU;
    shadow(core, radius);
    for (const side of [-1, 1]) {
      const ply = core.map((p, i) => {
        const angle = phase + turns * TAU * i / steps;
        const lift = radius * side * (.50 + jitter(.065));
        return p.clone().addScaledVector(frame.normals[i], lift * Math.cos(angle))
          .addScaledVector(frame.binormals[i], lift * Math.sin(angle));
      });
      strand(new THREE.CatmullRomCurve3(ply), steps, .61 * radius, tension * (side < 0 ? .7 : 1.1));
    }
  }

  const stations = [-1.78, -1.13, -.41, .33, 1.04, 1.77];
  const knots = stations.map(y => new V(-1.969 + jitter(.02), y + jitter(.026), -.071 + jitter(.009)));
  knots.forEach(({x, y, z}, i) => {
    const prev = knots[i - 1];
    if (prev) {
      // Lay the long running stitch on the rounded hinge. The waxed
      // bundle rolls a little to one side between each pair of knots.
      const arc = .013 + jitter(.016);
      const cord = Array.from({length: 9}, (_, n) => {
        const t = n / 8;
        const xh = THREE.MathUtils.lerp(prev.x, x, t) + arc * Math.sin(Math.PI * t);
        const height = Math.sqrt(Math.max(0, .042 ** 2 - (xh + 1.975) ** 2));
        return [xh, THREE.MathUtils.lerp(prev.y, y, t), -.125 + height + jitter(.0015)];
      });
      stitch([prev.toArray(), ...cord.slice(1,-1), [x,y,z]], .0081, .61 + jitter(.15));
    }

    // Irregular pairs of awl holes. The return crosses above the first
    // leg, binding the loose cord to the book instead of hovering over it.
    for (const s of [-1, 1]) {
      const px = -1.858 + jitter(.026);
      const py = y + s * (.045 + jitter(.017));
      const h = pageHeight((px + 2) * .25, py * .25 + .5);
      eyes.push(new THREE.SphereGeometry(.021 + jitter(.004), 10, 6)
        .scale(1, .86, .39).translate(px, py, h));
      const dent = c.createRadialGradient(px,py,.008,px,py,.043);
      dent.addColorStop(0, '#180a05');
      dent.addColorStop(.52, '#29160999');
      dent.addColorStop(1, '#170b0100');
      c.fillStyle = dent;
      c.globalAlpha = .86;
      c.fillRect(px-.045,py-.045,.09,.09);
      stitch([[px, py, h - .016], [px - .008, py, h + .036 + jitter(.02)],
        [x + .062, y + s * .024, z - .018],
        [x, y - s * .006, z + .011 * s],
        [x - .04, y - s * .023, -.079],
        [x - .069, y - s * (.046 + jitter(.024)), -.116]], .0104 + jitter(.0023), .88 + jitter(.20));
    }

    const wrap = Array.from({length: 24}, (_, n) => {
      const angle = TAU * 2.28 * n / 23 + i;
      return new V(x + .0165 * Math.sin(angle), y + (n - 11) * .00164 + .004 * Math.sin(angle), z + .015 * Math.cos(angle));
    });
    strand(new THREE.CatmullRomCurve3(wrap), 28, .0088, .95);
    for (let j = 0; j < 3; j++) {
      const dir = random() > .5 ? 1 : -1;
      const lean = jitter(.054) + .026;
      const tip = y + dir * (.045 + random() * .069);
      const end = new V(x + lean, tip, -.085 + jitter(.019));
      strand(new THREE.CatmullRomCurve3([new V(x,y,z),new V(x + lean * .8 + jitter(.03),
        y + (tip-y) * .52, z + .013),end]), 9, .0013 + random() * .0014, .9);
    }
  });

  const shade = new THREE.PlaneGeometry(.5, 4, 56, 28);
  const position = shade.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) - 2;
    const y = position.getY(i);
    const page = pageHeight((x+2) * .25, y * .25 + .5) + .003;
    const spine = -.195 + Math.sqrt(Math.max(0, .103 ** 2 - Math.max(x + 2.055, 0) ** 2));
    const hinge = -.123 + Math.sqrt(Math.max(0, .035 ** 2 - (x + 1.975) ** 2));
    position.setXYZ(i, x, y, Math.max(page, spine, x < -1.94 ? hinge : -.25));
  }
  const yarn = mergeGeometries(thread);
  const holes = mergeGeometries(eyes);
  [...thread,...eyes].forEach(g => g.dispose());
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  return { yarn, holes, shade, map };
}
