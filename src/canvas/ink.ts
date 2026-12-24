import type { VisualLineLayout, VisualWordSpan } from './PageTextureRenderer';
import type { StrokeTime } from './StrokeTime';
import { hands, penFamily } from './handwriting';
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

// The two inscriptions are written more slowly than a lyric. Her grip eases
// on “Instead”. The second title leans into the request on “Specific”.
type Gesture = readonly [pressure: number, rise: number, slope: number, lean: number, width: number, space: number];
const inscription: Record<string, Gesture> = {
  I:         [.66,  .004, -.032, -.042, .82,  0],
  Wrote:     [.57,  .036, -.016,  .044, .98, .66],
  You:       [.78,  .046,  .026, -.052, 1.03, .72],
  Here:      [.54,  .005, -.023,  .063, 1.01, .84],
  Instead:   [.38, -.011,  .009,  .018, .98, .86],
  Tell:      [.68, -.007, -.036, -.015, .99,  0],
  Me:        [.48,  .029,  .019,  .079, .95, .59],
  Something: [.39,  .009, -.013,  .045, .97, .79],
  Specific:  [.74,  .040, -.026, -.079, 1.04, .90],
};

/** Hold the original title width and baseline. Keep the cursive joins
 * within each word and let the hand reset at each lift of the nib. */
export function writeHeading(ctx: Context, heading: string, em: number, fallback: boolean) {
  const target = ctx.measureText(heading).width;
  const space = ctx.measureText(' ').width;
  const initial = ctx.measureText('I').width;
  if (!fallback) ctx.font = '400 ' + em + 'px ' + penFamily('whisper-cover', true);
  // The custom initial is wider than the script face. Only tuck the n if
  // the browser actually loaded that wider glyph.
  const extra = Math.max(0, ctx.measureText('I').width - initial);
  let advance = 0;
  const strokes = heading.split(' ').map((text, i) => {
    const [pressure, rise, slope, lean, width, gap] = inscription[text] ?? [.5, 0, 0, 0, 1, 1];
    const tuck = text.startsWith('I') && text.length > 1 ? .53 * extra : 0;
    const span = ctx.measureText(text).width - tuck;
    if (i) advance += space * (fallback ? 1 : gap);
    const x = advance;
    advance += span * width;
    return { text, x, span, pressure, rise, slope, lean, width, tuck };
  });

  ctx.scale(target / Math.max(1, advance), 1);
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const {text, x, span, pressure, rise, slope, lean, width, tuck} of strokes) {
    ctx.save();
    ctx.translate(x + span * width / 2, -rise * em);
    ctx.rotate(slope);
    ctx.transform(width, 0, lean, .93 + .14 * pressure, 0, 0);
    ctx.translate(-span / 2, 0);
    const wash = ctx.createLinearGradient(0, -.51 * em, span, .29 * em);
    wash.addColorStop(0, '#192637');
    wash.addColorStop(.23 + .24 * pressure, '#293b45');
    wash.addColorStop(.72, hands.female.color);
    wash.addColorStop(1, '#2a3c49');
    ctx.fillStyle = ctx.strokeStyle = wash;
    if (tuck) {
      layInk(ctx, 'I', em, pressure + .11, .001);
      ctx.translate(ctx.measureText('I').width - tuck, 0);
      layInk(ctx, text.slice(1), em, pressure, .001);
    } else if (!fallback && text.endsWith('ll')) {
      // A slightly quicker second upstroke as the nib leaves “Tell”.
      layInk(ctx, text.slice(0, -1), em, pressure, .001);
      ctx.translate(span - ctx.measureText('l').width, em * .009);
      ctx.transform(1, 0, -.054, .932, 0, 0);
      layInk(ctx, 'l', em, pressure - .16, .001);
    } else {
      layInk(ctx, text, em, pressure, .001);
    }
    ctx.restore();
  }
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
