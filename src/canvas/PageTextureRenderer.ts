/** Cached paper and ink, with independent low-resolution burn protection.
 * Moving marker strokes are composited in the page shader in linear light.
 */

import * as THREE from 'three';
import { fitPage } from './fitPage';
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

const FONT_FALLBACK_STACK = `'Segoe Print', 'Bradley Hand', Georgia, serif`;
const PROTECT_SIZE = 256;

export interface VisualWordSpan {
  word: PrintedWord;
  x: number;
  width: number;
  height: number;
  /** Subtle deterministic human baseline drift & tilt */
  baselineJitter: number;
  tiltRad: number;
  /** Extra letter spacing override (used for 'run-together') */
  tightSpacing: boolean;
}

export interface VisualLineLayout {
  lineKey: string;
  lineIndex: number;
  subLineIndex: number;
  voice: VoiceKind;
  marginStyle: LyricLine['marginStyle'];
  x: number;
  baselineY: number;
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
  headingText?: string;
  headingX: number;
  headingBaselineY: number;
  lineSpacing: number;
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

function getFontSpec(voice: VoiceKind, fontsFailed: boolean, isHeading = false): {
  family: string;
  weight: number;
  cssFamily: string;
} {
  if (fontsFailed) {
    return {
      family: 'fallback',
      weight: isHeading ? 600 : voice === 'male' ? 500 : 600,
      cssFamily: FONT_FALLBACK_STACK,
    };
  }
  if (isHeading) {
    return {
      family: 'Marck Script',
      weight: 400,
      cssFamily: `'Marck Script', ${FONT_FALLBACK_STACK}`,
    };
  }
  if (voice === 'male') {
    return {
      family: 'Kalam',
      weight: 400,
      cssFamily: `'Kalam', ${FONT_FALLBACK_STACK}`,
    };
  }
  return {
    family: 'Caveat',
    weight: 600,
    cssFamily: `'Caveat', ${FONT_FALLBACK_STACK}`,
  };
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

/** Draw a faint rounded rectangle path (Safari-safe helper). */
function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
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
  ctx.font = `600 ${Math.round(52 * scale)}px 'Caveat', ${FONT_FALLBACK_STACK}`;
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

/**
 * Draws a subtle capillary ink-bled teardrop stain near lower-right/center,
 * echoing the iconic liquid drops & lightning-veined ink bleed in Dear-Anyone.jpg
 * and I-Wrote-You-Here-Instead.jpg.
 */
function drawTeardropStain(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number,
  seed: number,
  anchor?: { x: number; y: number }
): void {
  if (alpha <= 0.01) return;
  const scale = width / 1024;
  const rng = mulberry32((Math.floor(seed * 419) ^ 0x9b3e11) >>> 0);

  const dropX = anchor ? anchor.x : width * 0.68;
  const dropY = anchor ? anchor.y : height * 0.61;
  const dropR = 14 * scale;

  ctx.save();

  // 1. Feathered blue-black capillary lightning veins bleeding into cotton fibers
  const branchCount = 4;
  for (let b = 0; b < branchCount; b++) {
    let bx = dropX - (rng() * 4) * scale;
    let by = dropY + dropR * 0.72;
    let angle = Math.PI * 0.66 + (b - 1.5) * 0.24 + (rng() - 0.5) * 0.14;
    const steps = 11 + Math.floor(rng() * 7);
    const stepLen = (11 + rng() * 9) * scale;

    for (let s = 0; s < steps; s++) {
      const fade = 1 - s / steps;
      const nx = bx + Math.cos(angle) * stepLen;
      const ny = by + Math.sin(angle) * stepLen;

      // Soft outer water bloom
      ctx.strokeStyle = `rgba(42, 74, 92, ${(alpha * fade * 0.12).toFixed(3)})`;
      ctx.lineWidth = (2.8 + fade * 4.5) * scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      // Inner crisp capillary filament
      ctx.strokeStyle = `rgba(26, 48, 64, ${(alpha * fade * 0.34).toFixed(3)})`;
      ctx.lineWidth = (0.55 + fade * 1.15) * scale;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      // Delicate side fork
      if (s > 1 && rng() > 0.56) {
        const fAngle = angle + (rng() > 0.5 ? 1 : -1) * (0.45 + rng() * 0.45);
        const fLen = stepLen * (1.2 + rng() * 1.4);
        ctx.strokeStyle = `rgba(34, 62, 80, ${(alpha * fade * 0.2).toFixed(3)})`;
        ctx.lineWidth = (0.45 + fade * 0.6) * scale;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(fAngle) * fLen, by + Math.sin(fAngle) * fLen);
        ctx.stroke();
      }

      bx = nx;
      by = ny;
      angle += (rng() - 0.5) * 0.46;
    }
  }

  // 2. Damp darkened water halo soaked around the drop
  const haloGrad = ctx.createRadialGradient(dropX, dropY + 2 * scale, dropR * 0.2, dropX, dropY + 2 * scale, dropR * 2.5);
  haloGrad.addColorStop(0, `rgba(98, 78, 48, ${(alpha * 0.28).toFixed(3)})`);
  haloGrad.addColorStop(0.55, `rgba(116, 94, 58, ${(alpha * 0.14).toFixed(3)})`);
  haloGrad.addColorStop(1, 'rgba(116, 94, 58, 0)');
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(dropX, dropY + 2 * scale, dropR * 2.5, 0, Math.PI * 2);
  ctx.fill();

  // 3. Soft shadow cast by the glossy rounded teardrop (lit from upper-right)
  ctx.fillStyle = `rgba(48, 36, 20, ${(alpha * 0.26).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(dropX - 2.6 * scale, dropY + 4.4 * scale, dropR * 0.68, dropR * 0.92, -0.18, 0, Math.PI * 2);
  ctx.fill();

  // 4. Translucent teardrop shape
  ctx.beginPath();
  ctx.moveTo(dropX + 1.5 * scale, dropY - dropR * 1.45);
  ctx.bezierCurveTo(
    dropX + dropR * 0.95,
    dropY - dropR * 0.2,
    dropX + dropR * 1.05,
    dropY + dropR * 1.08,
    dropX,
    dropY + dropR * 1.1
  );
  ctx.bezierCurveTo(
    dropX - dropR * 0.95,
    dropY + dropR * 1.08,
    dropX - dropR * 0.85,
    dropY - dropR * 0.1,
    dropX + 1.5 * scale,
    dropY - dropR * 1.45
  );
  ctx.closePath();

  const bodyGrad = ctx.createRadialGradient(
    dropX + dropR * 0.25,
    dropY - dropR * 0.25,
    dropR * 0.1,
    dropX,
    dropY + dropR * 0.2,
    dropR * 1.25
  );
  bodyGrad.addColorStop(0, `rgba(255, 248, 232, ${(alpha * 0.34).toFixed(3)})`);
  bodyGrad.addColorStop(0.55, `rgba(205, 190, 152, ${(alpha * 0.12).toFixed(3)})`);
  bodyGrad.addColorStop(1, `rgba(42, 62, 74, ${(alpha * 0.36).toFixed(3)})`);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  ctx.strokeStyle = `rgba(46, 56, 62, ${(alpha * 0.35).toFixed(3)})`;
  ctx.lineWidth = Math.max(0.7, 1.0 * scale);
  ctx.stroke();

  // Upper-right specular catch-light glint
  ctx.fillStyle = `rgba(255, 250, 236, ${(alpha * 0.68).toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(dropX + dropR * 0.28, dropY - dropR * 0.15, dropR * 0.16, dropR * 0.34, 0.35, 0, Math.PI * 2);
  ctx.fill();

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

    this.colorTexture = new THREE.CanvasTexture(this.colorCanvas);
    this.colorTexture.colorSpace = THREE.SRGBColorSpace;
    this.colorTexture.flipY = true;
    this.colorTexture.minFilter = THREE.LinearMipmapLinearFilter;
    this.colorTexture.magFilter = THREE.LinearFilter;
    this.colorTexture.generateMipmaps = true;
    this.colorTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.colorTexture.wrapT = THREE.ClampToEdgeWrapping;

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

    const loadTask = (async () => {
      try {
        const requests = [
          document.fonts.load(`600 48px 'Caveat'`),
          document.fonts.load(`400 44px 'Kalam'`),
          document.fonts.load(`400 52px 'Marck Script'`),
        ];
        await Promise.allSettled(requests);
        await document.fonts.ready;

        const hasCaveat = document.fonts.check(`600 48px 'Caveat'`);
        const hasKalam = document.fonts.check(`400 44px 'Kalam'`);
        if (!hasCaveat && !hasKalam) {
          this.fontsFailed = true;
          return false;
        }
        // Clear layout cache so first render after font load uses true font metrics
        this.layoutCache.clear();
        this.lastRenderKey = '';
        return true;
      } catch {
        this.fontsFailed = true;
        return false;
      }
    })();

    const timeoutTask = new Promise<boolean>((resolve) => {
      window.setTimeout(() => {
        if (!this.fontsFailed && typeof document !== 'undefined' && 'fonts' in document) {
          const ready =
            document.fonts.check(`600 48px 'Caveat'`) ||
            document.fonts.check(`400 44px 'Kalam'`);
          if (!ready) {
            this.fontsFailed = true;
            this.layoutCache.clear();
            this.lastRenderKey = '';
          }
          resolve(ready);
          return;
        }
        resolve(!this.fontsFailed);
      }, timeoutMs);
    });

    this.fontLoadPromise = Promise.race([loadTask, timeoutTask]);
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
      roundQ(cue.teardropAlpha, 0.015),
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
      Math.round(clamp((l.end_s + 1.65 - trackTime) / 0.30, 0, 1) * 18)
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
      this.colorTexture = new THREE.CanvasTexture(this.colorCanvas);
      this.colorTexture.colorSpace = THREE.SRGBColorSpace;
      this.colorTexture.flipY = true;
      this.colorTexture.minFilter = THREE.LinearMipmapLinearFilter;
      this.colorTexture.magFilter = THREE.LinearFilter;
      this.colorTexture.generateMipmaps = true;
      this.colorTexture.wrapS = THREE.ClampToEdgeWrapping;
      this.colorTexture.wrapT = THREE.ClampToEdgeWrapping;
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

    // Capillary ink-bled teardrop stain (inspired by Dear-Anyone.jpg & I-Wrote-You-Here-Instead.jpg)
    if (cueState.teardropAlpha > 0.01) {
      let anchor: { x: number; y: number } | undefined;
      if (layout.visualLines.length > 0) {
        const refLine = layout.visualLines[Math.min(layout.visualLines.length - 1, Math.floor(layout.visualLines.length * 0.55))];
        anchor = {
          x: clamp(refLine.x + refLine.width * 0.68, w * 0.35, w * 0.8),
          y: clamp(refLine.baselineY + layout.fontSize * 0.38, h * 0.35, h * 0.78),
        };
      }
      drawTeardropStain(ctx, w, h, cueState.teardropAlpha, page.burnSeed, anchor);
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

    // Separate handwriting and ink pressure for each voice.
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (let i = 0; i < layout.visualLines.length; i++) {
      const vl = layout.visualLines[i];
      ctx.font = `${vl.fontWeight} ${vl.fontSize}px ${vl.fontFamily}`;

      const isMale = vl.voice === 'male';
      const inkColor = isMale ? PAPER_PALETTE.inkMale : PAPER_PALETTE.inkFemale;
      const baseAlpha = vl.voice === 'whisper-cover' ? 0.86 : isMale ? 0.96 : 0.93;

      for (let wi = 0; wi < vl.words.length; wi++) {
        const ws = vl.words[wi];
        const isFinalLove = ws.word.cueTag === 'final-love-you';

        ctx.save();
        ctx.translate(ws.x, vl.baselineY + ws.baselineJitter);
        if (Math.abs(ws.tiltRad) > 0.001) {
          ctx.rotate(ws.tiltRad);
        }

        // Subtle dry fountain-pen edge bleed halo for extra physical realism
        ctx.fillStyle = inkColor;
        ctx.globalAlpha = isFinalLove ? 0.98 : baseAlpha;

        if (ws.tightSpacing) {
          ctx.scale(0.91, 1);
        }

        ctx.fillText(ws.word.text, 0, 0);

        // Give his Track 2 Kalam reply slightly firmer pen pressure (echoing a second hand!)
        if (isMale || isFinalLove) {
          ctx.strokeStyle = inkColor;
          ctx.lineWidth = Math.max(0.35, vl.fontSize * (isFinalLove ? 0.011 : 0.008));
          ctx.globalAlpha = isFinalLove ? 0.34 : 0.24;
          ctx.strokeText(ws.word.text, 0, 0);
        }

        ctx.restore();
      }
    }

    ctx.restore();
  }

  /**
   * Encodes text burn-protection mask (256×256, NoColorSpace, flipY=true).
   * White (1.0) = protected from burn. Every line with trackTime < line.end_s + 1.35
   * is painted with a soft padded white rounded rectangle, fading gently to 0 by +1.65s.
   */
  private drawProtectMask(
    ctx: CanvasRenderingContext2D,
    layout: PageLayout,
    trackTime: number
  ): void {
    const sx = PROTECT_SIZE / layout.widthPx;
    const sy = PROTECT_SIZE / layout.heightPx;

    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, PROTECT_SIZE, PROTECT_SIZE);

    for (let i = 0; i < layout.visualLines.length; i++) {
      const vl = layout.visualLines[i];
      const holdUntil = vl.end_s + 1.35;
      const fadeEnd = vl.end_s + 1.65;
      if (trackTime >= fadeEnd) continue;

      const strength =
        trackTime < holdUntil
          ? 1.0
          : clamp(1 - (trackTime - holdUntil) / (fadeEnd - holdUntil), 0, 1);

      const padX = Math.max(24, vl.fontSize * 0.65) * sx;
      const padTop = vl.fontSize * 0.92 * sy;
      const padBot = vl.fontSize * 0.48 * sy;

      const rx = clamp(vl.x * sx - padX, 0, PROTECT_SIZE);
      const ry = clamp(vl.baselineY * sy - padTop, 0, PROTECT_SIZE);
      const rw = clamp(vl.width * sx + padX * 2, 0, PROTECT_SIZE - rx);
      const rh = clamp(padTop + padBot, 0, PROTECT_SIZE - ry);

      ctx.save();
      ctx.globalAlpha = strength;
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#ffffff';
      traceRoundedRect(ctx, rx, ry, rw, rh, 6);
      ctx.fill();
      ctx.restore();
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
