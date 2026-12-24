/**
 * PageTextureRenderer
 *
 * Renders synchronized textures for the active journal sheet and next under-sheet:
 * 1. `colorTexture` (THREE.CanvasTexture, SRGBColorSpace, flipY=true):
 *    warm cotton paper grain → gutter shadow → shallow blue-gray ruled lines →
 *    embossed opening ghost loops → embossed "I'm sorry" pressure marks →
 *    optional split-screen hairline rule → optional capillary ink-bled teardrop stain →
 *    multiplied chisel-tip highlighter buffer → crisp handwritten ink.
 * 2. `protectTexture` (THREE.CanvasTexture, NoColorSpace, 256×256, flipY=true):
 *    encodes text protection (1.0 = protected from burn) for active & upcoming lines
 *    until >= 1.2s (soft hold to 1.35s, gentle fade through 1.65s) after each line ends.
 * 3. `renderUnderSheet(...)`:
 *    renders the clean un-highlighted ruled next sheet seen peeking through a burning corner.
 */

import * as THREE from 'three';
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
  getPaperToothMask,
  hash2D,
  mulberry32,
  PAPER_PALETTE,
} from './PaperGrain';
import {
  clearHighlighterBuffers,
  computeHighlighterDrying,
  computeWordSweepProgress,
  paintHighlighterLayer,
  type HighlighterStrokeLine,
} from './Highlighter';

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

