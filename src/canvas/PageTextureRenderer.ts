/** Cached paper and ink, with independent low-resolution burn protection.
 * Moving marker strokes are composited in the page shader in linear light.
 */

import * as THREE from 'three';
import { fitPage } from './fitPage';
import { FALLBACK_HAND, hands, penFamily, type PenWord } from './handwriting';
import { writeLine } from './ink';
import type {
  CueState,
  LyricLine,
  LyricPage,
  PageRenderParams,
  PrintedWord,
  QualityTier,
  VoiceKind,
} from '../types';
import {
  clearPaperGrainCaches,
  createOffscreenCanvas,
  drawRuledLines,
  getPaperBaseCanvas,
  mulberry32,
  PAPER_PALETTE,
} from './PaperGrain';

const PROTECT_SIZE = 256;

export interface VisualWordSpan {
  word: PrintedWord;
  x: number;
  width: number;
  pen: PenWord;
}

export interface VisualLineLayout {
  lineKey: string;
  lineIndex: number;
  subLineIndex: number;
  voice: VoiceKind;
  marginStyle: LyricLine['marginStyle'];
  x: number;
  baselineY: number;
  inkRise: number;
  inkDrop: number;
  width: number;
  fontSize: number;
  fontFamily: string;
  fontWeight: number;
  start_s: number;
  end_s: number;
  words: VisualWordSpan[];
  isBlank: boolean;
  preserveLine: boolean;
  seed: number;
}

export interface PageLayout {
  pageKey: string;
  widthPx: number;
  heightPx: number;
  viewportWidth: number;
  fontSize: number;
  headingFontSize: number;
  /** Physical slope of the title in the cover reprise. */
  writingSlope: number;
  headingText?: string;
  headingX: number;
  headingBaselineY: number;
  lineSpacing: number;
  /** Position of the baseline inside a row, measured from its top. */
  inkBias: number;
  marginLeft: number;
  marginRight: number;
  visualLines: VisualLineLayout[];
  /** Exact rendered lyric baselines for ruled-line alignment */
  baselinesY: number[];
  /** Computed equivalent CSS px size of primary lyric text on this viewport */
  minLyricCssPx: number;
  fontsFailed: boolean;
}

export interface PageTextureUpdateResult {
  updated: boolean;
  colorTexture: THREE.CanvasTexture;
  protectTexture: THREE.CanvasTexture;
  minLyricCssPx: number;
  renderCount: number;
  layout: PageLayout;
}

function getFontSpec(voice: VoiceKind, failed: boolean, heading = false) {
  if (failed) return { cssFamily: FALLBACK_HAND, weight: 500 };
  return { cssFamily: penFamily(heading ? 'whisper-cover' : voice), weight: 400 };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundQ(v: number, step = 0.01): number {
  return Math.round(v / step) * step;
}

function getAnisotropy(tier: QualityTier): number {
  if (tier === 'ultra') return 16;
  if (tier === 'high') return 8;
  if (tier === 'medium') return 4;
  return 2;
}

function pageTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  return texture;
}

