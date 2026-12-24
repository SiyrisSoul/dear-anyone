import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../canvas/PaperGrain';

export const PAGE_WIDTH = 4.0;
export const PAGE_HEIGHT = 4.0;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Exact TypeScript mirror of `pageBaseHeight(vec2 uv)` in `pageVertex.glsl.ts`.
 * Keeps the glass turtle, twine knots, and stacked page edges seated flush with
 * zero floating or clipping across the entire open-book arch.
 */
export function pageSurfaceHeight(uRaw: number, vRaw: number): number {
  const u = THREE.MathUtils.clamp(uRaw, 0, 1);
  const v = THREE.MathUtils.clamp(vRaw, 0, 1);

  const spineLift = 0.30 * (1.0 - Math.exp(-u * 6.8));
  const crown = 0.055 * Math.sin(u * Math.PI) * (0.72 + 0.28 * Math.sin(v * Math.PI));
  const rightSlope = -0.095 * smoothstep(0.58, 1.0, u);
  const topRightDrop = -0.14 * smoothstep(0.60, 1.0, u) * smoothstep(0.52, 1.0, v);
  const bottomRightDrop = -0.045 * smoothstep(0.68, 1.0, u) * smoothstep(0.42, 0.0, v);
  const gentleWave = 0.012 * Math.sin(v * 4.4 + 0.6) * smoothstep(0.08, 0.45, u);

  return -0.22 + spineLift + crown + rightSlope + topRightDrop + bottomRightDrop + gentleWave;
}

/**
 * Computes exact world-local position and unit outward surface normal on the base
 * open-book page surface for placing the GlassTurtle flush with the curved sheet.
 */
export function getPageSurfacePointAndNormal(
  u: number,
  v: number,
  outPos: THREE.Vector3,
  outNormal: THREE.Vector3,
): void {
  const clampedU = THREE.MathUtils.clamp(u, 0, 1);
  const clampedV = THREE.MathUtils.clamp(v, 0, 1);

  const trU = smoothstep(0.66, 1.0, clampedU);
  const trV = smoothstep(0.68, 1.0, clampedV);
  const cornerPull = trU * trU * trV * trV;

  const px = (clampedU - 0.5) * PAGE_WIDTH - cornerPull * 0.08;
  const py = (clampedV - 0.5) * PAGE_HEIGHT - cornerPull * 0.22;
  const pz = pageSurfaceHeight(clampedU, clampedV);
  outPos.set(px, py, pz);

  const eps = 0.008;
  const hXp = pageSurfaceHeight(clampedU + eps, clampedV);
  const hXm = pageSurfaceHeight(clampedU - eps, clampedV);
  const hYp = pageSurfaceHeight(clampedU, clampedV + eps);
  const hYm = pageSurfaceHeight(clampedU, clampedV - eps);

  const dx = new THREE.Vector3(2 * eps * PAGE_WIDTH, 0, hXp - hXm);
  const dy = new THREE.Vector3(0, 2 * eps * PAGE_HEIGHT, hYp - hYm);
  outNormal.crossVectors(dx, dy);
  if (outNormal.lengthSq() > 1e-10) {
    outNormal.normalize();
  } else {
    outNormal.set(0, 0, 1);
  }
}

export interface BindingAssembly {
  group: THREE.Group;
  setTextures: (albedoCanvas: HTMLCanvasElement, bumpCanvas?: HTMLCanvasElement) => void;
  dispose: () => void;
}

