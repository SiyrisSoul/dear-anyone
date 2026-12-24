/**
 * Procedural handmade cotton/linen paper grain, paper tooth mask,
 * woven petrol-teal binding cloth textures, and organic ruled line drawing.
 *
 * All sampled colors match the three EP photographs:
 * - Dear-Anyone.jpg
 * - I-Wrote-You-Here-Instead.jpg
 * - Tell-Me-Something-Specific.jpg
 */

export const PAPER_PALETTE = {
  /** Warm handmade cotton/linen paper */
  litCream: '#e5d0ab',
  midOatmeal: '#c9ad80',
  deepEdge: '#a9895b',
  fiberDark: '#8c704c',
  fiberShadow: '#6d5538',
  fiberLight: '#f1e2c5',
  /** Shallow blue-gray ruled lines */
  ruledLine: '#5b707e',
  /** Woven petrol-teal cloth binding */
  clothBase: '#0b4855',
  clothHighlight: '#1f6d7d',
  clothTrough: '#04181e',
  /** Flax kettle-stitch twine */
  twineLit: '#c09f6d',
  twineShadow: '#6a5532',
  /** Chisel-tip highlighter marker */
  highlighterWet: '#ebd218',
  highlighterDry: '#d4be68',
  highlighterPreserve: '#dcc458',
  /** Ink */
  inkFemale: '#15191d',
  inkMale: '#192028',
  inkBleed: '#243c4e',
} as const;

export const PAPER_RGB = {
  litCream: [229, 208, 171] as const,
  midOatmeal: [201, 173, 128] as const,
  deepEdge: [169, 137, 91] as const,
  fiberDark: [140, 112, 76] as const,
  fiberLight: [241, 226, 197] as const,
  highlighterWet: [235, 210, 24] as const,
  highlighterDry: [212, 190, 104] as const,
  highlighterPreserve: [220, 196, 88] as const,
} as const;

/** Deterministic seeded PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast deterministic 2D integer hash returning [0, 1). */
export function hash2D(x: number, y: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 2D value noise returning [0, 1]. */
export function valueNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;

  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const n00 = hash2D(xi, yi, seed);
  const n10 = hash2D(xi + 1, yi, seed);
  const n01 = hash2D(xi, yi + 1, seed);
  const n11 = hash2D(xi + 1, yi + 1, seed);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

/** Multi-octave fractal Brownian motion in [0, 1]. */
export function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let maxAmp = 0;

  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise2D(x * frequency, y * frequency, seed + i * 97);
    maxAmp += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return maxAmp > 0 ? value / maxAmp : 0.5;
}

/** Create an offscreen HTMLCanvasElement with the requested pixel dimensions. */
export function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : n | 0;
}

/**
 * Simple bounded LRU cache for generated static offscreen canvases.
 */
class SimpleCanvasLRU<T> {
  private map = new Map<string, T>();
  constructor(private maxEntries: number) {}

  get(key: string): T | undefined {
    const val = this.map.get(key);
    if (val === undefined) return undefined;
    this.map.delete(key);
    this.map.set(key, val);
    return val;
  }

  set(key: string, value: T): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    }
    this.map.set(key, value);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

const paperBaseCache = new SimpleCanvasLRU<HTMLCanvasElement>(6);
const toothMaskCache = new SimpleCanvasLRU<HTMLCanvasElement>(4);
const bindingClothCache = new SimpleCanvasLRU<{
  albedoCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
}>(2);

/**
 * Generates and caches a rich handmade cotton/linen paper base sheet.
 * Includes:
 * - Warm sunlit mottling from upper-right fading to mid oatmeal
 * - Multi-scale organic FBM tooth and fine grain
 * - Edge warmth darkening toward outer edges & soft left gutter crease
 * - Hundreds of multidirectional curved cotton fibers & tiny fiber flecks
 */
