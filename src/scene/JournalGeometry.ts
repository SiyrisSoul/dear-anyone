import * as THREE from 'three';
import type { QualityTier } from '../types';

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

/** Subdivided plane mesh matching desktop (96x96) vs mobile/low (56x56) density. */
export function createPageGeometry(qualityTier: QualityTier): THREE.PlaneGeometry {
  const segs =
    qualityTier === 'ultra' ? 112 : qualityTier === 'high' ? 96 : qualityTier === 'medium' ? 72 : 56;
  return new THREE.PlaneGeometry(PAGE_WIDTH, PAGE_HEIGHT, segs, segs);
}

/**
 * Generates a fallback procedural woven petrol-teal linen cloth texture + bump map
 * so the binding looks tactile immediately even before external textures are set.
 */
export function createProceduralBindingTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#0b4855';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#707070';
  bCtx.fillRect(0, 0, size, size);

  // Subtle woven linen warp & weft threads
  const step = 4;
  for (let y = 0; y < size; y += step) {
    const shade = (Math.sin(y * 0.7) * 0.5 + 0.5) * 18;
    cCtx.fillStyle = `rgb(${Math.round(9 + shade * 0.5)}, ${Math.round(64 + shade * 1.1)}, ${Math.round(78 + shade * 1.1)})`;
    cCtx.fillRect(0, y, size, 2);

    bCtx.fillStyle = `rgb(${Math.round(135 + shade * 2)}, ${Math.round(135 + shade * 2)}, ${Math.round(135 + shade * 2)})`;
    bCtx.fillRect(0, y, size, 2);
  }
  for (let x = 0; x < size; x += step) {
    const shade = (Math.cos(x * 0.8) * 0.5 + 0.5) * 20;
    cCtx.fillStyle = `rgba(${Math.round(28 + shade)}, ${Math.round(108 + shade)}, ${Math.round(122 + shade)}, 0.48)`;
    cCtx.fillRect(x, 0, 2, size);

    bCtx.fillStyle = `rgba(${Math.round(175 + shade)}, ${Math.round(175 + shade)}, ${Math.round(175 + shade)}, 0.55)`;
    bCtx.fillRect(x, 0, 2, size);
  }

  // Slight worn gutter darkening along right edge
  const edgeGrad = cCtx.createLinearGradient(size * 0.72, 0, size, 0);
  edgeGrad.addColorStop(0, 'rgba(4,24,30,0)');
  edgeGrad.addColorStop(1, 'rgba(4,24,30,0.72)');
  cCtx.fillStyle = edgeGrad;
  cCtx.fillRect(0, 0, size, size);

  const albedo = new THREE.CanvasTexture(colorCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(1.2, 4.5);

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(1.2, 4.5);

  return { albedo, bump };
}

export interface BindingAssembly {
  group: THREE.Group;
  clothMaterial: THREE.MeshStandardMaterial;
  setTextures: (albedoCanvas: HTMLCanvasElement, bumpCanvas?: HTMLCanvasElement) => void;
  dispose: () => void;
}

/**
 * Woven petrol-teal cloth left spine cover board, rounded binding lip, and
 * 5 sculpted flax linen kettle-stitch twine knots nestled along the gutter (uv.x ≈ 0).
 */
