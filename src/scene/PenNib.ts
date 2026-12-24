import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const root = 0.779;
const length = 0.333;
const vent = 0.118;
const radius = 0.0098;
const smooth = THREE.MathUtils.smoothstep;

/** Turn a section of the pen around its own X axis. */
function turn(profile: number[][], count = 40) {
  const points = profile.map(([x, r]) => new THREE.Vector2(r, x));
  return new THREE.LatheGeometry(points, count).rotateZ(Math.PI / 2);
}

function grip() {
  const section = [
    [0.399, 0.001],
    [0.399, 0.063],
    [0.403, 0.069],
    [0.433, 0.069],
    [0.456, 0.065],
  ];
  for (let i = 0; i < 6; i++) {
    const x = 0.466 + 0.011 * i,
      r = 0.064 - 0.0009 * i;
    section.push([x, r], [x + 0.003, r + 0.0012], [x + 0.008, r - 0.0009]);
  }
  section.push(
    [0.548, 0.058],
    [0.606, 0.053],
    [0.692, 0.048],
    [0.727, 0.049],
    [0.75, 0.055],
    [0.764, 0.058],
    [0.782, 0.058],
    [0.792, 0.055],
    [0.797, 0.049],
    [0.797, 0.001],
  );
  // The fins just below the shoulders hold ink by capillary action.
  const fins = [[0.786, 0.04]];
  for (let i = 0; i < 14; i++) {
    const x = 0.797 + 0.016 * i,
      r = 0.042 - 0.026 * (i / 13) ** 1.6;
    fins.push([x, r], [x + 0.008, r], [x + 0.009, r - 0.006], [x + 0.015, r - 0.006]);
  }
  fins.push([1.037, 0.012], [1.072, 0.005], [1.073, 0]);
  const resin = turn(section);
  const feed = turn(fins, 18).scale(1, 1, 0.82).translate(0, 0, -0.013);
  const result = mergeGeometries([resin, feed]);
  resin.dispose();
  feed.dispose();
  return result;
}

function crown(t: number) {
  return 0.035 + 0.024 * (1 - Math.exp(-t * 6.4)) - 0.012 * t - 0.037 * t * t;
}

/** A folded sheet with an actual cut from the point into a round breather.
 * The centreline sweeps down towards the page while the shoulders wrap
 * around the feed. Quads across the crown preserve the long reflections. */