export function getPaperBaseCanvas(w: number, h: number, seed: number): HTMLCanvasElement {
  const width = Math.max(64, Math.round(w));
  const height = Math.max(64, Math.round(h));
  const normalizedSeed = (Math.floor(seed * 1000) ^ 0x51a7) >>> 0;
  const key = `${width}x${height}:${normalizedSeed}`;
  const cached = paperBaseCache.get(key);
  if (cached) return cached;

  const canvas = createOffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(width, height);
  const data = img.data;

  // Low-frequency mottling sampled on a coarse grid for speed and silky transitions.
  const gridW = Math.max(8, Math.ceil(width / 16) + 1);
  const gridH = Math.max(8, Math.ceil(height / 16) + 1);
  const lowFreq = new Float32Array(gridW * gridH);
  const midFreq = new Float32Array(gridW * gridH);

  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx;
      lowFreq[idx] = fbm2D(gx * 0.22, gy * 0.22, normalizedSeed + 11, 3);
      midFreq[idx] = fbm2D(gx * 0.75, gy * 0.75, normalizedSeed + 47, 2);
    }
  }

  const sampleGrid = (arr: Float32Array, nx: number, ny: number): number => {
    const fx = nx * (gridW - 1);
    const fy = ny * (gridH - 1);
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const x1 = Math.min(gridW - 1, x0 + 1);
    const y1 = Math.min(gridH - 1, y0 + 1);
    const tx = fx - x0;
    const ty = fy - y0;
    const a = arr[y0 * gridW + x0];
    const b = arr[y0 * gridW + x1];
    const c = arr[y1 * gridW + x0];
    const d = arr[y1 * gridW + x1];
    const top = a + (b - a) * tx;
    const bot = c + (d - c) * tx;
    return top + (bot - top) * ty;
  };

  const [litR, litG, litB] = PAPER_RGB.litCream;
  const [midR, midG, midB] = PAPER_RGB.midOatmeal;
  const [edgR, edgG, edgB] = PAPER_RGB.deepEdge;

  for (let y = 0; y < height; y++) {
    const ny = y / (height - 1);
    // Faint laid-paper horizontal wire line rhythm
    const laidWire = Math.sin(y * 0.58 + valueNoise2D(0, y * 0.04, normalizedSeed + 91) * 1.4) * 0.012;

    for (let x = 0; x < width; x++) {
      const nx = x / (width - 1);
      const low = sampleGrid(lowFreq, nx, ny);
      const mid = sampleGrid(midFreq, nx, ny);

      // Soft warm directional base gradient (brighter cream toward upper-right/center)
      const diagLight = nx * 0.42 + (1 - ny) * 0.38;
      const mixLit = Math.min(1, Math.max(0, 0.25 + diagLight * 0.58 + (low - 0.5) * 0.48));

      let r = midR + (litR - midR) * mixLit;
      let g = midG + (litG - midG) * mixLit;
      let b = midB + (litB - midB) * mixLit;

      // Subtle mottled mid-frequency clouding
      const mottle = (mid - 0.5) * 20;
      r += mottle;
      g += mottle * 0.88;
      b += mottle * 0.66;

      // Fine pixel-level cotton grain tooth (fast integer hash)
      const grainA = hash2D(x, y, normalizedSeed + 173);
      const grainB = hash2D(x >> 1, y >> 1, normalizedSeed + 257);
      const tooth = (grainA * 0.55 + grainB * 0.45 - 0.5) * 18 + laidWire * 255;
      r += tooth;
      g += tooth * 0.94;
      b += tooth * 0.84;

      // Warm outer-edge darkening (vignette) + left gutter binding shadow
      const dx = Math.abs(nx - 0.5) * 2;
      const dy = Math.abs(ny - 0.5) * 2;
      const edgeDist = Math.pow(dx * dx * 0.85 + dy * dy * 0.95, 1.35);
      const edgeFactor = Math.min(0.42, edgeDist * 0.24);
      r = r + (edgR - r) * edgeFactor;
      g = g + (edgG - g) * edgeFactor;
      b = b + (edgB - b) * edgeFactor;

      // Soft warm shadow along the left bound gutter
      if (nx < 0.085) {
        const gT = 1 - nx / 0.085;
        const gutterDark = gT * gT * 0.36;
        r *= 1 - gutterDark;
        g *= 1 - gutterDark * 1.02;
        b *= 1 - gutterDark * 1.06;
      }

      const p = (y * width + x) * 4;
      data[p] = clampByte(r);
      data[p + 1] = clampByte(g);
      data[p + 2] = clampByte(b);
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Multidirectional curved cotton/linen fibers
  const rng = mulberry32(normalizedSeed ^ 0x9e3779b9);
  const scale = Math.max(0.5, Math.min(2, width / 1024));
  const fiberCount = Math.round(520 * Math.sqrt((width * height) / (1024 * 1024)));

  ctx.lineCap = 'round';
  for (let i = 0; i < fiberCount; i++) {
    const x0 = rng() * width;
    const y0 = rng() * height;
    const angle = rng() * Math.PI * 2;
    const len = (5 + rng() * 24) * scale;
    const curve = (rng() - 0.5) * len * 0.72;
    const x2 = x0 + Math.cos(angle) * len;
    const y2 = y0 + Math.sin(angle) * len;
    const cx = (x0 + x2) * 0.5 - Math.sin(angle) * curve;
    const cy = (y0 + y2) * 0.5 + Math.cos(angle) * curve;

    const isLight = rng() > 0.54;
    ctx.strokeStyle = isLight ? PAPER_PALETTE.fiberLight : PAPER_PALETTE.fiberDark;
    ctx.globalAlpha = isLight ? 0.05 + rng() * 0.09 : 0.04 + rng() * 0.085;
    ctx.lineWidth = (0.45 + rng() * 0.85) * scale;

    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x2, y2);
    ctx.stroke();
  }

  // Tiny botanical/linen flecks (gives the authentic handmade archival look from the photos)
  const fleckCount = Math.round(280 * Math.sqrt((width * height) / (1024 * 1024)));
  for (let i = 0; i < fleckCount; i++) {
    const fx = rng() * width;
    const fy = rng() * height;
    const rad = (0.45 + rng() * 1.45) * scale;
    const isLight = rng() > 0.76;
    ctx.fillStyle = isLight
      ? PAPER_PALETTE.fiberLight
      : rng() > 0.35
        ? PAPER_PALETTE.fiberDark
        : PAPER_PALETTE.fiberShadow;
    ctx.globalAlpha = isLight ? 0.08 + rng() * 0.09 : 0.06 + rng() * 0.14;
    ctx.beginPath();
    ctx.ellipse(fx, fy, rad * (0.7 + rng() * 1.1), rad * (0.45 + rng() * 0.65), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  paperBaseCache.set(key, canvas);
  return canvas;
}

/**
 * Generates and caches a high-frequency grayscale paper tooth canvas.
 * Bright values correspond to raised fiber ridges (where chisel-tip marker
 * catches & creates dry-brush skips); dark values are recessed valleys.
 */
export function getPaperToothMask(w: number, h: number): HTMLCanvasElement {
  const width = Math.max(64, Math.round(w));
  const height = Math.max(64, Math.round(h));
  const key = `${width}x${height}`;
  const cached = toothMaskCache.get(key);
  if (cached) return cached;

  const canvas = createOffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const seed = 41337;

  for (let y = 0; y < height; y++) {
    const rowWave = Math.sin(y * 0.62) * 14;
    for (let x = 0; x < width; x++) {
      const fine = hash2D(x, y, seed);
      const clump = valueNoise2D(x * 0.16, y * 0.19, seed + 19);
      const fiberStreak = valueNoise2D(x * 0.05, y * 0.42, seed + 73);
      const v = clampByte(fine * 105 + clump * 95 + fiberStreak * 62 + rowWave - 8);
      const p = (y * width + x) * 4;
      data[p] = v;
      data[p + 1] = v;
      data[p + 2] = v;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  toothMaskCache.set(key, canvas);
  return canvas;
}

/**
 * Generates woven petrol-teal linen cloth binding textures (albedo + bump)
 * for the 3D journal spine, inspired by the left cloth edge in all three EP photos.
 */
export function getBindingClothTextures(size = 512): {
  albedoCanvas: HTMLCanvasElement;
  bumpCanvas: HTMLCanvasElement;
} {
  const dim = Math.max(64, Math.round(size));
  const key = `${dim}`;
  const cached = bindingClothCache.get(key);
  if (cached) return cached;

  const albedoCanvas = createOffscreenCanvas(dim, dim);
  const bumpCanvas = createOffscreenCanvas(dim, dim);
  const aCtx = albedoCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');
  if (!aCtx || !bCtx) {
    return { albedoCanvas, bumpCanvas };
  }

  const aImg = aCtx.createImageData(dim, dim);
  const bImg = bCtx.createImageData(dim, dim);
  const aData = aImg.data;
  const bData = bImg.data;

  // Base #0b4855, highlight #1f6d7d, trough #04181e
  const baseR = 11;
  const baseG = 72;
  const baseB = 85;
  const hiR = 31;
  const hiG = 109;
  const hiB = 125;
  const trR = 4;
  const trG = 24;
  const trB = 30;

  const threadPitch = Math.max(4, dim / 86);

  for (let y = 0; y < dim; y++) {
    const ny = y / dim;
    for (let x = 0; x < dim; x++) {
      const nx = x / dim;
      const warpIndex = Math.floor(x / threadPitch);
      const weftIndex = Math.floor(y / threadPitch);

      const warpU = (x % threadPitch) / threadPitch;
      const weftV = (y % threadPitch) / threadPitch;

      // Natural linen slub thickness variation per thread
      const warpSlub = 0.8 + 0.4 * valueNoise2D(warpIndex * 1.1, y * 0.035, 311);
      const weftSlub = 0.8 + 0.4 * valueNoise2D(x * 0.035, weftIndex * 1.1, 617);

      const warpProfile = Math.sin(warpU * Math.PI) * warpSlub;
      const weftProfile = Math.sin(weftV * Math.PI) * weftSlub;

      // Plain/basket alternating weave
      const warpOver = ((warpIndex + weftIndex) & 1) === 0;
      const primary = warpOver ? warpProfile : weftProfile;
      const secondary = warpOver ? weftProfile * 0.48 : warpProfile * 0.48;
      const crown = Math.min(1, Math.max(0, primary * 0.86 + secondary * 0.28));

      const fine = (hash2D(x, y, 919) - 0.5) * 0.14;
      const wear = fbm2D(nx * 6, ny * 6, 443, 3);
      // Slight frayed lightness along outer left/right binding seam
      const edgeWear = Math.max(0, 1 - Math.min(nx, 1 - nx) / 0.085);

      const h = Math.min(1, Math.max(0, crown + (wear - 0.5) * 0.18 + fine));

      let r: number;
      let g: number;
      let b: number;
      if (h > 0.5) {
        const t = (h - 0.5) * 2;
        r = baseR + (hiR - baseR) * t;
        g = baseG + (hiG - baseG) * t;
        b = baseB + (hiB - baseB) * t;
      } else {
        const t = h * 2;
        r = trR + (baseR - trR) * t;
        g = trG + (baseG - trG) * t;
        b = trB + (baseB - trB) * t;
      }

      // Blend subtle worn cotton sheen near frayed edges
      const fray = edgeWear * edgeWear * (0.25 + 0.35 * hash2D(x >> 1, y, 777));
      r = r + (135 - r) * fray * 0.32;
      g = g + (154 - g) * fray * 0.32;
      b = b + (148 - b) * fray * 0.32;

      const p = (y * dim + x) * 4;
      aData[p] = clampByte(r);
      aData[p + 1] = clampByte(g);
      aData[p + 2] = clampByte(b);
      aData[p + 3] = 255;

      const bump = clampByte(h * 255);
      bData[p] = bump;
      bData[p + 1] = bump;
      bData[p + 2] = bump;
      bData[p + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Add subtle stray frayed linen threads along the right cloth edge (meeting the paper)
  const rng = mulberry32(8219);
  aCtx.lineCap = 'round';
  for (let i = 0; i < 60; i++) {
    const ty = rng() * dim;
    const tx = dim - rng() * (dim * 0.045);
    const len = 6 + rng() * 14;
    aCtx.strokeStyle = rng() > 0.35 ? PAPER_PALETTE.clothHighlight : PAPER_PALETTE.twineLit;
    aCtx.globalAlpha = 0.25 + rng() * 0.3;
    aCtx.lineWidth = 0.6 + rng() * 0.8;
    aCtx.beginPath();
    aCtx.moveTo(tx, ty);
    aCtx.quadraticCurveTo(tx + len * 0.4, ty + (rng() - 0.5) * 8, tx + len * 0.6, ty + (rng() - 0.5) * 14);
    aCtx.stroke();
  }
  aCtx.globalAlpha = 1;

  const pair = { albedoCanvas, bumpCanvas };
  bindingClothCache.set(key, pair);
  return pair;
}

export interface RuledLineOptions {
  width: number;
  height: number;
  /** Exact measured handwriting baselines so text sits right on the ruled lines */
  baselinesY: number[];
  /** Nominal spacing used to extend blank ruled lines above/below the lyrics */
  lineSpacing: number;
  /** Deterministic seed per page */
  seed: number;
  /** Optional left/right horizontal start/end margin inset */
  leftX?: number;
  rightX?: number;
  /** Base alpha (default 0.31, sitting cleanly in 0.28..0.34 range) */
  alpha?: number;
  /** Optional faint vertical margin guide line */
  drawMarginLine?: boolean;
  marginLineX?: number;
}

/**
 * Generates an ordered list of full-sheet ruled line Y positions aligned
 * exactly with measured lyric baselines, extending evenly above and below.
 */
export function getRuledLinePattern(
  height: number,
  baselinesY: number[],
  lineSpacing: number,
  topMargin = 16,
  bottomMargin = 16
): number[] {
  const spacing = Math.max(20, lineSpacing);
  const ys: number[] = [];

  if (baselinesY.length === 0) {
    for (let y = topMargin + spacing; y < height - bottomMargin; y += spacing) {
      ys.push(y);
    }
    return ys;
  }

  const sorted = [...baselinesY].sort((a, b) => a - b);

  // Fill lines above the first lyric baseline
  let above = sorted[0] - spacing;
  const topLines: number[] = [];
  while (above >= topMargin) {
    topLines.push(above);
    above -= spacing;
  }
  topLines.reverse();
  ys.push(...topLines);

  // Include every lyric baseline and interpolate gaps if spacingMultiplier created skipped lines
  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (i > 0) {
      const gap = cur - sorted[i - 1];
      if (gap > spacing * 1.48) {
        const steps = Math.round(gap / spacing);
        for (let s = 1; s < steps; s++) {
          ys.push(sorted[i - 1] + (gap * s) / steps);
        }
      }
    }
    ys.push(cur);
  }

  // Fill lines below the last lyric baseline
  let below = sorted[sorted.length - 1] + spacing;
  while (below <= height - bottomMargin) {
    ys.push(below);
    below += spacing;
  }

  return ys;
}

/**
 * Draws shallow, organic, slightly hand-ruled blue-gray notebook lines
 * directly onto a page canvas aligned with measured handwriting baselines.
 */
export function drawRuledLines(ctx: CanvasRenderingContext2D, options: RuledLineOptions): void {
  const {
    width,
    height,
    baselinesY,
    lineSpacing,
    seed,
    leftX = width * 0.042,
    rightX = width * 0.975,
    alpha = 0.31,
    drawMarginLine = false,
    marginLineX = width * 0.095,
  } = options;

  const lineYs = getRuledLinePattern(height, baselinesY, lineSpacing, height * 0.035, height * 0.035);
  const scale = Math.max(0.65, width / 1024);
  const segCount = Math.max(6, Math.round((rightX - leftX) / (110 * scale)));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < lineYs.length; i++) {
    const baseY = lineYs[i];
    const lineSeed = (Math.floor(seed * 100) + i * 73) >>> 0;
    const rng = mulberry32(lineSeed);

    // Subtle organic slant across the sheet (±0.9px) & tiny hand-ruled wave
    const tilt = (rng() - 0.5) * 1.4 * scale;
    const lineAlpha = alpha * (0.9 + rng() * 0.16);

    const grad = ctx.createLinearGradient(leftX, baseY, rightX, baseY);
    grad.addColorStop(0, `rgba(91, 112, 126, ${(lineAlpha * 0.42).toFixed(3)})`);
    grad.addColorStop(0.08, `rgba(91, 112, 126, ${lineAlpha.toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(91, 112, 126, ${(lineAlpha * 0.95).toFixed(3)})`);
    grad.addColorStop(0.94, `rgba(91, 112, 126, ${(lineAlpha * 0.85).toFixed(3)})`);
    grad.addColorStop(1, `rgba(91, 112, 126, ${(lineAlpha * 0.32).toFixed(3)})`);

    ctx.strokeStyle = grad;
    ctx.lineWidth = (0.95 + rng() * 0.3) * scale;
    ctx.beginPath();

    const startY = baseY + (rng() - 0.5) * 0.6 * scale;
    ctx.moveTo(leftX, startY);

    let prevX = leftX;
    let prevY = startY;
    for (let s = 1; s <= segCount; s++) {
      const t = s / segCount;
      const x = leftX + (rightX - leftX) * t;
      const wobble = (valueNoise2D(t * 5.2, i * 1.7, lineSeed + 17) - 0.5) * 1.35 * scale;
      const y = baseY + tilt * (t - 0.5) + wobble;
      const mx = (prevX + x) * 0.5;
      const my = (prevY + y) * 0.5;
      ctx.quadraticCurveTo(prevX, prevY, mx, my);
      prevX = x;
      prevY = y;
    }
    ctx.lineTo(prevX, prevY);
    ctx.stroke();
  }

  if (drawMarginLine) {
    const mGrad = ctx.createLinearGradient(marginLineX, 0, marginLineX, height);
    mGrad.addColorStop(0, 'rgba(91, 112, 126, 0.03)');
    mGrad.addColorStop(0.12, 'rgba(91, 112, 126, 0.14)');
    mGrad.addColorStop(0.88, 'rgba(91, 112, 126, 0.13)');
    mGrad.addColorStop(1, 'rgba(91, 112, 126, 0.02)');
    ctx.strokeStyle = mGrad;
    ctx.lineWidth = 0.85 * scale;
    ctx.beginPath();
    ctx.moveTo(marginLineX, height * 0.02);
    ctx.quadraticCurveTo(
      marginLineX + (hash2D(1, 2, seed) - 0.5) * 2 * scale,
      height * 0.5,
      marginLineX + (hash2D(3, 4, seed) - 0.5) * 1.5 * scale,
      height * 0.98
    );
    ctx.stroke();
  }

  ctx.restore();
}

export function clearPaperGrainCaches(): void {
  paperBaseCache.clear();
  toothMaskCache.clear();
  bindingClothCache.clear();
}
