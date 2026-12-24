/**
 * Deterministic chisel-tip highlighter painter.
 *
 * Draws translucent lemon-gold marker strokes onto a separate offscreen pigment
 * buffer, then composites onto the paper grain using globalCompositeOperation = 'multiply'
 * BEFORE black ink is rendered.
 *
 * Features:
 * - Continuous single stroke per wrapped visual line (clean lift/restart at breaks)
 * - Slanted ~22° chisel-tip edges at stroke start and active tip
 * - Seeded organic top/bottom edge contour
 * - Subtle longitudinal nib bristle streaks
 * - Pooled pigment caps at start, lift, and hesitation points
 * - Paper-tooth dry-brush skips & tiny cotton-fiber cutouts
 * - Luminous wet lemon-gold (#ebd218) drying over ~5s to antique gold (#d4be68)
 * - Special cues: hesitate-call (pause & pool bead) and spacebar-gap (dry tooth skip)
 */

import type { PrintedWord } from '../types';
import { createOffscreenCanvas, mulberry32, PAPER_RGB, valueNoise2D } from './PaperGrain';

export interface HighlighterWordSpan {
  word: PrintedWord;
  x: number;
  width: number;
  /** Sweep progress 0..1 computed for this word at current trackTime */
  progress: number;
  /** Drying time elapsed since word ended (negative while still active) */
  elapsedAfterEnd: number;
}

export interface HighlighterStrokeLine {
  lineKey: string;
  seed: number;
  /** Left edge of the visual wrapped line */
  x: number;
  /** Baseline Y of the handwriting */
  baselineY: number;
  /** Nominal visual font size in px */
  fontSize: number;
  /** Full rendered width of this visual sub-line */
  width: number;
  /** Start/end timestamps covering this visual sub-line */
  start_s: number;
  end_s: number;
  words: HighlighterWordSpan[];
  /** Extra padding above/below baseline for chisel ribbon height */
  ribbonTopOffset?: number;
  ribbonBottomOffset?: number;
}

export interface HighlighterRenderOptions {
  trackTime: number;
  hesitateCallActive: boolean;
  spacebarGapActive: boolean;
  /** Reduced motion disables rapid micro-shimmer/overshoot */
  reducedMotion?: boolean;
}