export function createBindingAssembly(): BindingAssembly {
  const group = new THREE.Group();
  group.name = 'journal-binding-assembly';

  const { albedo, bump } = createProceduralBindingTextures();
  const clothMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1a6f7f'),
    map: albedo,
    bumpMap: bump,
    bumpScale: 0.032,
    roughness: 0.88,
    metalness: 0.04,
  });

  const disposables: Array<{ dispose: () => void }> = [albedo, bump, clothMaterial];

  // Main cloth-wrapped spine board extending left off the gutter hinge
  const boardGeo = new THREE.BoxGeometry(0.46, PAGE_HEIGHT + 0.16, 0.24, 2, 16, 2);
  const board = new THREE.Mesh(boardGeo, clothMaterial);
  board.position.set(-PAGE_WIDTH * 0.5 - 0.19, 0.0, -0.25);
  board.rotation.y = 0.08;
  group.add(board);
  disposables.push(boardGeo);

  // Rounded cloth binding ridge framing the left 6-7% of the composition
  const lipGeo = new THREE.CylinderGeometry(0.085, 0.092, PAGE_HEIGHT + 0.16, 18, 24);
  const lip = new THREE.Mesh(lipGeo, clothMaterial);
  lip.position.set(-PAGE_WIDTH * 0.5 - 0.015, 0.0, -0.175);
  lip.rotation.z = -0.008;
  group.add(lip);
  disposables.push(lipGeo);

  // Dark inner gutter seam strip for contact depth
  const seamGeo = new THREE.CylinderGeometry(0.032, 0.032, PAGE_HEIGHT + 0.08, 12);
  const seamMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#04181e'),
    roughness: 0.96,
    metalness: 0.0,
  });
  const seam = new THREE.Mesh(seamGeo, seamMat);
  seam.position.set(-PAGE_WIDTH * 0.5 + 0.018, 0.0, -0.215);
  group.add(seam);
  disposables.push(seamGeo, seamMat);

  // Exposed flax linen kettle-stitch twine cords & 5 tied knots along gutter
  const twineMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#c8a675'),
    roughness: 0.9,
    metalness: 0.02,
  });
  const knotMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#b68f5a'),
    roughness: 0.92,
    metalness: 0.02,
  });
  disposables.push(twineMat, knotMat);

  // Vertical tension cord curving subtly along the gutter seam
  const cordPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const y = (t - 0.5) * (PAGE_HEIGHT - 0.12);
    const wave = Math.sin(t * 14.0) * 0.012;
    cordPts.push(new THREE.Vector3(-PAGE_WIDTH * 0.5 + 0.042 + wave, y, -0.18 + Math.cos(t * 9.0) * 0.006));
  }
  const cordCurve = new THREE.CatmullRomCurve3(cordPts);
  const cordGeo = new THREE.TubeGeometry(cordCurve, 44, 0.011, 8, false);
  const cordMesh = new THREE.Mesh(cordGeo, twineMat);
  group.add(cordMesh);
  disposables.push(cordGeo);

  // 5 sculpted kettle-stitch twine knots tucked along the spine seam
  const knotPositionsV = [0.14, 0.32, 0.50, 0.69, 0.86];
  const knotGeo = new THREE.TorusKnotGeometry(0.024, 0.009, 28, 8, 2, 3);
  const tieLoopGeo = new THREE.TorusGeometry(0.030, 0.007, 8, 18);
  disposables.push(knotGeo, tieLoopGeo);

  knotPositionsV.forEach((v, idx) => {
    const y = (v - 0.5) * PAGE_HEIGHT;
    const knot = new THREE.Mesh(knotGeo, knotMat);
    knot.position.set(-PAGE_WIDTH * 0.5 + 0.038, y, -0.162);
    knot.rotation.set(0.5 + idx * 0.4, 0.35, 0.2 * (idx % 2 === 0 ? 1 : -1));
    knot.scale.set(1.0, 1.35, 0.82);
    group.add(knot);

    const loop = new THREE.Mesh(tieLoopGeo, twineMat);
    loop.position.set(-PAGE_WIDTH * 0.5 + 0.018, y, -0.165);
    loop.rotation.set(Math.PI * 0.45, 0.35, idx * 0.22);
    group.add(loop);
  });

  // Dynamic textures injected from PaperTextures.ts once ready
  let customAlbedo: THREE.CanvasTexture | null = null;
  let customBump: THREE.CanvasTexture | null = null;

  return {
    group,
    clothMaterial,
    setTextures(albedoCanvas: HTMLCanvasElement, bumpCanvas?: HTMLCanvasElement) {
      if (customAlbedo) customAlbedo.dispose();
      customAlbedo = new THREE.CanvasTexture(albedoCanvas);
      customAlbedo.colorSpace = THREE.SRGBColorSpace;
      customAlbedo.wrapS = THREE.RepeatWrapping;
      customAlbedo.wrapT = THREE.RepeatWrapping;
      clothMaterial.map = customAlbedo;

      if (bumpCanvas) {
        if (customBump) customBump.dispose();
        customBump = new THREE.CanvasTexture(bumpCanvas);
        customBump.wrapS = THREE.RepeatWrapping;
        customBump.wrapT = THREE.RepeatWrapping;
        clothMaterial.bumpMap = customBump;
      }
      clothMaterial.needsUpdate = true;
    },
    dispose() {
      if (customAlbedo) customAlbedo.dispose();
      if (customBump) customBump.dispose();
      for (const item of disposables) {
        item.dispose();
      }
    },
  };
}

