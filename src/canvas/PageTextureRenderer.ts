/** Cached paper and ink, with independent low-resolution burn protection.
 * Moving marker strokes are composited in the page shader in linear light.
 */

import * as THREE from 'three';
import { fitPage } from './fitPage';
import { FALLBACK_HAND, hands, penFamily, type PenWord } from './handwriting';
import { StrokeTime } from './StrokeTime';
import { writeLine } from './ink';
import type {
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
  const t = clamp((end + 2.30 - time) / 1.36, 0, 1);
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

/** Actual relief is lit in the page shader. Keep a single quiet impression
 * below the last ruled line, where the window can pick it out in raking light. */
function pressureMap(ctx: CanvasRenderingContext2D, layout: PageLayout, page: LyricPage) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const aspect = layout.heightPx / layout.widthPx;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.scale(1, 1 / aspect);
  ctx.fillStyle = 'white';
  ctx.strokeStyle = 'white';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const opening = page.pageIndex === 0;
  const phrase = opening ? 'Dear anyone,' : "I'm sorry";
  const font = getFontSpec('female', layout.fontsFailed);
  const last = layout.visualLines.at(-1)!;
  const baseline = last.baselineY / layout.heightPx;
  const watch = page.lines.some(l => l.text.includes("you're sorry"));
  const extra = opening ? .164 : .185;
  const y = Math.min(.894, Math.max(opening ? .8 : .76, baseline + extra));
  const size = Math.min(.105, (y - baseline) * aspect * .69);
  ctx.translate((opening ? .34 : .57) * w, y * aspect * h);
  ctx.rotate(opening ? -.043 : -.082);
  ctx.font = font.weight + ' ' + Math.max(.037, size) * w + 'px ' + font.cssFamily;
  ctx.globalAlpha = opening ? .34 : watch ? 1 : .28;
  ctx.lineWidth = 1.25;
  ctx.fillText(phrase,0,0);
  ctx.strokeText(phrase,0,0);
  ctx.restore();
}

interface Leaf {
  layout: PageLayout;
  color: THREE.CanvasTexture;
}

interface WrittenLeaf extends Leaf {
  paper: THREE.CanvasTexture;
  travel: StrokeTime;
  traceStrokes: boolean;
  line: number;
  warmed: boolean;
}

/** Dispose both the GL allocation and the backing store. On a fast scrub,
 * waiting for the browser to collect several large canvases can exhaust it. */
function release(texture?: THREE.CanvasTexture): void {
  if (!texture) return;
  texture.dispose();
  texture.image.width = 0;
}

function disposeLeaf(leaf?: WrittenLeaf): void {
  release(leaf?.color);
  release(leaf?.paper);
  leaf?.travel.texture.dispose();
}

export class PageTextureRenderer {
  public fontsFailed = false;
  private forceFallback = false;
  private renderCount = 0;

  private measureCanvas: HTMLCanvasElement;
  private measureCtx: CanvasRenderingContext2D;

  // At most four full-resolution images: this page, the turned leaf, the
  // plain sheet under the burn, and the one being written for the next turn.
  private active?: WrittenLeaf;
  private preparing?: WrittenLeaf;
  private outgoing?: Leaf;
  private under?: Leaf;
  get paperTexture(): THREE.CanvasTexture { return this.active!.paper; }
  get travel(): StrokeTime { return this.active!.travel; }
  readonly impression = new THREE.CanvasTexture(createOffscreenCanvas(1024, 1024));

  private protectCanvas: HTMLCanvasElement;
  private protectCtx: CanvasRenderingContext2D;
  private protectTexture: THREE.CanvasTexture;