export interface HighlighterDryingState {
  r: number;
  g: number;
  b: number;
  hex: string;
  alpha: number;
  /** 0 = freshly wet, 1 = fully dried */
  dryT: number;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function toHex2(v: number): string {
  return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
}

/**
 * Computes wet-to-dry highlighter color & opacity curve.
 * - [start_s, end_s + 0.6]: luminous wet lemon-gold (#ebd218, alpha ~0.82)
 * - [end_s + 0.6, end_s + 5.5]: smoothly dries to muted antique gold (#d4be68, alpha ~0.48)
 * - preserveHighlight words retain slightly richer warm gold (~0.72 alpha).
 */
export function computeHighlighterDrying(
  trackTime: number,
  end_s: number,
  preserveHighlight = false
): HighlighterDryingState {
  const dryT = smoothstep(0.6, 5.5, trackTime - end_s);

  const [wR, wG, wB] = PAPER_RGB.highlighterWet;
  const [dR, dG, dB] = preserveHighlight
    ? PAPER_RGB.highlighterPreserve
    : PAPER_RGB.highlighterDry;

  const r = lerp(wR, dR, dryT);
  const g = lerp(wG, dG, dryT);
  const b = lerp(wB, dB, dryT);
  const targetAlpha = preserveHighlight ? 0.72 : 0.48;
  const alpha = lerp(0.82, targetAlpha, dryT);

  return {
    r,
    g,
    b,
    hex: `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`,
    alpha,
    dryT,
  };
}

/**
 * Computes a word's marker sweep progress [0, 1] at `trackTime`,
 * including Track 1's `hesitate-call` mid-word pause.
 */
export function computeWordSweepProgress(
  word: PrintedWord,
  trackTime: number,
  hesitateCallActive: boolean
): { progress: number; isHesitating: boolean; hesitationRatio: number } {
  const dur = Math.max(0.08, word.end_s - word.start_s);
  const raw = clamp01((trackTime - word.start_s) / dur);

  if (word.cueTag === 'hesitate-call') {
    // Pause gently around 45% across "call" while nib pools a small darker bead.
    if (hesitateCallActive || (raw > 0.36 && raw < 0.74)) {
      if (raw < 0.42) {
        return { progress: lerp(0, 0.45, raw / 0.42), isHesitating: false, hesitationRatio: 0 };
      }
      if (raw < 0.72) {
        const dwell = (raw - 0.42) / 0.3;
        return {
          progress: 0.45 + dwell * 0.035,
          isHesitating: true,
          hesitationRatio: Math.sin(dwell * Math.PI),
        };
      }
      const finish = (raw - 0.72) / 0.28;
      const eased = 1 - Math.pow(1 - finish, 2.2);
      return {
        progress: lerp(0.485, 1, eased),
        isHesitating: false,
        hesitationRatio: 0.18 * (1 - finish),
      };
    }
  }

  // Slight natural hand-swipe ease-out without feeling mechanical
  const eased = raw === 0 || raw === 1 ? raw : raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
  return { progress: eased, isHesitating: false, hesitationRatio: 0 };
}

/** Reusable offscreen pigment buffer so we never allocate a canvas per frame. */
let cachedPigmentCanvas: HTMLCanvasElement | null = null;
let cachedScratchLineCanvas: HTMLCanvasElement | null = null;

function ensureBuffer(
  existing: HTMLCanvasElement | null,
  width: number,
  height: number
): HTMLCanvasElement {
  if (existing && existing.width === width && existing.height === height) {
    return existing;
  }
  return createOffscreenCanvas(width, height);
}

/**
 * Helper to build a single crooked chisel-tip marker ribbon polygon between xStart and xEnd.
 * Uses ~22° slanted chisel edges at both start and tip.
 */
function traceChiselRibbon(
  ctx: CanvasRenderingContext2D,
  xStart: number,
  xEnd: number,
  yTopBase: number,
  yBotBase: number,
  slantOffset: number,
  seed: number,
  stepPx: number
): void {
  const span = Math.max(2, xEnd - xStart);
  const segments = Math.max(3, Math.ceil(span / stepPx));
  const noiseAmp = Math.max(0.8, (yBotBase - yTopBase) * 0.068);

  // Subtle natural drift so the stroke feels hand-drawn, not ruler-straight
  const driftSlope = (valueNoise2D(1.3, 2.7, seed + 5) - 0.5) * (yBotBase - yTopBase) * 0.04;

  const topPoints: Array<[number, number]> = [];
  const botPoints: Array<[number, number]> = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = xStart + span * t;
    const centerDrift = driftSlope * (t - 0.5);
    const nTop = (valueNoise2D(x * 0.032, 0.7, seed + 17) - 0.5) * 2 * noiseAmp;
    const nBot = (valueNoise2D(x * 0.029, 4.3, seed + 41) - 0.5) * 2 * noiseAmp;
    // Fine edge tooth ripple
    const toothTop = (valueNoise2D(x * 0.14, 1.1, seed + 83) - 0.5) * noiseAmp * 0.42;
    const toothBot = (valueNoise2D(x * 0.14, 2.9, seed + 97) - 0.5) * noiseAmp * 0.42;

    topPoints.push([x + slantOffset * 0.5, yTopBase + centerDrift + nTop + toothTop]);
    botPoints.push([x - slantOffset * 0.5, yBotBase + centerDrift + nBot + toothBot]);
  }

  ctx.beginPath();
  ctx.moveTo(topPoints[0][0], topPoints[0][1]);
  for (let i = 1; i < topPoints.length; i++) {
    ctx.lineTo(topPoints[i][0], topPoints[i][1]);
  }
  for (let i = botPoints.length - 1; i >= 0; i--) {
    ctx.lineTo(botPoints[i][0], botPoints[i][1]);
  }
  ctx.closePath();
}

/**
 * Renders one continuous wrapped visual line stroke onto the scratch canvas,
 * adds bristle streaks, pooled caps, anchor overlap darkening, hesitation bead,
 * spacebar dry-skip gap, and paper-tooth cutouts — then stamps into the master pigment buffer.
 */
