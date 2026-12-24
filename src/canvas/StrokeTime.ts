import { DataTexture, LinearFilter, RedFormat } from 'three';
import type { PageLayout } from './PageTextureRenderer';

/**
 * Pen travel within each letter's measured ink box. Each pair is a point
 * on a 0…9 grid, starting at the top left. A space lifts the pen for the
 * dot, crossbar or return. These describe stroke order, never letter shape.
 * The contours, kerning and joins still come from the actual writing hand.
 */
const guides: Record<string, string> = {
  a: '70201204274968637061755889', b: '0852301104382916659342645878',
  c: '9170210407296886', d: '66331707292953689170675998',
  e: '07356292301104275896', f: '9260412729785545 136495',
  g: '7130100325356471706648290958', h: '095230210408347270547898',
  i: '056447385897 6170', j: '64737269390718 8190',
  k: '0843200209 937343267899', l: '06428160210207194896',
  m: '0511200934304945526962718897', n: '15200109266471566998',
  o: '7130110529498571507493', p: '13223019084553707184457836',
  q: '613010032635737067696958', r: '1623310953627192',
  s: '827031152666584909', t: '706436285998 146395',
  u: '1220260948637055287986', v: '01142838829096', w: '11200933485962788990',
  x: '0125378996 913508', y: '1023063362706748290918', z: '14307284264683575909',
  A: '0816607389 1575', B: '3009 03207092743445859929', C: '9260310407296895',
  D: '3109 03208095894919', E: '82201214353616073989', F: '4009 012090 2574',
  G: '07183965829071545075787454', H: '2009 9069 0594', I: '0280 5139 1978',
  J: '209083691908', K: '3009 90153689', L: '136190613509598896',
  M: '092036719089', N: '09207890', O: '804011042759958240',
  P: '4009 132070927514', Q: '704011042759958240 5789', R: '3009 0230709275243589',
  S: '92603012257678491907', T: '01108092 603508', U: '200729599590',
  V: '0114396091', W: '100939467990', X: '012589 9009', Y: '1105276990371907',
  Z: '01809305093989', '?': '04308093754647 3949', '!': '8017 1829',
  "'": '9009', ',': '803809', '.': '2487',
};

const side = 36;
const stamps = new Map<string, Float32Array>();

/** Nearest point along a written path, cached once per letter across both songs. */
function stamp(letter: string) {
  const cached = stamps.get(letter);
  if (cached) return cached;
  const shape = guides[letter] ?? '034588';
  const paths = [];
  let distance = 0;
  for (const path of shape.split(' ')) {
    for (let i = 2; i < path.length; i += 2) {
      const x = Number(path[i - 2]), y = Number(path[i - 1]);
      const dx = Number(path[i]) - x, dy = Number(path[i + 1]) - y;
      const len = Math.sqrt(dx * dx + dy * dy) || .01;
      paths.push({ x, y, dx, dy, len, start: distance });
      distance += len;
    }
    distance += 1.35;
  }
  const result = new Float32Array(side * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    let best = Infinity, time = 0;
    for (const s of paths) {
      const a = x * 9 / (side - 1) - s.x, b = y * 9 / (side - 1) - s.y;
      const t = Math.max(0, Math.min(1, (a * s.dx + b * s.dy) / (s.len * s.len)));
      const order = (s.start + t * s.len) / (distance - 1.35);
      const d = (a - t * s.dx) ** 2 + (b - t * s.dy) ** 2 + order * .32;
      if (d < best) { best = d; time = order; }
    }
    const u = x / (side - 1), v = y / (side - 1);
    // A long descender can fold back into the adjacent glyph's box.
    // Follow the downstroke below the line before returning up the loop.
    if (letter === 'y') {
      const tail = (v - .44) / .56;
      time = v <= .44
        ? .04 + .40 * Math.min(1, u / .88) + .065 * v
        : .46 + .42 * tail + .08 * Math.max(0, .76 - .47 * tail - u);
    } else if (letter === 't') {
      const stem = .545 - .108 * v;
      time = Math.abs(u - stem) < .18 || v < .266 || v > .69
        ? .63 * v : .69 + .29 * u;
    }
    result[y * side + x] = time;
  }
  stamps.set(letter, result);
  return result;
}

/**
 * One byte per texel stores the nib's time relative to the horizontal
 * advance, in em. Reuse the page across frames and during reverse seeks.
 */
export class StrokeTime {
  private readonly size = 1024;
  private readonly bytes = new Uint8Array(this.size ** 2);
  readonly texture = new DataTexture(this.bytes, this.size, this.size, RedFormat);
  private layout?: PageLayout;
  private sx = 1;
  private sy = 1;

  constructor() {
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
  }

  begin(layout: PageLayout) {
    if (layout === this.layout) return false;
    this.layout = layout;
    this.sx = this.size / layout.widthPx;
    this.sy = this.size / layout.heightPx;
    this.bytes.fill(128);
    this.texture.needsUpdate = true;
    return !layout.fontsFailed && !layout.writingSlope;
  }

  letter(ctx: CanvasRenderingContext2D, letter: string, glyph: TextMetrics,
    localX: number, start: number, advance: number, em: number) {
    const m = ctx.getTransform();
    const det = m.a * m.d - m.b * m.c;
    const width = glyph.actualBoundingBoxRight + glyph.actualBoundingBoxLeft;
    const height = glyph.actualBoundingBoxAscent + glyph.actualBoundingBoxDescent;
    if (!width || !height || det < .01) return;
    const left = localX - glyph.actualBoundingBoxLeft;
    const top = -glyph.actualBoundingBoxAscent;
    const cx = left + width * .5, cy = top + height * .5;
    const px = m.a * cx + m.c * cy + m.e, py = m.b * cx + m.d * cy + m.f;
    const dx = (Math.abs(m.a * width) + Math.abs(m.c * height)) * .5 + em * .034;
    const dy = (Math.abs(m.b * width) + Math.abs(m.d * height)) * .5 + em * .034;
    const x0 = Math.max(0, Math.floor((px - dx) * this.sx));
    const x1 = Math.min(this.size, Math.ceil((px + dx) * this.sx));
    const y0 = Math.max(0, Math.floor((py - dy) * this.sy));
    const y1 = Math.min(this.size, Math.ceil((py + dy) * this.sy));
    const map = stamp(letter);
    const n = side - 1;
    for (let y = y0; y < y1; ++y) {
      const yRel = (y + .5) / this.sy - m.f;
      const base = (this.size - 1 - y) * this.size;
      for (let x = x0; x < x1; ++x) {
        const paperX = (x + .5) / this.sx;
        const xRel = paperX - m.e;
        const u = (m.d * xRel - m.c * yRel) / det - left;
        const v = (m.a * yRel - m.b * xRel) / det - top;
        if (u < -.035 * em || u > width + .035 * em || v < -.035 * em || v > height + .035 * em) continue;
        // Preserve the actual ink of overhanging loops in the last letter.
        // Only unassigned paper should inherit the timing of side bearings.
        if (this.bytes[base + x] !== 128 && (u < 0 || v < 0 || v > height || u > width)) continue;
        const sx = Math.min(n, Math.max(0, Math.round(u * n / width)));
        const sy = Math.min(n, Math.max(0, Math.round(v * n / height)));
        const at = start + advance * map[sy * side + sx];
        this.bytes[base + x] = Math.max(1, Math.min(255, Math.round(128 + 116 * (at - paperX) / em)));
      }
    }
  }
}