  private layoutCache = new Map<string, PageLayout>();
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
    disposeLeaf(this.active);
    disposeLeaf(this.preparing);
    release(this.under?.color);
    release(this.outgoing?.color);
    this.active = this.preparing = this.outgoing = this.under = undefined;
    this.layoutCache.clear();
    this.lastLayout = null;
    this.lastProtectKey = '';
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
    // A leaf's layout is its paint identity. Evicting an on-screen layout
    // during a distant seek would cause a second handoff one frame later
    // and release the canvas still attached to the turning page.
    if (this.layoutCache.size >= 16) {
      for (const [id, value] of this.layoutCache) {
        if (value === this.active?.layout || value === this.outgoing?.layout ||
            value === this.preparing?.layout || value === this.under?.layout) continue;
        this.layoutCache.delete(id);
        break;
      }
    }
    this.layoutCache.set(key, layout);
    return layout;
  }

  public render(params: PageRenderParams): PageTextureUpdateResult {
    const {
      page,
      trackTime,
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
      Math.round(protection(l.end_s, trackTime) * 96)
    ).join('.');
    if (protectKey !== this.lastProtectKey) {
      this.drawProtectMask(this.protectCtx, layout, trackTime);
      this.protectTexture.needsUpdate = true;
      this.lastProtectKey = protectKey;
    }
    const updated = this.active?.layout !== layout;
    if (updated) {
      // The old page is already painted and on the GPU. A turn changes only
      // the marker and the burn mask on it, so hand its texture to the verso.
      release(this.outgoing?.color);
      this.outgoing = this.active && { layout: this.active.layout, color: this.active.color };
      release(this.active?.paper);
      this.active?.travel.texture.dispose();

      if (this.preparing?.layout !== layout) {
        disposeLeaf(this.preparing);
        this.preparing = this.startLeaf(page, layout, qualityTier);
      }
      this.active = this.preparing;
      this.preparing = undefined;
      // Also covers direct jumps, reflow, and a seek into an unfinished sheet.
      while (this.active.line < layout.visualLines.length) this.addLine(this.active);
      if (page.trackId === 'track1' && (page.pageIndex === 0 || (page.displayEnd_s >= 121 && page.displayStart_s <= 147))) {
        const paper = this.impression.image.getContext('2d');
        if (paper) pressureMap(paper, layout, page);
        this.impression.needsUpdate = true;
      }
      this.renderCount++;
    }

    return {
      updated,
      colorTexture: this.active!.color,
      protectTexture: this.protectTexture,
      minLyricCssPx: layout.minLyricCssPx,
      renderCount: this.renderCount,
      layout,
    };
  }

  /** Share the work between animation frames. Never mutate any texture
   * sampled by the current frame and never queue callbacks beyond a seek. */
  public prepareTurn(page: LyricPage, tier: QualityTier, upload: (texture: THREE.Texture) => void): void {
    // The uninked sheet already uses the exact next page's measurements.
    const layout = this.under?.layout;
    if (!layout || layout.pageKey !== this.getPageCacheKey(page)) return;
    const leaf = this.preparing;
    if (leaf?.layout !== layout) {
      disposeLeaf(leaf);
      this.preparing = this.startLeaf(page, layout, tier);
    } else if (leaf.line < layout.visualLines.length) {
      this.addLine(leaf);
    } else if (!leaf.warmed) {
      upload(leaf.color);
      leaf.warmed = true;
    }
  }

  private startLeaf(page: LyricPage, layout: PageLayout, tier: QualityTier): WrittenLeaf {
    const color = this.stationery(page, layout, tier);
    // Capture just the rules and heading for the moving ink reveal.
    const canvas = createOffscreenCanvas(Math.round(layout.widthPx * .65), Math.round(layout.heightPx * .65));
    canvas.getContext('2d')!.drawImage(color.image, 0, 0, canvas.width, canvas.height);
    const travel = new StrokeTime();
    const traceStrokes = travel.begin(layout);
    return { layout, color, paper: pageTexture(canvas), travel, traceStrokes, line: 0, warmed: false };
  }

  private stationery(page: LyricPage, layout: PageLayout, tier: QualityTier): THREE.CanvasTexture {
    const { widthPx: w, heightPx: h } = layout;
    const canvas = createOffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d')!;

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

    const color = pageTexture(canvas);
    color.anisotropy = getAnisotropy(tier);
    return color;
  }

  private addLine(leaf: WrittenLeaf): void {
    const { layout, color, travel } = leaf;
    this.inkLine(color.image.getContext('2d')!, layout, leaf.line++, leaf.traceStrokes ? travel : undefined);
  }

  private inkLine(ctx: CanvasRenderingContext2D, layout: PageLayout, line: number, travel?: StrokeTime) {
    const w = layout.widthPx;
    // The salutation follows the same slant as the cover lettering. Keep
    // the rules horizontal. The moving pigment uses this exact transform.
    ctx.save();
    if (layout.writingSlope) ctx.transform(1, -layout.writingSlope, 0, 1, 0, w * layout.writingSlope * .5);
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    writeLine(ctx, layout.visualLines[line], layout.fontsFailed, travel);
    ctx.restore();
  }

  /**
   * Slow the whole front under the last unsung baseline. The same irregular
   * fibre field still drives the curl, ember and shadow. A shield around
   * individual words makes the fire trace their outlines as it passes.
   */
  private drawProtectMask(
    ctx: CanvasRenderingContext2D,
    layout: PageLayout,
    trackTime: number,
  ): void {
    const { widthPx, heightPx } = layout;
    ctx.save();
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, PROTECT_SIZE, PROTECT_SIZE);
    ctx.globalCompositeOperation = 'lighten';
    ctx.scale(PROTECT_SIZE, PROTECT_SIZE);
    for (const line of layout.visualLines) {
      const strength = protection(line.end_s, trackTime);
      if (!strength) continue;
      const x = (line.x + line.width + .16 * line.fontSize) / widthPx;
      const y = (line.baselineY + .18 * line.fontSize) / heightPx;
      // The base arrival field in burnField.glsl.ts, before fibre noise.
      const radius = Math.hypot((.96 - x) * 1.08, (.96 - y) * .96);
      const diagonal = (1 - x) * .72 + (1 - y) * .68;
      const arrival = (radius * .66 + diagonal * .34) * 1.25 + .08;
      const hold = strength * clamp((.806 - arrival) / .45, 0, 1);
      if (!hold) continue;
      const wash = ctx.createLinearGradient(.98, .99, .93, y);
      const tone = (fraction: number) => {
        const value = Math.round(255 * hold * fraction);
        return `rgb(${value},${value},${value})`;
      };
      wash.addColorStop(0, '#000');
      wash.addColorStop(.32, tone(.035));
      wash.addColorStop(.72, tone(.46));
      wash.addColorStop(1, tone(1));
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, 1, 1);
    }
    ctx.restore();
  }

  /**
   * Renders the clean un-highlighted ruled next sheet seen underneath a burning corner.
   * Only one is ever on screen. Retire it when the underlying leaf changes.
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
    const layout = this.getLayout(page, w, h, viewportWidth, viewportHeight);
    if (this.under?.layout === layout) return this.under.color;
    release(this.under?.color);

    const canvas = createOffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const basePaper = getPaperBaseCanvas();
      ctx.drawImage(basePaper, 0, 0, w, h);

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

    const color = pageTexture(canvas);
    color.anisotropy = getAnisotropy(qualityTier);
    this.under = { layout, color };
    return color;
  }

  /**
   * Renders the clean outgoing page snapshot (highlighted ink, ruled paper, protection mask)
   * used on `turningOutMesh` so page turns sweep seamlessly with zero texture pop.
   */
  public renderOutgoingSheet(
    page: LyricPage,
    trackTime: number,
    widthPx: number,
    heightPx: number,
    viewportWidth: number,
    viewportHeight: number,
    qualityTier: QualityTier
  ): { colorTexture: THREE.CanvasTexture; protectTexture: THREE.CanvasTexture } {
    const w = Math.max(256, Math.round(widthPx));
    const h = Math.max(256, Math.round(heightPx));
    const layout = this.getLayout(page, w, h, viewportWidth, viewportHeight);
    if (!this.outgoingProtect) {
      this.outgoingProtect = new THREE.CanvasTexture(createOffscreenCanvas(PROTECT_SIZE, PROTECT_SIZE));
      this.outgoingProtect.generateMipmaps = false;
      this.outgoingProtect.minFilter = THREE.LinearFilter;
    }
    this.drawProtectMask(this.outgoingProtect.image.getContext('2d')!, layout, trackTime);
    this.outgoingProtect.needsUpdate = true;
    if (this.outgoing?.layout !== layout) {
      // A direct jump can require a verso the listener has never seen.
      release(this.outgoing?.color);
      const color = this.stationery(page, layout, qualityTier);
      const ctx = color.image.getContext('2d')!;
      for (let i = 0; i < layout.visualLines.length; i++) this.inkLine(ctx, layout, i);
      this.outgoing = { layout, color };
    }
    return { colorTexture: this.outgoing.color, protectTexture: this.outgoingProtect };
  }

  public getColorTexture(): THREE.CanvasTexture {
    return this.active!.color;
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
    this.invalidate();
    this.protectTexture.dispose();
    this.impression.dispose();
    this.outgoingProtect?.dispose();
    clearPaperGrainCaches();
  }
}
