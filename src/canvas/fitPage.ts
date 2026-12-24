import { handwriting } from './handwriting';
import type { PageLayout, VisualLineLayout, VisualWordSpan } from './PageTextureRenderer';
import type { LyricLine, LyricPage, VoiceKind } from '../types';

type Font = { cssFamily: string; weight: number };
type GetFont = (voice: VoiceKind, failed: boolean, heading?: boolean) => Font;

interface Row {
  line: LyricLine;
  font: Font;
  size: number;
  width: number;
  indent: number;
  drift: number;
  index: number;
  words: VisualWordSpan[];
}

/** Wrap by actual glyph advances, choosing balanced pairs over a single-word orphan. */
function wrap(
  ctx: CanvasRenderingContext2D, line: LyricLine, font: Font, size: number, width: number,
  hand: ReturnType<typeof handwriting>, fallback: boolean,
) {
  ctx.font = font.weight + ' ' + size + 'px ' + font.cssFamily;
  const words = line.words.map((word, i) => {
    const pen = hand.words[i];
    const style = fallback ? { ...pen, stretch: 1, skew: 0, scaleY: 1, offset: 0, tilt: 0 } : pen;
    return {
      word, x: 0, pen: style,
      width: ctx.measureText(word.text).width * style.stretch,
    };
  });
  const gap = (i: number) => size * words[i].pen.gap;
  const rows: Row[] = [];
  const hanging = size * 0.73;
  let start = 0;
  while (start < words.length) {
    const indent = start === 0 ? 0 : hanging;
    let end = start;
    let advance = 0;
    while (end < words.length) {
      const next = advance + (end === start ? 0 : gap(end)) + words[end].width;
      if (next + indent > width && end > start) break;
      advance = next;
      end++;
    }
    const remainder = words.slice(end).reduce((n, w, i) => n + w.width + (i ? gap(i + end) : 0), 0);
    if (remainder > 0 && remainder + hanging < width) {
      let tail = remainder;
      while (end > start + 1) {
        const addition = words[end - 1].width + gap(end);
        const head = advance - words[end - 1].width - gap(end - 1);
        if (tail + hanging + addition > width || head < (tail + addition) * 0.81) break;
        advance = head;
        tail += addition;
        end--;
      }
    }
    let x = 0;
    for (let i = start; i < end; i++) {
      if (i !== start) x += gap(i);
      words[i].x = x;
      x += words[i].width;
    }
    rows.push({ line, font, size, width: x, indent, drift: size * hand.indent,
      index: rows.length, words: words.slice(start, end) });
    start = end;
  }
  return rows;
}