/**
 * 8 thin stepped deckled cream sheet rims visible along the right, top, and bottom
 * perimeter underneath the active sheet, giving physical book thickness.
 */
export function createPageStackGroup(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.name = 'journal-page-stack';

  const sheetCount = 8;
  const disposables: Array<{ dispose: () => void }> = [];

  for (let i = 0; i < sheetCount; i++) {
    const t = i / (sheetCount - 1);
    const shade = 0.42 - t * 0.18;
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(shade * 0.92, shade * 0.78, shade * 0.56),
      roughness: 0.95,
      metalness: 0.0,
    });
    const w = PAGE_WIDTH - 0.08 - 0.018 * i;
    const h = PAGE_HEIGHT - 0.06 - 0.012 * i;
    const geo = new THREE.PlaneGeometry(w, h, 32, 24);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;

    for (let k = 0; k < pos.count; k++) {
      let u = uv.getX(k);
      let v = uv.getY(k);
      // Clamp top-right corner cleanly onto the exact circular arc used by the page shaders
      if (u > 0.50 && v > 0.46) {
        const dx = (u - 0.50) / 0.50;
        const dy = (v - 0.46) / 0.54;
        const r = Math.sqrt(dx * dx + dy * dy);
        const maxR = 0.97 + i * 0.003;
        if (r > maxR) {
          const s = maxR / r;
          u = 0.50 + dx * s * 0.50;
          v = 0.46 + dy * s * 0.54;
        }
      }
      const x = (u - 0.5) * w - 0.02 + i * 0.004;
      const y = (v - 0.5) * h - 0.01 - i * 0.002;
      // Strictly BELOW the under-sheet (which sits down to -0.095 at uv.x=1.0)
      const z = pageSurfaceHeight(u, v) - 0.125 - i * 0.022;
      pos.setXYZ(k, x, y, z);
    }
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    disposables.push(geo, mat);
  }

  return {
    group,
    dispose() {
      for (const item of disposables) item.dispose();
    },
  };
}

/**
 * Deep matte petrol-slate desk surface beneath the journal (#071418) catching the
 * soft rim light beyond the curved top-right paper edge.
 */
export function createDeskPlane(): { mesh: THREE.Mesh; dispose: () => void } {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#09181d';
  ctx.fillRect(0, 0, size, size);

  // Subtle matte slate grain
  for (let i = 0; i < 420; i++) {
    const x = (Math.sin(i * 41.3) * 0.5 + 0.5) * size;
    const y = (Math.cos(i * 73.1) * 0.5 + 0.5) * size;
    const w = 18 + (i % 7) * 9;
    const alpha = 0.02 + (i % 5) * 0.008;
    ctx.fillStyle = i % 2 === 0 ? `rgba(28, 60, 68, ${alpha})` : `rgba(3, 10, 13, ${alpha})`;
    ctx.fillRect(x, y, w, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);

  const geo = new THREE.PlaneGeometry(18, 16);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#132c33'),
    map: tex,
    roughness: 0.92,
    metalness: 0.05,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'journal-desk-plane';
  mesh.position.set(0.4, 0.0, -0.58);

  return {
    mesh,
    dispose() {
      tex.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