function estimateDisplayedPageWidthCss(viewportWidth: number, viewportHeight: number): number {
  const vw = Math.max(300, viewportWidth);
  const vh = Math.max(400, viewportHeight || 844);
  if (vw <= 500) {
    // Portrait phone: journal sheet spans ~88% of viewport width
    return vw * 0.88;
  }
  if (vw <= 900) {
    return Math.min(vw * 0.82, vh * 0.78);
  }
  return Math.min(vw * 0.56, vh * 0.82);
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
 * Draws the subtle hairline vertical split-screen rule softly centered on the page.
 */
function drawSplitScreenHairline(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  alpha: number
): void {
  if (alpha <= 0.01) return;
  const x = width * 0.505;
  const scale = width / 1024;
  ctx.save();
  const grad = ctx.createLinearGradient(x, height * 0.06, x, height * 0.94);
  grad.addColorStop(0, 'rgba(32, 44, 52, 0)');
  grad.addColorStop(0.18, `rgba(32, 44, 52, ${(alpha * 0.42).toFixed(3)})`);
  grad.addColorStop(0.5, `rgba(32, 44, 52, ${(alpha * 0.55).toFixed(3)})`);
  grad.addColorStop(0.82, `rgba(32, 44, 52, ${(alpha * 0.42).toFixed(3)})`);
  grad.addColorStop(1, 'rgba(32, 44, 52, 0)');
  ctx.strokeStyle = grad;
  ctx.lineWidth = Math.max(0.8, 1.15 * scale);
  ctx.beginPath();
  ctx.moveTo(x, height * 0.06);
  ctx.lineTo(x, height * 0.94);
  ctx.stroke();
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
    this.layoutCache.clear();
    this.underSheetCache.clear();
    this.lastRenderKey = '';
  }

  private getEffectiveFontsFailed(override?: boolean): boolean {
    return Boolean(override || this.forceFallback || this.fontsFailed);
  }

  private getPageCacheKey(page: LyricPage): string {
    return `${page.trackId}:p${page.pageIndex}:${page.layoutStyle}:${page.burnSeed}`;
  }

  /**
   * Computes and caches exact word-wrapped layout and ruled baselines for a page.
   * Enforces minimum readable target (~18–22 CSS px) on portrait mobile (<= 500px wide)
   * and NEVER shrinks an entire page of text to fit.
   */
  public getLayout(
    page: LyricPage,
    widthPx: number,
    heightPx: number,
    viewportWidth: number,
    viewportHeight = 844,
    fontsFailedOverride?: boolean
  ): PageLayout {
    const fontsFailed = this.getEffectiveFontsFailed(fontsFailedOverride);
    const pageKey = this.getPageCacheKey(page);
    const key = `${pageKey}:${widthPx}x${heightPx}:vw${Math.round(viewportWidth)}:vh${Math.round(viewportHeight)}:f${fontsFailed ? 1 : 0}`;

    const cached = this.layoutCache.get(key);
    if (cached) return cached;

    const displayedPageW = estimateDisplayedPageWidthCss(viewportWidth, viewportHeight);
    const pxPerCssPx = widthPx / Math.max(200, displayedPageW);

    const isMobile = viewportWidth <= 500;

    // Target CSS px size per layout style (strictly honoring 18..22+ CSS px on portrait mobile!)
    let targetCssPx: number;
    switch (page.layoutStyle) {
      case 'cover-align':
        targetCssPx = isMobile ? 22 : 34;
        break;
      case 'sparse-final':
        targetCssPx = isMobile ? 21.5 : 30;
        break;
      case 'spoken-close':
        targetCssPx = isMobile ? 19.5 : 26;
        break;
      case 'spaced':
        targetCssPx = isMobile ? 19.5 : 26;
        break;
      default:
        targetCssPx = isMobile ? 19 : 25.5;
        break;
    }

    // Clamp to keep handwriting unmistakably legible on phones
    if (isMobile) {
      targetCssPx = clamp(targetCssPx, 18.5, 23);
    } else {
      targetCssPx = clamp(targetCssPx, 18, 36);
    }

    // Account for Kalam slightly larger x-height than Caveat
    const fontSize = Math.round(targetCssPx * pxPerCssPx);
    const headingFontSize = Math.round(fontSize * 1.18);

    // Margins: leave room for the bound petrol-teal spine (~8.5% left) and right breathing room
    const baseMarginLeft = widthPx * 0.092;
    const baseMarginRight = widthPx * 0.925;
    const replyShift = widthPx * 0.11;

    const baseLinePitch =
      page.layoutStyle === 'spaced'
        ? fontSize * 1.62
        : page.layoutStyle === 'cover-align'
          ? fontSize * 1.5
          : page.layoutStyle === 'sparse-final'
            ? fontSize * 1.72
            : page.layoutStyle === 'spoken-close'
              ? fontSize * 1.52
              : fontSize * 1.42;

    const lineSpacing = Math.max(fontSize * 1.28, baseLinePitch * clamp(page.spacingMultiplier || 1, 0.9, 1.85));

    const ctx = this.measureCtx;
    const visualLines: VisualLineLayout[] = [];
    const nonBlankLines = page.lines.filter((l) => !l.isBlank && l.text.trim().length > 0);

    // Measure wrapped lines first so we can vertically balance the sheet gracefully
    interface DraftSubLine {
      line: LyricLine;
      subLineIndex: number;
      words: VisualWordSpan[];
      width: number;
      leftX: number;
      fontSpec: ReturnType<typeof getFontSpec>;
      fontSize: number;
      start_s: number;
      end_s: number;
    }

    const drafts: DraftSubLine[] = [];

    for (let li = 0; li < page.lines.length; li++) {
      const line = page.lines[li];
      if (line.isBlank || line.words.length === 0) {
        if (nonBlankLines.length > 0 && li > 0 && li < page.lines.length - 1) {
          // Stanza break marker — keep small breathing room in draft stream
          drafts.push({
            line,
            subLineIndex: 0,
            words: [],
            width: 0,
            leftX: baseMarginLeft,
            fontSpec: getFontSpec(line.voice, fontsFailed),
            fontSize,
            start_s: line.start_s,
            end_s: line.end_s,
          });
        }
        continue;
      }

      const fontSpec = getFontSpec(line.voice, fontsFailed, false);
      const effectiveFontSize =
        line.voice === 'male'
          ? Math.max(isMobile ? Math.round(18 * pxPerCssPx) : 0, Math.round(fontSize * 0.91))
          : fontSize;
      ctx.font = `${fontSpec.weight} ${effectiveFontSize}px ${fontSpec.cssFamily}`;

      const leftX =
        line.marginStyle === 'reply'
          ? baseMarginLeft + replyShift
          : line.marginStyle === 'centered-whisper'
            ? baseMarginLeft + widthPx * 0.05
            : baseMarginLeft;
      const maxLineWidth = Math.max(widthPx * 0.35, baseMarginRight - leftX);

      const spaceAdvance = ctx.measureText(' ').width * (line.voice === 'male' ? 1.05 : 1.0);

      let currentWords: VisualWordSpan[] = [];
      let cursorX = 0;
      let subIdx = 0;

      const flushSubLine = () => {
        if (currentWords.length === 0) return;
        const totalW = Math.max(0, currentWords[currentWords.length - 1].x + currentWords[currentWords.length - 1].width);
        const startS = currentWords[0].word.start_s;
        const endS = currentWords[currentWords.length - 1].word.end_s;
        const lineLeft =
          line.marginStyle === 'centered-whisper'
            ? clamp(leftX + (maxLineWidth - totalW) * 0.45, baseMarginLeft, baseMarginRight - totalW)
            : leftX;

        drafts.push({
          line,
          subLineIndex: subIdx,
          words: currentWords,
          width: totalW,
          leftX: lineLeft,
          fontSpec,
          fontSize: effectiveFontSize,
          start_s: startS,
          end_s: endS,
        });
        subIdx++;
        currentWords = [];
        cursorX = 0;
      };

      for (let wi = 0; wi < line.words.length; wi++) {
        const w = line.words[wi];
        const tight = w.cueTag === 'run-together';
        const measured = ctx.measureText(w.text).width * (tight ? 0.91 : 1.0);
        const gap =
          currentWords.length === 0
            ? 0
            : tight
              ? spaceAdvance * 0.38
              : spaceAdvance;

        if (currentWords.length > 0 && cursorX + gap + measured > maxLineWidth) {
          flushSubLine();
        }

        const xPos = currentWords.length === 0 ? 0 : cursorX + gap;
        const seedBase = (page.burnSeed * 131 + line.lineIndex * 37 + wi * 17) >>> 0;
        const jitter = (hash2D(wi, line.lineIndex, seedBase) - 0.5) * (effectiveFontSize * 0.032);
        const tilt = (hash2D(line.lineIndex, wi, seedBase + 13) - 0.5) * 0.015;

        currentWords.push({
          word: w,
          x: xPos,
          width: measured,
          height: effectiveFontSize,
          baselineJitter: jitter,
          tiltRad: tilt,
          tightSpacing: tight,
        });
        cursorX = xPos + measured;
      }

      flushSubLine();
    }

    // Compute total vertical stack height and place cleanly on the sheet
    const headingReserve = page.heading ? headingFontSize * 2.15 : 0;
    let totalUnits = 0;
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      totalUnits += d.words.length === 0 ? 0.62 : Math.max(0.95, d.line.spacingMultiplier || 1);
    }

    const blockHeight = Math.max(lineSpacing, (totalUnits - 0.2) * lineSpacing) + headingReserve;
    const minTop = heightPx * 0.13;
    const maxTop = heightPx * 0.32;

    let startY: number;
    if (page.layoutStyle === 'sparse-final') {
      // Minimal lines placed cleanly in generous center-lower-mid space of an almost-blank sheet
      startY = clamp(heightPx * 0.54 - blockHeight * 0.25, heightPx * 0.36, heightPx * 0.66);
    } else if (page.layoutStyle === 'cover-align') {
      startY = clamp(heightPx * 0.44 - blockHeight * 0.35, heightPx * 0.28, heightPx * 0.54);
    } else {
      startY = clamp((heightPx - blockHeight) * 0.44 + lineSpacing * 0.65, minTop + headingReserve, maxTop + headingReserve);
    }

    // Ensure final line leaves generous lower margin if room allows
    const bottomRoomLimit = heightPx * 0.9;
    if (startY + blockHeight - headingReserve > bottomRoomLimit) {
      startY = Math.max(minTop + headingReserve * 0.7, bottomRoomLimit - (blockHeight - headingReserve));
    }

    const headingBaselineY = startY - headingReserve * 0.78;
    const headingX = baseMarginLeft;

    let cursorY = startY;
    const baselinesY: number[] = [];

    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      if (d.words.length === 0) {
        cursorY += lineSpacing * 0.56;
        continue;
      }

      const baselineY = cursorY;
      baselinesY.push(baselineY);

      const lineSeed = (Math.floor(page.burnSeed * 1000) + d.line.lineIndex * 101 + d.subLineIndex * 313) >>> 0;

      // Convert word X offsets to full page coordinates
      const absWords: VisualWordSpan[] = d.words.map((w) => ({
        ...w,
        x: d.leftX + w.x,
      }));

      visualLines.push({
        lineKey: `${pageKey}:L${d.line.lineIndex}:S${d.subLineIndex}`,
        lineIndex: d.line.lineIndex,
        subLineIndex: d.subLineIndex,
        voice: d.line.voice,
        marginStyle: d.line.marginStyle,
        x: d.leftX,
        baselineY,
        width: d.width,
        fontSize: d.fontSize,
        fontFamily: d.fontSpec.cssFamily,
        fontWeight: d.fontSpec.weight,
        start_s: d.start_s,
        end_s: d.end_s,
        words: absWords,
        isBlank: false,
        preserveLine: Boolean(d.line.preserveLine),
        seed: lineSeed,
      });

      const stepMult =
        d.subLineIndex > 0 ? 1.0 : Math.max(0.95, Math.min(1.5, d.line.spacingMultiplier || 1));
      cursorY += lineSpacing * stepMult;
    }

    let minRenderedFontSize = fontSize;
    for (let i = 0; i < drafts.length; i++) {
      if (drafts[i].words.length > 0) {
        minRenderedFontSize = Math.min(minRenderedFontSize, drafts[i].fontSize);
      }
    }
    const effectiveMinLyricCssPx = minRenderedFontSize / pxPerCssPx;

    const layout: PageLayout = {
      pageKey,
      widthPx,
      heightPx,
      viewportWidth,
      fontSize,
      headingFontSize,
      headingText: page.heading,
      headingX,
      headingBaselineY,
      lineSpacing,
      marginLeft: baseMarginLeft,
      marginRight: baseMarginRight,
      visualLines,
      baselinesY,
      minLyricCssPx: effectiveMinLyricCssPx,
      fontsFailed,
    };

    // Keep layout cache bounded (LRU-like eviction)
    if (this.layoutCache.size > 16) {
      const oldest = this.layoutCache.keys().next().value;
      if (oldest !== undefined) this.layoutCache.delete(oldest);
    }
    this.layoutCache.set(key, layout);
    return layout;
  }

  /**
   * Builds a fine quantization key so Three.js only re-uploads the canvas texture
   * when highlighter progress, drying state, cue intensities, or active page actually change.
   */
  private buildDirtyKey(
    layout: PageLayout,
    trackTime: number,
    cueState: CueState,
    qualityTier: QualityTier
  ): string {
    const parts: string[] = [
      layout.pageKey,
      `${layout.widthPx}x${layout.heightPx}`,
      `vw${Math.round(layout.viewportWidth)}`,
      qualityTier,
      `f${layout.fontsFailed ? 1 : 0}`,
      `eo${roundQ(cueState.embossOpeningAmount).toFixed(2)}`,
      `ea${roundQ(cueState.embossApologyAmount).toFixed(2)}`,
      `ss${roundQ(cueState.splitScreenLineAlpha).toFixed(2)}`,
      `td${roundQ(cueState.teardropAlpha).toFixed(2)}`,
      `hc${cueState.hesitateCallActive ? 1 : 0}`,
      `sg${cueState.spacebarGapActive ? 1 : 0}`,
      `mv${cueState.isMaleVoiceSection ? 1 : 0}`,
    ];

    for (let i = 0; i < layout.visualLines.length; i++) {
      const vl = layout.visualLines[i];
      const dryQ = Math.round(computeHighlighterDrying(trackTime, vl.end_s, false).dryT * 28);
      const protectOn = trackTime < vl.end_s + 1.35 ? 2 : trackTime < vl.end_s + 1.65 ? 1 : 0;

      // Quantize active word sweep finely (1/120) so sweeps stay silky without redundant draws
      let activeWordCode = '0';
      if (trackTime >= vl.start_s - 0.05 && trackTime <= vl.end_s + 0.15) {
        const wCodes: string[] = [];
        for (let wi = 0; wi < vl.words.length; wi++) {
          const w = vl.words[wi].word;
          const p = computeWordSweepProgress(w, trackTime, cueState.hesitateCallActive).progress;
          wCodes.push(Math.round(p * 120).toString(36));
        }
        activeWordCode = wCodes.join('.');
      } else if (trackTime > vl.end_s + 0.15) {
        activeWordCode = 'F';
      }

      parts.push(`${i}:${activeWordCode}:${dryQ}:${protectOn}`);
    }

    return parts.join('|');
  }

  /**
   * Renders the synchronized `colorTexture` and `protectTexture` for the active sheet.
   * Automatically skips redrawing if nothing visually changed.
   */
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

    const dirtyKey = this.buildDirtyKey(layout, trackTime, cueState, qualityTier);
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

    this.drawPageColor(this.colorCtx, layout, page, trackTime, cueState);
    this.drawProtectMask(this.protectCtx, layout, trackTime);

    this.colorTexture.needsUpdate = true;
    this.protectTexture.needsUpdate = true;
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

  /**
   * Layers the authentic physical journal sheet:
   * 1. Warm handmade cotton/linen paper grain
   * 2. Shallow blue-gray ruled lines aligned with actual baselines
   * 3. Faint embossed opening indentations
   * 4. Embossed "I'm sorry" pressure marks
   * 5. Optional vertical split-screen hairline rule
   * 6. Optional capillary ink-bled teardrop stain
   * 7. Multiplied chisel-tip highlighter buffer (STRICTLY BEFORE ink!)
   * 8. Crisp handwritten ink with subtle per-word organic micro-variation
   */
  private drawPageColor(
    ctx: CanvasRenderingContext2D,
    layout: PageLayout,
    page: LyricPage,
    trackTime: number,
    cueState: CueState
  ): void {
    const { widthPx: w, heightPx: h } = layout;

    // 1. Cached warm handmade cotton/linen paper base
    const basePaper = getPaperBaseCanvas(w, h, page.burnSeed);
    ctx.drawImage(basePaper, 0, 0, w, h);

    // 2. Shallow blue-gray ruled lines aligned directly beneath handwriting baselines
    drawRuledLines(ctx, {
      width: w,
      height: h,
      baselinesY: layout.baselinesY,
      lineSpacing: layout.lineSpacing,
      seed: page.burnSeed,
      alpha: 0.31,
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

    // 5. Hairline vertical split-screen rule
    if (cueState.splitScreenLineAlpha > 0.01) {
      drawSplitScreenHairline(ctx, w, h, cueState.splitScreenLineAlpha);
    }

    // 6. Capillary ink-bled teardrop stain (inspired by Dear-Anyone.jpg & I-Wrote-You-Here-Instead.jpg)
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

    // 7. Translucent multiplied chisel-tip highlighter layer (BEFORE black ink!)
    const strokeLines: HighlighterStrokeLine[] = layout.visualLines.map((vl) => ({
      lineKey: vl.lineKey,
      seed: vl.seed,
      x: vl.x,
      baselineY: vl.baselineY,
      fontSize: vl.fontSize,
      width: vl.width,
      start_s: vl.start_s,
      end_s: vl.end_s,
      ribbonTopOffset: vl.fontSize * (vl.voice === 'male' ? 0.58 : 0.52),
      ribbonBottomOffset: vl.fontSize * (vl.voice === 'male' ? 0.16 : 0.2),
      words: vl.words.map((ws) => ({
        word: ws.word,
        x: ws.x,
        width: ws.width,
        progress: 0,
        elapsedAfterEnd: trackTime - ws.word.end_s,
      })),
    }));

    const toothCanvas = getPaperToothMask(w, h);
    paintHighlighterLayer(ctx, w, h, strokeLines, toothCanvas, {
      trackTime,
      hesitateCallActive: cueState.hesitateCallActive,
      spacebarGapActive: cueState.spacebarGapActive,
    });

    // 8. Optional script heading for first sheet of a track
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

    // 9. Crisp handwritten dark charcoal ink ON TOP of the multiplied highlighter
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
      const basePaper = getPaperBaseCanvas(w, h, page.burnSeed + 1.37);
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
    const cacheKey = `out:${pageKey}:${w}x${h}:vw${Math.round(viewportWidth)}:${qualityTier}:${this.fontsFailed ? 'fb' : 'ok'}`;

    const cached = this.underSheetCache.get(cacheKey);
    if (cached) {
      this.underSheetCache.delete(cacheKey);
      this.underSheetCache.set(cacheKey, cached);
      return { colorTexture: cached, protectTexture: this.protectTexture };
    }

    const canvas = createOffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const basePaper = getPaperBaseCanvas(w, h, page.burnSeed);
      ctx.drawImage(basePaper, 0, 0, w, h);

      const layout = this.getLayout(page, w, h, viewportWidth, viewportHeight);
      drawRuledLines(ctx, {
        width: w,
        height: h,
        baselinesY: layout.baselinesY,
        lineSpacing: layout.lineSpacing,
        seed: page.burnSeed,
        alpha: 0.31,
      });

      if (cueState.embossOpeningAmount > 0.01) {
        drawEmbossedOpeningLoops(ctx, w, h, cueState.embossOpeningAmount, page.burnSeed);
      }

      // Draw settled final highlighter strokes at end of outgoing page
      const settledTime = Math.max(trackTime, page.displayEnd_s);
      const tooth = getPaperToothMask(w, h);
      const strokeLines: HighlighterStrokeLine[] = layout.visualLines.map((vl) => ({
        lineKey: vl.lineKey,
        seed: vl.seed,
        x: vl.x,
        baselineY: vl.baselineY,
        fontSize: vl.fontSize,
        width: vl.width,
        start_s: vl.start_s,
        end_s: vl.end_s,
        ribbonTopOffset: vl.fontSize * (vl.voice === 'male' ? 0.58 : 0.52),
        ribbonBottomOffset: vl.fontSize * (vl.voice === 'male' ? 0.16 : 0.2),
        words: vl.words.map((ws) => ({
          word: ws.word,
          x: ws.x,
          width: ws.width,
          progress: 1,
          elapsedAfterEnd: Math.max(0, settledTime - ws.word.end_s),
        })),
      }));
      paintHighlighterLayer(ctx, w, h, strokeLines, tooth, {
        trackTime: settledTime,
        hesitateCallActive: false,
        spacebarGapActive: false,
      });

      // Heading if page 0
      if (layout.headingText) {
        const headingFont = getFontSpec(page.voice, this.fontsFailed, true);
        ctx.save();
        ctx.font = `${headingFont.weight} ${layout.headingFontSize}px ${headingFont.cssFamily}`;
        ctx.fillStyle = PAPER_PALETTE.inkFemale;
        ctx.globalAlpha = 0.88;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(layout.headingText, layout.headingX, layout.headingBaselineY);
        ctx.restore();
      }

      // Crisp dark handwritten ink
      for (const vl of layout.visualLines) {
        if (vl.isBlank || vl.words.length === 0) continue;
        ctx.save();
        ctx.font = `${vl.fontWeight} ${vl.fontSize}px ${vl.fontFamily}`;
        ctx.fillStyle = vl.voice === 'male' ? '#192028' : '#15191d';
        ctx.textBaseline = 'alphabetic';
        for (const vw of vl.words) {
          ctx.save();
          ctx.translate(vl.x + vw.x, vl.baselineY + vw.baselineJitter);
          ctx.rotate(vw.tiltRad);
          ctx.fillText(vw.word.text, 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }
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

    return { colorTexture: tex, protectTexture: this.protectTexture };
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
    clearHighlighterBuffers();
    clearPaperGrainCaches();
    this.lastRenderKey = '';
    this.lastLayout = null;
  }
}