export function fitPage(
  ctx: CanvasRenderingContext2D, page: LyricPage, pageKey: string,
  widthPx: number, heightPx: number, cssWidth: number,
  fontsFailed: boolean, getFont: GetFont,
): PageLayout {
  const w = widthPx, h = heightPx;
  const pixels = w / cssWidth;
  const reply = page.voice === 'male';
  const keepsake = page.trackId === 'track2' && page.displayEnd_s >= 155.8;
  const scorching = page.trackId === 'track1' && page.displayEnd_s > 155.2 && page.start_s < 189;
  const reprise = page.layoutStyle === 'cover-align';
  const closing = page.layoutStyle === 'sparse-final' || (page.layoutStyle === 'spoken-close' && page.lines.length < 3);
  const compact = cssWidth < 510;
  const marginLeft = w * (compact ? 0.092 : 0.11);
  const marginRight = w * (compact ? 0.948 : 0.926);
  const room = marginRight - marginLeft;
  const upper = h * (compact || page.lines.length >= 6 ? 0.115 : 0.137);
  const lower = h * (keepsake ? (h / w < 0.85 ? 0.666 : 0.683) : scorching ? 0.69 : 0.878);
  const lines = page.lines.filter(l => l.words.length).map(line => ({
    line, hand: handwriting(line), font: getFont(line.voice, fontsFailed, reprise),
  }));
  const maxWidth = room - (reply ? 0.025 * w : 0);
  const target = Math.max(22 * pixels, w * (reprise ? 0.139 : closing ? 0.065 : 0.049));
  const goal = Math.min(target, w * (reprise ? 0.14 : 0.085));
  const title = getFont('female', fontsFailed, true);
  const titleSize = Math.max(w * 0.061, goal * 1.17);
  ctx.font = title.weight + ' ' + titleSize + 'px ' + title.cssFamily;
  const titleAdvance = page.heading ? ctx.measureText(page.heading).width : 0;
  const headingFontSize = Math.floor(titleSize * Math.min(1, maxWidth / Math.max(1, titleAdvance)));
  const headingReserve = page.heading ? 1.47 * headingFontSize : 0;
  const roomHeight = lower - upper - headingReserve;
  const pitch = Math.min(2.14, (reply ? 1.43 : 1.57) * page.spacingMultiplier);
  let fontSize = Math.round(goal);
  let rows: Row[] = [];
  let lineSpacing = 0;
  let blockHeight = 0;
  // Fitting is bounded, even with a browser font substitute or a 200% zoom.
  while (fontSize > 0) {
    rows = lines.flatMap(({ line, hand, font }) => {
      const size = Math.round(fontSize * (fontsFailed ? 1 : hand.size));
      return wrap(ctx, line, font, size, maxWidth, hand, fontsFailed);
    });
    const ideal = fontSize * pitch;
    // Leave space for the tall capitals and descending loops of her cursive.
    const lineBox = fontSize * (reprise ? 1.1 : 1.36);
    const spacingLimit = (roomHeight - lineBox) / Math.max(1, rows.length - 1);
    lineSpacing = Math.min(ideal, Math.max(fontSize * (reply ? 1.27 : 1.49), spacingLimit));
    blockHeight = lineBox + (rows.length - 1) * lineSpacing;
    if (blockHeight <= roomHeight && rows.every(r => r.width + r.indent <= maxWidth + 1)) break;
    fontSize -= Math.max(1, Math.round(fontSize * 0.02));
  }

  const longest = Math.max(0, ...rows.map(r => r.width + r.indent));
  const slack = room - longest;
  const textX = marginLeft + slack * (reprise || closing ? 0.50 : reply ? 0.63 : 0.30);
  const bias = keepsake ? 0.53 : closing ? 0.5 : reprise ? .461 : 0.43;
  const top = upper + (roomHeight - blockHeight) * bias;
  const headingX = marginLeft + Math.max(0, Math.min(textX - marginLeft, room - titleAdvance * headingFontSize / titleSize));
  const headingBaselineY = top + 0.81 * headingFontSize;
  // Her script has deep loops. His long, tilted capitals need more headroom.
  const inkBias = fontsFailed ? .68 : reply ? .735 : .53;
  const visualLines: VisualLineLayout[] = rows.map((r, i) => {
    const { line, words } = r;
    const x = Math.max(marginLeft, Math.min(marginRight - r.width, textX + r.indent + r.drift));
    const baselineY = top + headingReserve + i * lineSpacing + fontSize * 0.80;
    const seed = (page.burnSeed * 1000 + line.lineIndex * 101 + r.index * 313) >>> 0;
    return {
      lineKey: pageKey + ':L' + line.lineIndex + ':S' + r.index,
      lineIndex: line.lineIndex, subLineIndex: r.index,
      voice: line.voice, marginStyle: line.marginStyle,
      x, baselineY, width: r.width,
      inkRise: lineSpacing * inkBias, inkDrop: lineSpacing * (1 - inkBias),
      fontSize: r.size, fontFamily: r.font.cssFamily, fontWeight: r.font.weight,
      start_s: words[0].word.start_s, end_s: words[words.length - 1].word.end_s,
      words: words.map(word => ({ ...word, x: word.x + x })),
      isBlank: false, preserveLine: Boolean(line.preserveLine), seed,
    };
  });
  return {
    pageKey, widthPx, heightPx, viewportWidth: cssWidth, fontSize,
    writingSlope: reprise && rows.length === 1 ? .223 : 0,
    headingText: page.heading, headingFontSize, headingBaselineY, headingX,
    lineSpacing, inkBias, marginLeft, marginRight, visualLines, fontsFailed,
    minLyricCssPx: Math.min(fontSize, ...rows.map(row => row.size)) / pixels,
    baselinesY: visualLines.map(line => line.baselineY + line.fontSize * 0.08),
  };
}