function paintSingleLineStroke(
  pigmentCtx: CanvasRenderingContext2D,
  line: HighlighterStrokeLine,
  toothCanvas: HTMLCanvasElement | null,
  options: HighlighterRenderOptions
): void {
  if (line.words.length === 0) return;

  // Determine active sweep endpoint across the whole visual line (continuous stroke!).
  let activeEndX = -1;
  let activeWord: HighlighterWordSpan | null = null;
  let hesitatingAtX = -1;
  let hesitationStrength = 0;

  // Collect spacebar dry-gap intervals if present on this line
  const dryGaps: Array<{ x0: number; x1: number }> = [];

  for (let i = 0; i < line.words.length; i++) {
    const ws = line.words[i];
    const sweep = computeWordSweepProgress(ws.word, options.trackTime, options.hesitateCallActive);
    ws.progress = sweep.progress;
    ws.elapsedAfterEnd = options.trackTime - ws.word.end_s;

    if (sweep.progress > 0.002) {
      const endX = ws.x + ws.width * sweep.progress;
      if (endX > activeEndX) {
        activeEndX = endX;
        activeWord = ws;
      }
      if (sweep.hesitationRatio > 0.05) {
        hesitatingAtX = ws.x + ws.width * 0.46;
        hesitationStrength = Math.max(hesitationStrength, sweep.hesitationRatio);
      }
    }

    if (
      ws.word.cueTag === 'spacebar-gap' &&
      (options.spacebarGapActive || options.trackTime >= ws.word.start_s)
    ) {
      // Narrow authentic dry-tooth skip near the start of "space" / "spacebar"
      const gapStart = ws.x + ws.width * 0.08;
      const gapWidth = Math.max(line.fontSize * 0.16, Math.min(ws.width * 0.24, line.fontSize * 0.34));
      dryGaps.push({ x0: gapStart, x1: gapStart + gapWidth });
    }
  }

  if (activeEndX <= line.x + 1 || !activeWord) return;

  const ribbonTop = line.baselineY - (line.ribbonTopOffset ?? line.fontSize * 0.54);
  const ribbonBot = line.baselineY + (line.ribbonBottomOffset ?? line.fontSize * 0.19);
  const ribbonHeight = Math.max(8, ribbonBot - ribbonTop);
  // 22° chisel slant angle: tan(22°) ≈ 0.404
  const slantOffset = ribbonHeight * 0.404;

  const startPad = Math.max(4, line.fontSize * 0.22);
  const endPad = activeWord === line.words[line.words.length - 1] && activeWord.progress >= 0.99
    ? Math.max(5, line.fontSize * 0.26)
    : Math.max(2, line.fontSize * 0.08);

  const strokeStart = line.x - startPad;
  const strokeEnd = activeEndX + endPad;
  const padMargin = Math.ceil(slantOffset + 12);

  // Scratch region dimensions (bounded to this single line for high speed)
  const localW = Math.max(32, Math.ceil(strokeEnd - strokeStart + padMargin * 2));
  const localH = Math.max(24, Math.ceil(ribbonHeight + 22));
  const originX = Math.floor(strokeStart - padMargin);
  const originY = Math.floor(ribbonTop - 11);

  cachedScratchLineCanvas = ensureBuffer(
    cachedScratchLineCanvas,
    Math.max(cachedScratchLineCanvas?.width ?? 0, localW),
    Math.max(cachedScratchLineCanvas?.height ?? 0, localH)
  );
  const sCtx = cachedScratchLineCanvas.getContext('2d');
  if (!sCtx) return;

  sCtx.save();
  sCtx.clearRect(0, 0, localW, localH);
  sCtx.translate(-originX, -originY);

  const dry = computeHighlighterDrying(options.trackTime, line.end_s, false);
  const rng = mulberry32(line.seed ^ 0x45d9f3b);

  // 1. Primary continuous chisel-tip ribbon fill
  traceChiselRibbon(
    sCtx,
    strokeStart,
    strokeEnd,
    ribbonTop,
    ribbonBot,
    slantOffset,
    line.seed,
    Math.max(6, line.fontSize * 0.24)
  );

  sCtx.fillStyle = `rgba(${Math.round(dry.r)}, ${Math.round(dry.g)}, ${Math.round(dry.b)}, ${dry.alpha.toFixed(3)})`;
  sCtx.fill();

  // Clip interior detail strictly to the chisel ribbon
  sCtx.save();
  sCtx.clip();

  // 2. Subtle longitudinal nib bristle streaks (3-5 translucent bands running along the stroke)
  const streakCount = 4 + Math.floor(rng() * 2);
  for (let i = 0; i < streakCount; i++) {
    const sy = ribbonTop + ribbonHeight * (0.14 + (i + 0.35 * rng()) * (0.76 / streakCount));
    const sw = Math.max(0.8, ribbonHeight * (0.045 + rng() * 0.06));
    const darker = rng() > 0.36;
    sCtx.strokeStyle = darker
      ? `rgba(${Math.round(dry.r * 0.88)}, ${Math.round(dry.g * 0.82)}, ${Math.round(dry.b * 0.52)}, ${(0.1 + rng() * 0.1).toFixed(3)})`
      : `rgba(255, 246, 165, ${(0.08 + rng() * 0.08).toFixed(3)})`;
    sCtx.lineWidth = sw;
    sCtx.beginPath();
    sCtx.moveTo(strokeStart - slantOffset, sy + (rng() - 0.5) * 1.4);
    const midX = (strokeStart + strokeEnd) * 0.5;
    sCtx.quadraticCurveTo(midX, sy + (rng() - 0.5) * 2.2, strokeEnd + slantOffset, sy + (rng() - 0.5) * 1.4);
    sCtx.stroke();
  }

  // 3. Per-word luminous warmth (wet active tip & preserveHighlight anchors stay richer gold)
  for (let i = 0; i < line.words.length; i++) {
    const ws = line.words[i];
    if (ws.progress <= 0.01) continue;

    if (ws.word.preserveHighlight) {
      const pDry = computeHighlighterDrying(options.trackTime, ws.word.end_s, true);
      const wEnd = ws.x + ws.width * ws.progress;
      const g = sCtx.createLinearGradient(ws.x - 4, 0, wEnd + 4, 0);
      g.addColorStop(0, `rgba(${Math.round(pDry.r * 0.94)}, ${Math.round(pDry.g * 0.86)}, ${Math.round(pDry.b * 0.5)}, 0)`);
      g.addColorStop(0.18, `rgba(${Math.round(pDry.r * 0.94)}, ${Math.round(pDry.g * 0.86)}, ${Math.round(pDry.b * 0.5)}, ${(0.22 + 0.14 * pDry.dryT).toFixed(3)})`);
      g.addColorStop(0.82, `rgba(${Math.round(pDry.r * 0.94)}, ${Math.round(pDry.g * 0.86)}, ${Math.round(pDry.b * 0.5)}, ${(0.22 + 0.14 * pDry.dryT).toFixed(3)})`);
      g.addColorStop(1, `rgba(${Math.round(pDry.r * 0.94)}, ${Math.round(pDry.g * 0.86)}, ${Math.round(pDry.b * 0.5)}, 0)`);
      sCtx.fillStyle = g;
      sCtx.fillRect(ws.x - 4, ribbonTop - 4, wEnd - ws.x + 8, ribbonHeight + 8);
    }

    // Wet sheen near the leading edge of an actively sweeping word
    if (ws.elapsedAfterEnd < 0.75) {
      const leadX = ws.x + ws.width * ws.progress;
      const leadW = Math.max(12, line.fontSize * 0.9);
      const leadAlpha = 0.2 * (1 - clamp01((ws.elapsedAfterEnd + 0.1) / 0.85));
      if (leadAlpha > 0.01) {
        const lg = sCtx.createLinearGradient(leadX - leadW, 0, leadX + 6, 0);
        lg.addColorStop(0, 'rgba(242, 218, 22, 0)');
        lg.addColorStop(0.75, `rgba(242, 218, 22, ${leadAlpha.toFixed(3)})`);
        lg.addColorStop(1, `rgba(218, 186, 12, ${(leadAlpha * 1.15).toFixed(3)})`);
        sCtx.fillStyle = lg;
        sCtx.fillRect(leadX - leadW, ribbonTop - 4, leadW + 12, ribbonHeight + 8);
      }
    }
  }

  // 4. Pooled slightly darker pigment caps at stroke entry & lift (and active tip)
  const capW = Math.max(4, line.fontSize * 0.2);
  const startCapGrad = sCtx.createLinearGradient(strokeStart - slantOffset * 0.5, 0, strokeStart + capW, 0);
  startCapGrad.addColorStop(0, `rgba(196, 162, 16, ${(dry.alpha * 0.34).toFixed(3)})`);
  startCapGrad.addColorStop(1, 'rgba(196, 162, 16, 0)');
  sCtx.fillStyle = startCapGrad;
  sCtx.fillRect(strokeStart - slantOffset, ribbonTop - 2, capW + slantOffset, ribbonHeight + 4);

  const endCapGrad = sCtx.createLinearGradient(strokeEnd - capW * 1.1, 0, strokeEnd + slantOffset * 0.6, 0);
  endCapGrad.addColorStop(0, 'rgba(192, 158, 14, 0)');
  endCapGrad.addColorStop(1, `rgba(192, 158, 14, ${(dry.alpha * 0.38).toFixed(3)})`);
  sCtx.fillStyle = endCapGrad;
  sCtx.fillRect(strokeEnd - capW * 1.2, ribbonTop - 2, capW * 1.2 + slantOffset, ribbonHeight + 4);

  // 5. Hesitation pooled bead for Track 1 "call"
  if (hesitatingAtX > strokeStart && hesitatingAtX <= strokeEnd + 2 && hesitationStrength > 0.04) {
    const beadR = ribbonHeight * (0.48 + hesitationStrength * 0.14);
    const beadGrad = sCtx.createRadialGradient(
      hesitatingAtX,
      ribbonTop + ribbonHeight * 0.52,
      beadR * 0.1,
      hesitatingAtX,
      ribbonTop + ribbonHeight * 0.52,
      beadR
    );
    beadGrad.addColorStop(0, `rgba(182, 146, 10, ${(0.34 * hesitationStrength).toFixed(3)})`);
    beadGrad.addColorStop(0.65, `rgba(198, 166, 18, ${(0.18 * hesitationStrength).toFixed(3)})`);
    beadGrad.addColorStop(1, 'rgba(198, 166, 18, 0)');
    sCtx.fillStyle = beadGrad;
    sCtx.beginPath();
    sCtx.arc(hesitatingAtX, ribbonTop + ribbonHeight * 0.52, beadR, 0, Math.PI * 2);
    sCtx.fill();
  }

  // Slight organic darker pigment outline inside bottom/top edges (capillary meniscus drying)
  traceChiselRibbon(
    sCtx,
    strokeStart,
    strokeEnd,
    ribbonTop,
    ribbonBot,
    slantOffset,
    line.seed,
    Math.max(6, line.fontSize * 0.24)
  );
  sCtx.strokeStyle = `rgba(192, 160, 20, ${(dry.alpha * 0.22).toFixed(3)})`;
  sCtx.lineWidth = Math.max(1, ribbonHeight * 0.075);
  sCtx.stroke();

  sCtx.restore(); // end ribbon clip

  // 6. Paper-tooth dry-brush cutouts (destination-out) for authentic fiber skips
  sCtx.globalCompositeOperation = 'destination-out';

  // Edge feather skips along top & bottom edges
  const edgeSkips = Math.max(8, Math.round((strokeEnd - strokeStart) / (line.fontSize * 0.34)));
  for (let i = 0; i < edgeSkips; i++) {
    const ex = strokeStart + rng() * (strokeEnd - strokeStart);
    const onTop = rng() > 0.5;
    const ey = onTop ? ribbonTop + rng() * ribbonHeight * 0.14 : ribbonBot - rng() * ribbonHeight * 0.14;
    const rx = (1.5 + rng() * 5.2) * (line.fontSize / 48);
    const ry = (0.8 + rng() * 2.2) * (line.fontSize / 48);
    sCtx.fillStyle = `rgba(0, 0, 0, ${(0.2 + rng() * 0.48).toFixed(3)})`;
    sCtx.beginPath();
    sCtx.ellipse(ex, ey, rx, ry, (rng() - 0.5) * 0.25, 0, Math.PI * 2);
    sCtx.fill();
  }

  // Interior tiny cotton fiber specks where the marker skipped over raised paper tooth
  const interiorSkips = Math.max(6, Math.round((strokeEnd - strokeStart) / (line.fontSize * 0.55)));
  for (let i = 0; i < interiorSkips; i++) {
    const ix = strokeStart + rng() * (strokeEnd - strokeStart);
    const iy = ribbonTop + ribbonHeight * (0.18 + rng() * 0.64);
    const irx = (0.9 + rng() * 2.6) * (line.fontSize / 48);
    const iry = (0.45 + rng() * 1.1) * (line.fontSize / 48);
    sCtx.fillStyle = `rgba(0, 0, 0, ${(0.09 + rng() * 0.24).toFixed(3)})`;
    sCtx.beginPath();
    sCtx.ellipse(ix, iy, irx, iry, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    sCtx.fill();
  }

  // Subtle tooth texture subtraction if provided
  if (toothCanvas) {
    sCtx.globalAlpha = 0.14;
    const tw = toothCanvas.width;
    const th = toothCanvas.height;
    const sx = ((line.seed * 37) % Math.max(1, tw - localW)) | 0;
    const sy = ((line.seed * 19) % Math.max(1, th - localH)) | 0;
    const cw = Math.min(localW, tw - sx);
    const ch = Math.min(localH, th - sy);
    if (cw > 0 && ch > 0) {
      sCtx.drawImage(toothCanvas, sx, sy, cw, ch, originX, originY, localW, localH);
    }
    sCtx.globalAlpha = 1;
  }

  // 7. Special cue: Track 2 `spacebar-gap` dry skip right before/inside "space"
  for (let i = 0; i < dryGaps.length; i++) {
    const gap = dryGaps[i];
    if (strokeEnd <= gap.x0) continue;
    const gapMid = (gap.x0 + gap.x1) * 0.5;
    const gapW = gap.x1 - gap.x0;
    const gGrad = sCtx.createLinearGradient(gap.x0 - 2, 0, gap.x1 + 2, 0);
    gGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gGrad.addColorStop(0.28, 'rgba(0, 0, 0, 0.88)');
    gGrad.addColorStop(0.72, 'rgba(0, 0, 0, 0.9)');
    gGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = gGrad;
    sCtx.fillRect(gap.x0 - 2, ribbonTop - 4, gapW + 4, ribbonHeight + 8);

    // Leave 2-3 ragged horizontal micro-streaks catching lightly across the dry skip
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.strokeStyle = `rgba(${Math.round(dry.r)}, ${Math.round(dry.g)}, ${Math.round(dry.b)}, ${(dry.alpha * 0.36).toFixed(3)})`;
    sCtx.lineWidth = Math.max(0.7, ribbonHeight * 0.035);
    for (let s = 0; s < 3; s++) {
      const sy = ribbonTop + ribbonHeight * (0.22 + s * 0.27);
      sCtx.beginPath();
      sCtx.moveTo(gap.x0 - 1, sy);
      sCtx.lineTo(gapMid + (s === 1 ? gapW * 0.35 : -gapW * 0.1), sy + (s - 1) * 0.6);
      sCtx.stroke();
    }
    sCtx.globalCompositeOperation = 'destination-out';
  }

  sCtx.restore();

  // Stamp completed line stroke into master pigment buffer
  pigmentCtx.drawImage(
    cachedScratchLineCanvas,
    0,
    0,
    localW,
    localH,
    originX,
    originY,
    localW,
    localH
  );
}

/**
 * Paints all highlighter marker strokes onto a dedicated transparent pigment
 * buffer, then composites that buffer onto `targetCtx` via `multiply`.
 *
 * MUST be called AFTER paper grain & ruled lines, and BEFORE black ink.
 */
export function paintHighlighterLayer(
  targetCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  lines: HighlighterStrokeLine[],
  toothCanvas: HTMLCanvasElement | null,
  options: HighlighterRenderOptions
): boolean {
  if (lines.length === 0) return false;

  // Quick bail if no word has started highlighting yet
  let anyActive = false;
  for (let i = 0; i < lines.length; i++) {
    if (options.trackTime >= lines[i].start_s - 0.02) {
      anyActive = true;
      break;
    }
  }
  if (!anyActive) return false;

  cachedPigmentCanvas = ensureBuffer(cachedPigmentCanvas, width, height);
  const pCtx = cachedPigmentCanvas.getContext('2d');
  if (!pCtx) return false;

  pCtx.clearRect(0, 0, width, height);

  for (let i = 0; i < lines.length; i++) {
    paintSingleLineStroke(pCtx, lines[i], toothCanvas, options);
  }

  // Composite translucent marker pigment onto the textured paper with multiply
  targetCtx.save();
  targetCtx.globalCompositeOperation = 'multiply';
  targetCtx.drawImage(cachedPigmentCanvas, 0, 0, width, height);
  targetCtx.restore();
  return true;
}

export function clearHighlighterBuffers(): void {
  cachedPigmentCanvas = null;
  cachedScratchLineCanvas = null;
}