function nib() {
  const positions: number[] = [];
  const colors: number[] = [];
  const faces: number[] = [];
  const rows: number[] = [];
  const surround = 2 * radius;
  // Concentrate rows at the engraving and the lip of the opening.
  for (let i = 0; i < 6; i++) rows.push((0.04 * i) / 6);
  for (let i = 0; i < 31; i++) rows.push(0.04 + ((vent - surround - 0.04) * i) / 31);
  for (let i = 0; i < 8; i++) rows.push(vent - surround + (radius * i) / 8);
  for (let i = 0; i <= 16; i++) rows.push(vent - radius * Math.cos((i * Math.PI) / 16));
  for (let i = 1; i <= 8; i++) rows.push(vent + radius + (radius * i) / 8);
  for (let i = 1; i <= 28; i++) rows.push(vent + surround + ((length - vent - surround) * i) / 28);
  const gold = new THREE.Color('#dfba83'),
    edge = new THREE.Color('#d4e4ef');
  const shadow = new THREE.Color('#6c451e'),
    ink = new THREE.Color('#0c2334');
  const color = new THREE.Color();
  const across = 26;
  const stride = across + 1;
  for (const sign of [-1, 1]) {
    const base = positions.length / 3;
    for (let i = 0; i < rows.length; i++) {
      const s = rows[i],
        t = s / length;
      const bore = Math.sqrt(Math.max(0, radius ** 2 - (s - vent) ** 2));
      const gap = Math.max(s > vent ? 0.0018 - 0.001 * t : 0, bore);
      const shoulder = 0.041 + 0.016 * smooth(t, 0.015, 0.31);
      const dt = t - 0.31;
      const taper = (dt >= 0.05 ? dt : Math.max(0, dt + 0.05) ** 2 / 0.2) / 0.69;
      const width = shoulder - 0.0496 * (1 - (1 - taper) ** 1.53);
      const dome = crown(t);
      for (let j = 0; j <= across; j++) {
        // Closer spacing at the slit and the rolled edges.
        const fraction = 0.5 - 0.5 * Math.cos((j * Math.PI) / across);
        const y = gap + (width - gap) * fraction;
        const border = width - y;
        const slit = y - gap;
        const rim = 1 - smooth(border, 0, 0.0031);
        const toVent = Math.hypot(s - vent, y);
        const split = Math.max(
          1 - smooth(toVent, radius, radius + 0.0023),
          smooth(s, vent + 0.002, vent + radius) * (1 - smooth(slit, 0, 0.0022)),
        );
        const ring = Math.abs(toVent - 0.0145);
        // Two chased lines curve with the shoulders, fading into the tines.
        const contour = Math.abs(border - 0.0105 + 0.0045 * t);
        const diamond = Math.abs(Math.abs(s - 0.064) * 0.71 + y - 0.0108);
        const stroke = 1 - smooth(Math.min(ring, contour, diamond), 0.0005, 0.0034);
        const chase = stroke * (1 - smooth(t, 0.64, 0.83));
        const arch = 0.066 - Math.sqrt(0.066 ** 2 - y * y);
        const height = dome - arch - 0.0026 * rim - 0.0016 * split - 0.0012 * chase;
        positions.push(-root - s, sign * y, height);
        color.copy(gold).lerp(edge, (1 - smooth(border, 0.007, 0.014)) * 0.78);
        color.lerp(shadow, chase * 0.61).multiplyScalar(0.48 + 0.52 * smooth(t, 0.05, 0.18));
        color.lerp(ink, 0.96 * split + 0.26 * (1 - split) * smooth(t, 0.84, 1));
        colors.push(color.r, color.g, color.b);
        if (i && j) {
          const a = base + i * stride + j,
            b = a - 1,
            c = a - stride,
            d = c - 1;
          if (sign > 0) faces.push(d, c, b, b, c, a);
          else faces.push(d, b, c, b, a, c);
        }
      }
    }
  }
  const surface = new THREE.BufferGeometry();
  surface.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  surface.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  surface.setIndex(faces);
  surface.computeVertexNormals();
  return surface;
}

export function addPenNib(body: THREE.Group, brass: THREE.Material, disposables: Array<{ dispose(): void }>) {
  const ebonite = new THREE.MeshStandardMaterial({
    color: '#18242a',
    metalness: 0.12,
    roughness: 0.275,
  });
  const alloy = new THREE.MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.81,
    roughness: 0.282,
    envMapIntensity: 0.79,
  });
  const tipping = new THREE.MeshStandardMaterial({
    color: '#102c4a',
    metalness: 0.29,
    roughness: 0.17,
    envMapIntensity: 0.42,
  });
  const ferrule = turn([
    [0.756, 0.055],
    [0.758, 0.058],
    [0.76, 0.059],
    [0.769, 0.059],
    [0.772, 0.056],
  ]);
  const point = new THREE.SphereGeometry(0.0054, 12, 8).scale(1.62, 0.75, 0.78);
  const tips = [-1, 1].map((sign) => point.clone().translate(-1.112, sign * 0.0044, 0.0095));
  // The film sits just below the metal. Its curved surface prevents light
  // reflected by the fins from sparkling through the fine cut.
  const film = new THREE.SphereGeometry(1, 36, 16).scale(0.14, 0.013, 0.004).translate(-0.973, 0, -0.0067);
  const p = film.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + crown((-p.getX(i) - root) / length));
  film.computeVertexNormals();
  const wetInk = mergeGeometries([...tips, film]);
  film.dispose();
  point.dispose();
  tips.forEach((g) => g.dispose());
  for (const [geometry, material] of [
    [grip(), ebonite],
    [nib(), alloy],
    [ferrule, brass],
    [wetInk, tipping],
  ] as const) {
    body.add(new THREE.Mesh(geometry, material));
    disposables.push(geometry);
  }
  disposables.push(ebonite, alloy, tipping);
}