// Protect every unsung word. The hold clears gradually after the last vowel.
function protection(end: number, time: number): number {
  const t = clamp((end + 2.10 - time) / .75, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Renders faint indented ghost loops pressed into the sheet from a previous page
 * (visible near the top/bottom of Dear-Anyone.jpg and Tell-Me-Something-Specific.jpg).
 */
function drawEmbossedOpeningLoops(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number,
  seed: number
): void {
  if (amount <= 0.01) return;
  const rng = mulberry32((Math.floor(seed * 997) ^ 0x2f6e2b1) >>> 0);
  const scale = width / 1024;
  const phrases = ['Dear Anyone,', 'please stay', 'I wrote it here', 'quietly'];

  ctx.save();
  ctx.font = `400 ${Math.round(51 * scale)}px ${penFamily('female')}`;
  ctx.textBaseline = 'alphabetic';

  const alpha = Math.min(0.11, amount * 0.1);

  for (let i = 0; i < 4; i++) {
    const isTop = i < 2;
    const text = phrases[i % phrases.length];
    const tx = width * (0.14 + rng() * 0.34);
    const ty = isTop
      ? height * (0.095 + i * 0.068 + rng() * 0.02)
      : height * (0.83 + (i - 2) * 0.072 + rng() * 0.02);
    const tilt = (rng() - 0.5) * 0.08 - 0.03;

    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(tilt);

    // Indented trough shadow on lit side
    ctx.fillStyle = `rgba(105, 82, 52, ${(alpha * 0.85).toFixed(3)})`;
    ctx.fillText(text, -1.2 * scale, -1.2 * scale);

    // Faint paper ridge highlight on opposite side
    ctx.fillStyle = `rgba(250, 238, 214, ${(alpha * 0.92).toFixed(3)})`;
    ctx.fillText(text, 1.3 * scale, 1.2 * scale);

    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders faint indented "I'm sorry" pressure marks pressed softly into the sheet
 * during Track 1's second chorus (`embossApologyAmount > 0`).
 */
function drawEmbossedApologyMarks(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amount: number,
  seed: number,
  fontsFailed: boolean
): void {
  if (amount <= 0.01) return;
  const rng = mulberry32((Math.floor(seed * 733) ^ 0x6c8e9cf5) >>> 0);
  const scale = width / 1024;
  const font = getFontSpec('female', fontsFailed, false);
  const alpha = clamp(amount * 0.28, 0, 0.28);

  const spots = [
    { x: 0.16, y: 0.23, s: 1.05, r: -0.055 },
    { x: 0.52, y: 0.36, s: 0.92, r: -0.025 },
    { x: 0.22, y: 0.61, s: 1.15, r: -0.04 },
    { x: 0.48, y: 0.78, s: 0.96, r: -0.03 },
    { x: 0.31, y: 0.47, s: 0.86, r: 0.015 },
  ];

  ctx.save();
  ctx.textBaseline = 'alphabetic';

  for (let i = 0; i < spots.length; i++) {
    const sp = spots[i];
    const jitterX = (rng() - 0.5) * 0.04;
    const jitterY = (rng() - 0.5) * 0.03;
    const fSize = Math.round(58 * sp.s * scale);
    ctx.font = `${font.weight} ${fSize}px ${font.cssFamily}`;

    ctx.save();
    ctx.translate((sp.x + jitterX) * width, (sp.y + jitterY) * height);
    ctx.rotate(sp.r + (rng() - 0.5) * 0.02);

    // Subtle debossed shadow groove
    ctx.fillStyle = `rgba(92, 72, 46, ${(alpha * 0.88).toFixed(3)})`;
    ctx.fillText("I'm sorry", -1.4 * scale, -1.3 * scale);

    // Soft bright paper lip catch-light
    ctx.fillStyle = `rgba(252, 240, 214, ${(alpha * 0.95).toFixed(3)})`;
    ctx.fillText("I'm sorry", 1.5 * scale, 1.4 * scale);

    ctx.restore();
  }

  ctx.restore();
}

export class PageTextureRenderer {
  public fontsFailed = false;
  private forceFallback = false;
  private renderCount = 0;

  private measureCanvas: HTMLCanvasElement;
  private measureCtx: CanvasRenderingContext2D;

  private colorCanvas: HTMLCanvasElement;
  private colorCtx: CanvasRenderingContext2D;
  private colorTexture: THREE.CanvasTexture;

  /** Clean stationery behind the writing hand on the active page. */
  private paperCtx: CanvasRenderingContext2D;
  public paperTexture: THREE.CanvasTexture;

  private protectCanvas: HTMLCanvasElement;
  private protectCtx: CanvasRenderingContext2D;
  private protectTexture: THREE.CanvasTexture;

  private layoutCache = new Map<string, PageLayout>();
  private underSheetCache = new Map<string, THREE.CanvasTexture>();
  private lastRenderKey = '';
  private lastProtectKey = '';
  private outgoingProtect: THREE.CanvasTexture | null = null;
  private lastLayout: PageLayout | null = null;
  private lastMinLyricCssPx = 20;

  private fontLoadPromise: Promise<boolean> | null = null;

  constructor() {
    this.measureCanvas = createOffscreenCanvas(64, 64);
    const mCtx = this.measureCanvas.getContext('2d');
    if (!mCtx) {
      throw new Error('Could not initialize 2D measurement context for PageTextureRenderer');
    }
    this.measureCtx = mCtx;

    this.colorCanvas = createOffscreenCanvas(1024, 1024);
    const cCtx = this.colorCanvas.getContext('2d');
    if (!cCtx) {
      throw new Error('Could not initialize 2D color context for PageTextureRenderer');
    }
    this.colorCtx = cCtx;

    this.colorTexture = pageTexture(this.colorCanvas);

    const paper = createOffscreenCanvas(1, 1).getContext('2d');
    if (!paper) throw new Error('Could not initialize un-inked paper for PageTextureRenderer');
    this.paperCtx = paper;
    this.paperTexture = pageTexture(paper.canvas);

    this.protectCanvas = createOffscreenCanvas(PROTECT_SIZE, PROTECT_SIZE);
    const pCtx = this.protectCanvas.getContext('2d');
    if (!pCtx) {
      throw new Error('Could not initialize 2D protect context for PageTextureRenderer');
    }
    this.protectCtx = pCtx;

    this.protectTexture = new THREE.CanvasTexture(this.protectCanvas);
    this.protectTexture.colorSpace = THREE.NoColorSpace;
    this.protectTexture.flipY = true;
    this.protectTexture.minFilter = THREE.LinearFilter;
    this.protectTexture.magFilter = THREE.LinearFilter;
    this.protectTexture.generateMipmaps = false;
    this.protectTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.protectTexture.wrapT = THREE.ClampToEdgeWrapping;
  }

  /**
   * Waits cleanly for journal handwriting fonts to load with a safe timeout (2.5s).
   * If any error or timeout occurs, sets `fontsFailed = true` gracefully.
   */
  public ensureFontsLoaded(timeoutMs = 2500): Promise<boolean> {
    if (this.fontLoadPromise) return this.fontLoadPromise;

    if (typeof document === 'undefined' || !('fonts' in document)) {
      this.fontsFailed = true;
      this.fontLoadPromise = Promise.resolve(false);
      return this.fontLoadPromise;
    }

    // Freeze the fallback after timeout. A late font must never change the
    // ink after the marker has measured its advances for the current page.
    const faceLoads = Object.values(hands).map(hand => document.fonts.load("400 48px '" + hand.font + "'"));
    const ready = Promise.all(faceLoads).then(faces => faces.every(f => f.length > 0), () => false);
    this.fontLoadPromise = new Promise<boolean>(resolve => {
      const timer = window.setTimeout(() => resolve(false), timeoutMs);
      ready.then(loaded => {
        window.clearTimeout(timer);
        resolve(loaded);
      });
    }).then(loaded => {
      this.fontsFailed = !loaded;
      this.invalidate();
      return loaded;
    });
    return this.fontLoadPromise;
  }

  /** Allows debug handle to toggle fallback font rendering immediately. */
  public setForceFontFallback(failed: boolean): void {
    this.forceFallback = failed;
    this.fontsFailed = failed;
    this.invalidate();
  }

  private getEffectiveFontsFailed(override?: boolean): boolean {
    return Boolean(override || this.forceFallback || this.fontsFailed);
  }

  private getPageCacheKey(page: LyricPage): string {
    return `${page.trackId}:p${page.pageIndex}:${page.layoutStyle}:${page.burnSeed}:${page.lines.length}`;
  }

  public invalidate(): void {
    for (const tex of this.underSheetCache.values()) tex.dispose();
    this.layoutCache.clear();
    this.underSheetCache.clear();
    this.lastProtectKey = '';
    this.lastRenderKey = '';
  }

  public getLayout(
    page: LyricPage, widthPx: number, heightPx: number, viewportWidth: number,
    viewportHeight = 844, fontsFailedOverride?: boolean,
  ): PageLayout {
    const fontsFailed = this.getEffectiveFontsFailed(fontsFailedOverride);
    const pageKey = this.getPageCacheKey(page);
    const key = [pageKey, widthPx, heightPx, viewportWidth, viewportHeight, fontsFailed].join(':');
    const cached = this.layoutCache.get(key);
    if (cached) return cached;
    const layout = fitPage(this.measureCtx, page, pageKey, widthPx, heightPx, viewportWidth, fontsFailed, getFontSpec);
    // Keep layout cache bounded (LRU-like eviction)
    if (this.layoutCache.size > 16) {
      const oldest = this.layoutCache.keys().next().value;
      if (oldest !== undefined) this.layoutCache.delete(oldest);
    }
    this.layoutCache.set(key, layout);
    return layout;
  }

  private buildDirtyKey(layout: PageLayout, cue: CueState): string {
    return [
      layout.pageKey, layout.widthPx, layout.heightPx, layout.viewportWidth, layout.fontsFailed,
      roundQ(cue.embossOpeningAmount, 0.035), roundQ(cue.embossApologyAmount, 0.025),
    ].join('|');
  }

  public render(params: PageRenderParams): PageTextureUpdateResult {
    const {
      page,
      trackTime,
      cueState,
      viewportWidth,
      viewportHeight,
      qualityTier,
      fontsFailed,
      widthPx,
      heightPx,
    } = params;

    const w = Math.max(256, Math.round(widthPx));
    const h = Math.max(256, Math.round(heightPx));

    const layout = this.getLayout(page, w, h, viewportWidth, viewportHeight, fontsFailed);
    this.lastLayout = layout;
    this.lastMinLyricCssPx = layout.minLyricCssPx;

    // The mask can change while the ink and paper stay perfectly still.
    const protectKey = layout.pageKey + ':' + layout.visualLines.map(l =>
      Math.round(protection(l.end_s, trackTime) * 32)
    ).join('.');
    if (protectKey !== this.lastProtectKey) {
      this.drawProtectMask(this.protectCtx, layout, trackTime);
      this.protectTexture.needsUpdate = true;
      this.lastProtectKey = protectKey;
    }
    const dirtyKey = this.buildDirtyKey(layout, cueState);
    if (
      dirtyKey === this.lastRenderKey &&
      this.colorCanvas.width === w &&
      this.colorCanvas.height === h
    ) {
      return {
        updated: false,
        colorTexture: this.colorTexture,
        protectTexture: this.protectTexture,
        minLyricCssPx: layout.minLyricCssPx,
        renderCount: this.renderCount,
        layout,
      };
    }

    if (this.colorCanvas.width !== w || this.colorCanvas.height !== h) {
      this.colorCanvas.width = w;
      this.colorCanvas.height = h;
      this.colorTexture.dispose();
      this.colorTexture = pageTexture(this.colorCanvas);
    }

    const aniso = getAnisotropy(qualityTier);
    if (this.colorTexture.anisotropy !== aniso) {
      this.colorTexture.anisotropy = aniso;
    }

    this.drawPageColor(this.colorCtx, layout, page, cueState);
    this.colorTexture.needsUpdate = true;
    this.lastRenderKey = dirtyKey;
    this.renderCount++;

    return {
      updated: true,
      colorTexture: this.colorTexture,
      protectTexture: this.protectTexture,
      minLyricCssPx: layout.minLyricCssPx,
      renderCount: this.renderCount,
      layout,
    };
  }

  private drawPageColor(
    ctx: CanvasRenderingContext2D,
    layout: PageLayout,
    page: LyricPage,
    cueState: CueState
  ): void {
    const { widthPx: w, heightPx: h } = layout;

    // 1. Cached warm handmade cotton/linen paper base
    const basePaper = getPaperBaseCanvas();
    ctx.drawImage(basePaper, 0, 0, w, h);

    // 2. Shallow blue-gray ruled lines aligned directly beneath handwriting baselines
    drawRuledLines(ctx, {
      width: w,
      height: h,
      baselinesY: layout.baselinesY,
      lineSpacing: layout.lineSpacing,
      seed: page.burnSeed,
      alpha: 0.385,
      drawMarginLine: false,
    });

    // 3. Faint embossed opening indentations from a prior page
    if (cueState.embossOpeningAmount > 0.01) {
      drawEmbossedOpeningLoops(ctx, w, h, cueState.embossOpeningAmount, page.burnSeed);
    }

    // 4. Subtle debossed "I'm sorry" pressure marks (Track 1 second chorus)
    if (cueState.embossApologyAmount > 0.01) {
      drawEmbossedApologyMarks(
        ctx,
        w,
        h,
        cueState.embossApologyAmount,
        page.burnSeed,
        layout.fontsFailed
      );
    }

    // Optional script heading for first sheet of a track
    if (layout.headingText) {
      const hFont = getFontSpec('female', layout.fontsFailed, true);
      ctx.save();
      ctx.font = `${hFont.weight} ${layout.headingFontSize}px ${hFont.cssFamily}`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = PAPER_PALETTE.inkFemale;
      ctx.globalAlpha = 0.88;
      ctx.fillText(layout.headingText, layout.headingX, layout.headingBaselineY);
      ctx.restore();
    }

    // Copy the rules, heading and debossing just before ink goes down. A
    // turning page has its own canvas and must never replace the current
    // page's clean stationery. Cached frames skip both layers together.
    if (ctx === this.colorCtx) {
      const canvas = this.paperCtx.canvas;
      const width = Math.round(w * .65), height = Math.round(h * .65);
      if (canvas.width !== width || canvas.height !== height) {
        this.paperTexture.dispose();
        canvas.width = width;
        canvas.height = height;
        this.paperTexture = pageTexture(canvas);
      }
      this.paperCtx.drawImage(ctx.canvas, 0, 0, width, height);
      this.paperTexture.needsUpdate = true;
    }

    // The salutation follows the same slant as the cover lettering. Keep
    // the rules horizontal. The moving pigment uses this exact transform.
    ctx.save();
    if (layout.writingSlope) ctx.transform(1, -layout.writingSlope, 0, 1, 0, w * layout.writingSlope * .5);
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (const line of layout.visualLines) writeLine(ctx, line, layout.fontsFailed);

    ctx.restore();
  }

  /**
   * Soft overlapping washes follow each word. Irregular falloff keeps the
   * advancing char from tracing a rectangle around the remaining lines.
   */
  private drawProtectMask(
    ctx: CanvasRenderingContext2D,
    layout: PageLayout,
    trackTime: number,
  ): void {
    const {widthPx: w, heightPx: h, writingSlope} = layout;
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, PROTECT_SIZE, PROTECT_SIZE);
    ctx.scale(PROTECT_SIZE / w, PROTECT_SIZE / h);
    if (writingSlope) ctx.transform(1, -writingSlope, 0, 1, 0, w * writingSlope * .5);

    const wash = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    wash.addColorStop(0, '#fff');
    wash.addColorStop(.32, 'rgba(255,255,255,.88)');
    wash.addColorStop(.62, 'rgba(255,255,255,.38)');
    wash.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = wash;
    for (const line of layout.visualLines) {
      const strength = protection(line.end_s, trackTime);
      if (!strength) continue;
      ctx.globalAlpha = strength;
      const em = line.fontSize;
      const rng = mulberry32(line.seed);
      for (const {pen, x, width} of line.words) {
        const count = Math.ceil(width / (1.72 * em));
        for (let i = 0; i < count; i++) {
          const px = x + width * (i + .5) / count;
          const py = line.baselineY + em * (pen.offset - .30 + .21 * rng());
          ctx.save();
          ctx.translate(px, py);
          ctx.scale(em * (1.89 + .62 * rng()), em * (1.93 + .66 * rng()));
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        }
      }
    }
    ctx.restore();
  }

  /**
   * Renders the clean un-highlighted ruled next sheet seen underneath a burning corner.
   * Cached cleanly with bounded LRU eviction & GPU disposal.
   */
  public renderUnderSheet(
    page: LyricPage,
    widthPx: number,
    heightPx: number,
    viewportWidth: number,
    viewportHeight: number,
    qualityTier: QualityTier
  ): THREE.CanvasTexture {
    const w = Math.max(256, Math.round(widthPx));
    const h = Math.max(256, Math.round(heightPx));
    const pageKey = this.getPageCacheKey(page);
    const cacheKey = `${pageKey}:${w}x${h}:vw${Math.round(viewportWidth)}:${qualityTier}`;

    const cached = this.underSheetCache.get(cacheKey);
    if (cached) {
      // Touch for LRU ordering
      this.underSheetCache.delete(cacheKey);
      this.underSheetCache.set(cacheKey, cached);
      return cached;
    }

    const canvas = createOffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const basePaper = getPaperBaseCanvas();
      ctx.drawImage(basePaper, 0, 0, w, h);

      const layout = this.getLayout(page, w, h, viewportWidth, viewportHeight);
      drawRuledLines(ctx, {
        width: w,
        height: h,
        baselinesY: layout.baselinesY,
        lineSpacing: layout.lineSpacing,
        seed: page.burnSeed + 1.37,
        alpha: 0.3,
      });

      // Very faint hint of opening ghost loops so the under-sheet feels alive and real
      drawEmbossedOpeningLoops(ctx, w, h, 0.32, page.burnSeed + 2.1);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = getAnisotropy(qualityTier);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;

    this.underSheetCache.set(cacheKey, tex);
    while (this.underSheetCache.size > 3) {
      const oldestKey = this.underSheetCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldTex = this.underSheetCache.get(oldestKey);
      oldTex?.dispose();
      this.underSheetCache.delete(oldestKey);
    }

    return tex;
  }

  /**
   * Renders the clean outgoing page snapshot (highlighted ink, ruled paper, protection mask)
   * used on `turningOutMesh` so page turns sweep seamlessly with zero texture pop.
   */
  public renderOutgoingSheet(
    page: LyricPage,
    trackTime: number,
    cueState: CueState,
    widthPx: number,
    heightPx: number,
    viewportWidth: number,
    viewportHeight: number,
    qualityTier: QualityTier
  ): { colorTexture: THREE.CanvasTexture; protectTexture: THREE.CanvasTexture } {
    const w = Math.max(256, Math.round(widthPx));
    const h = Math.max(256, Math.round(heightPx));
    const pageKey = this.getPageCacheKey(page);
    const layout = this.getLayout(page, w, h, viewportWidth, viewportHeight);
    if (!this.outgoingProtect) {
      this.outgoingProtect = new THREE.CanvasTexture(createOffscreenCanvas(PROTECT_SIZE, PROTECT_SIZE));
      this.outgoingProtect.generateMipmaps = false;
      this.outgoingProtect.minFilter = THREE.LinearFilter;
    }
    this.drawProtectMask(this.outgoingProtect.image.getContext('2d')!, layout, trackTime);
    this.outgoingProtect.needsUpdate = true;
    const cacheKey = `out:${pageKey}:${w}x${h}:vw${Math.round(viewportWidth)}:${qualityTier}:${this.fontsFailed ? 'fb' : 'ok'}`;

    const cached = this.underSheetCache.get(cacheKey);
    if (cached) {
      this.underSheetCache.delete(cacheKey);
      this.underSheetCache.set(cacheKey, cached);
      return { colorTexture: cached, protectTexture: this.outgoingProtect };
    }

    const canvas = createOffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      this.drawPageColor(ctx, layout, page, cueState);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = getAnisotropy(qualityTier);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;

    this.underSheetCache.set(cacheKey, tex);
    while (this.underSheetCache.size > 6) {
      const oldestKey = this.underSheetCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldTex = this.underSheetCache.get(oldestKey);
      oldTex?.dispose();
      this.underSheetCache.delete(oldestKey);
    }

    return { colorTexture: tex, protectTexture: this.outgoingProtect };
  }

  public getColorTexture(): THREE.CanvasTexture {
    return this.colorTexture;
  }

  public getProtectTexture(): THREE.CanvasTexture {
    return this.protectTexture;
  }

  public getLastLayout(): PageLayout | null {
    return this.lastLayout;
  }

  public getMinLyricCssPx(): number {
    return this.lastMinLyricCssPx;
  }

  public getRenderCount(): number {
    return this.renderCount;
  }

  public dispose(): void {
    this.colorTexture.dispose();
    this.paperTexture.dispose();
    this.protectTexture.dispose();
    for (const tex of this.underSheetCache.values()) {
      tex.dispose();
    }
    this.underSheetCache.clear();
    this.layoutCache.clear();
    this.outgoingProtect?.dispose();
    clearPaperGrainCaches();
    this.lastRenderKey = '';
    this.lastLayout = null;
  }
}
