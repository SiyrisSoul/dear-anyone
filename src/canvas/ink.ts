import type { VisualLineLayout, VisualWordSpan } from './PageTextureRenderer';
import type { StrokeTime } from './StrokeTime';
import { hands } from './handwriting';
import { hash2D } from './PaperGrain';

type Context = CanvasRenderingContext2D;

/** Keep tall strokes within the band that reveals this row. Measure the
 * actual tilted outline and rein in only an overlong reach, never the advance. */
function fitStroke(ctx: Context, glyph: TextMetrics, top: number, bottom: number) {
  const m = ctx.getTransform();
  const left = -glyph.actualBoundingBoxLeft * m.b;
  const right = glyph.actualBoundingBoxRight * m.b;
  const rise = glyph.actualBoundingBoxAscent * m.d - Math.min(left, right);
  const drop = glyph.actualBoundingBoxDescent * m.d + Math.max(left, right);
  const factor = Math.min(1, (m.f - top) / Math.max(1, rise), (bottom - m.f) / Math.max(1, drop));
  if (factor < 1) ctx.setTransform(m.a, m.b * factor, m.c, m.d * factor, m.e, m.f);
}

/** The outermost ink travels a little farther along the fibres than the nib. */
function layInk(ctx: Context, text: string, em: number, pressure: number, nib: number): void {
  ctx.lineWidth = em * (.024 + .018 * pressure);
  ctx.globalAlpha = .086 + .075 * pressure;
  ctx.strokeText(text, 0, 0);
  ctx.lineWidth = em * (nib + .016 * pressure);
  ctx.globalAlpha = .52 + .32 * pressure;
  ctx.strokeText(text, 0, 0);
  ctx.globalAlpha = .83 + .16 * pressure;
  ctx.fillText(text, 0, 0);
}

/**
 * His printed letters have separate pen lifts, so each can lean, lift off
 * the rule and swell independently. Keep the advance of the shaped word,
 * including any kerning, as the outside limit for both ink and marker.
 */
function printLetters(ctx: Context, {pen, width, x: start}: VisualWordSpan, em: number, top: number, bottom: number, travel?: StrokeTime) {
  const letters = Array.from(pen.text);
  const glyphs = letters.map(char => ctx.measureText(char));
  const fit = width / (pen.stretch * Math.max(1, glyphs.reduce((sum, g) => sum + g.width, 0)));
  let x = 0;
  for (let i = 0; i < letters.length; i++) {
    const signed = (axis: number) => hash2D(i, axis, pen.seed) * 2 - 1;
    const wobble = pen.unsteady;
    const lift = wobble * signed(9);
    const lean = wobble * signed(10);
    const reach = wobble * signed(11);
    ctx.save();
    ctx.translate(x, em * lift * .018);
    ctx.transform(fit * (1 + .065 * reach), .047 * lift, .13 * lean, 1 + .098 * reach, 0, 0);
    fitStroke(ctx, glyphs[i], top, bottom);
    const pressure = Math.min(1, pen.pressure + .15 * signed(12) + (i === 0 ? .06 : 0));
    travel?.letter(ctx, letters[i], glyphs[i], 0, start + x * pen.stretch, fit * glyphs[i].width * pen.stretch, em);
    layInk(ctx, letters[i], em, Math.max(.09, pressure), .016);
    ctx.restore();
    x += fit * glyphs[i].width;
  }
}

export function writeLine(ctx: Context, line: VisualLineLayout, fallback: boolean, travel?: StrokeTime): void {
  const {fontSize: em, voice, baselineY} = line;
  const baseline = ctx.getTransform().f + baselineY;
  const margin = em * .031 + .65;
  const top = baseline - line.inkRise + margin;
  const bottom = baseline + line.inkDrop - margin;
  ctx.font = line.fontWeight + ' ' + em + 'px ' + line.fontFamily;
  ctx.fillStyle = ctx.strokeStyle = hands[voice].color;
  for (const span of line.words) {
    const {pen, x} = span;
    ctx.save();
    ctx.translate(x, baselineY + pen.offset * em);
    ctx.rotate(pen.tilt);
    ctx.transform(pen.stretch, 0, Math.tan(pen.skew) * pen.scaleY, pen.scaleY, 0, 0);
    if (voice !== 'whisper-cover' && (voice !== 'male' || fallback)) {
      fitStroke(ctx, ctx.measureText(pen.text), top, bottom);
    }
    if (fallback || voice === 'whisper-cover') {
      ctx.globalAlpha = voice === 'whisper-cover' ? .90 : .95;
      ctx.fillText(pen.text, 0, 0);
    } else if (voice === 'male') {
      printLetters(ctx, span, em, top, bottom, travel);
    } else {
      // Her continuous downstrokes collect pigment as they meet the rule.
      // Preserve the font's cursive joins, even through paired letters.
      const dip = ctx.createLinearGradient(0, -.76 * em, .12 * em, .21 * em);
      dip.addColorStop(0, '#273c48');
      dip.addColorStop(.65, hands[voice].color);
      dip.addColorStop(1, '#142338');
      ctx.fillStyle = dip;
      if (travel) {
        let position = 0;
        for (let i = 0; i < pen.text.length; i++) {
          const after = ctx.measureText(pen.text.slice(0, i + 1)).width;
          travel.letter(ctx, pen.text[i], ctx.measureText(pen.text[i]), position,
            x + position * pen.stretch, (after - position) * pen.stretch, em);
          position = after;
        }
      }
      layInk(ctx, pen.text, em, pen.pressure, .005);
    }
    ctx.restore();
  }
}