/** Wood pulp, hand-bound linen and the exposed saddle stitch at the gutter. */
export function createBindingAssembly(): BindingAssembly {
  const group = new THREE.Group();
  group.name = 'linen-and-flax-binding';
  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const maps: THREE.Texture[] = [];

  const linen = new THREE.MeshStandardMaterial({
    color: 0xecffff, roughness: 0.88, bumpScale: 0.028,
  });
  const brass = new THREE.MeshStandardMaterial({ color: 0xcd9954, roughness: 0.46, metalness: 0.68 });
  const flax = new THREE.MeshStandardMaterial({ color: 0xc7a375, roughness: 0.91 });
  const grooves = new THREE.MeshStandardMaterial({ color: 0x180e0b, roughness: 1 });
  materials.push(linen, brass, flax, grooves);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    group.add(mesh);
    geometries.push(geo);
    return mesh;
  };

  // A rounded cloth board sits flush with the desk and projects beyond the
  // paper on all sides. Scale the UVs in world space to keep the weave square.
  const board = new RoundedBoxGeometry(4.37, 4.16, 0.122, 3, 0.058);
  const spine = new RoundedBoxGeometry(0.33, 4.16, 0.46, 4, 0.102);
  function fabric(geo: THREE.BufferGeometry, width: number, height: number) {
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; ++i) {
      uv.setXY(i, uv.getX(i) * width * 0.91, uv.getY(i) * height * 0.91);
    }
  }
  fabric(board, 4.37, 4.16);
  fabric(spine, 0.33, 4.16);
  add(board, linen, -0.103, 0, -0.506);
  add(spine, linen, -2.118, 0, -0.324);
  const joint = new THREE.CylinderGeometry(0.034, 0.035, 4.09, 18);
  fabric(joint, 0.22, 4.09);
  add(joint, linen, -1.975, 0, -0.125);

  // Narrow foil rules are inset into the cloth, interrupted by wear.
  const rules: THREE.BufferGeometry[] = [];
  const rng = mulberry32(9811);
  for (const x of [-2.189, -2.169]) {
    let y = -1.939;
    while (y < 1.938) {
      const length = Math.min(1.94 - y, 0.14 + 0.74 * rng());
      rules.push(new THREE.BoxGeometry(0.004 + 0.003 * rng(), length, 0.004)
        .translate(x, y + length * 0.5, -0.094));
      y += length + 0.008 * rng();
    }
  }
  for (const y of [-1.82, -1.79, 1.79, 1.82]) {
    rules.push(new THREE.BoxGeometry(0.139, 0.009, 0.004).translate(-2.112, y, -0.093));
  }
  add(mergeGeometries(rules), brass);

  const threads: THREE.BufferGeometry[] = [];
  const holes: THREE.BufferGeometry[] = [];
  const cord = (points: number[][], radius: number) => {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    threads.push(new THREE.TubeGeometry(curve, Math.max(12, points.length * 3), radius, 6, false));
  };
  // The loop crosses a pair of punched holes. Some strands separate near
  // the tension point and catch a little of the key light.
  const stations = [-1.78, -1.13, -0.41, 0.33, 1.04, 1.77];
  stations.forEach((y, i) => {
    if (i > 0) {
      const last = stations[i - 1];
      cord([
        [-1.96, last, -0.092], [-1.943, last + 0.12, -0.103],
        [-1.945 + rng() * 0.018, (last + y) / 2, -0.116],
        [-1.953, y - 0.075, -0.099], [-1.96, y, -0.092],
      ], 0.009);
    }
    const x = -1.855 + rng() * 0.014;
    for (const s of [-1, 1]) {
      const dy = y + s * 0.047;
      holes.push(new THREE.SphereGeometry(0.024, 10, 6)
        .scale(1, 0.88, 0.51).translate(x, dy, pageSurfaceHeight((x + 2) / 4, dy / 4 + 0.5)));
      cord([
        [x, dy, -0.17], [x - 0.011, dy, -0.111],
        [-1.91, y + s * 0.026, -0.087],
        [-1.964, y + s * 0.011, -0.077],
        [-2.014, dy, -0.098], [-2.037, dy, -0.128],
      ], 0.0095);
    }
    threads.push(new THREE.TorusKnotGeometry(0.0135, 0.0064, 32, 6)
      .rotateZ(rng() * 2.3).translate(-1.961, y, -0.076));
    for (let j = 0; j < 3; j++) {
      const s = j === 0 ? -1 : 1;
      cord([[-1.957, y, -0.07], [-1.928, y + 0.047 * s, -0.064],
        [-1.91 - 0.029 * rng(), y + s * (0.047 + rng() * 0.084), -0.094]], 0.0022);
    }
  });
  add(mergeGeometries(threads), flax);
  add(mergeGeometries(holes), grooves);
  [...threads, ...holes, ...rules].forEach(g => g.dispose());

  const texture = (c: HTMLCanvasElement, color = false) => {
    const map = new THREE.CanvasTexture(c);
    if (color) map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 4;
    maps.push(map);
    return map;
  };
  return {
    group,
    setTextures(color, bump) {
      maps.splice(0).forEach(m => m.dispose());
      linen.map = texture(color, true);
      linen.bumpMap = bump ? texture(bump) : null;
      linen.needsUpdate = true;
    },
    dispose() { [...geometries, ...materials, ...maps].forEach(item => item.dispose()); },
  };
}

/**
 * A continuous fore-edge, built from signatures of irregular thickness.
 * Only the outside strip is drawn, avoiding a stack of full-screen quads.
 */
export function createPageStackGroup() {
  const group = new THREE.Group();
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rng = mulberry32(4481);
  const sheets = 25;
  const points = 200;
  const stride = points + 1;
  const width = 2.012;
  const height = 2.003;
  const radius = 0.173;
  const edge = (index: number) => {
    const step = index * 4 / points;
    const side = Math.floor(step) % 4;
    const t = step % 1;
    const angle = (side - 1 + Math.min(1, t * 8)) * Math.PI / 2;
    const arc = Math.max(0, (t - 0.125) / 0.875);
    const x = [1, 1 - 2 * arc, -1, -1 + 2 * arc][side] * (width - radius) + radius * Math.cos(angle);
    const y = [-1 + 2 * arc, 1, 1 - 2 * arc, -1][side] * (height - radius) + radius * Math.sin(angle);
    return { x, y };
  };
  for (let i = 0; i <= sheets; i++) {
    const t = i / sheets;
    const tooth = (rng() - 0.4) * 0.021 + Math.sin(t * Math.PI) * 0.008;
    const brightness = (0.6 + 0.34 * rng()) * (0.4 + 0.6 * t);
    for (let j = 0; j <= points; ++j) {
      const { x, y } = edge(j);
      const u = x / 4 + 0.5, v = y / 4 + 0.5;
      const wobble = (Math.sin(0.53 * j + 0.65 * i) + Math.cos(0.33 * j + i)) * 0.004;
      const z = THREE.MathUtils.lerp(-0.448, pageSurfaceHeight(u, v) - 0.08, t);
      const outward = (tooth + wobble + (1 - t) * 0.044) * 0.5;
      const k = positions.length / 3;
      positions.push(x + x * outward, y + y * outward, z);
      const light = (brightness + wobble * 5) * (0.46 + 0.54 * u) * (0.55 + v * 0.55);
      colors.push(0.50 * light, 0.327 * light, 0.151 * light);
      if (i && j) indices.push(k, k - stride, k - 1, k - 1, k - stride, k - 1 - stride);
    }
  }
  // Close the narrow gap under the deckled top leaf.
  const center = positions.length / 3;
  positions.push(0, 0, -0.24);
  colors.push(0.22, 0.125, 0.051);
  for (let j = 0; j < points; j++) indices.push(center, sheets * stride + j, sheets * stride + j + 1);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(geometry, material));
  return { group, dispose() { geometry.dispose(); material.dispose(); } };
}
