import { Vector4 } from 'three';
import type { PrintedWord } from '../types';
import type { PageLayout } from './PageTextureRenderer';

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

/**
 * Computes a word's marker sweep progress [0, 1] at `trackTime`,
 * including Track 1's `hesitate-call` mid-word pause.
 */
export function computeWordSweepProgress(
  word: PrintedWord,
  trackTime: number,
  hesitateCallActive: boolean
): { progress: number; isHesitating: boolean; hesitationRatio: number } {
  const dur = Math.max(.001, word.end_s - word.start_s);
  const raw = trackTime >= word.end_s ? 1 : clamp01((trackTime - word.start_s) / dur);

  if (word.cueTag === 'hesitate-call') {
    // The dwell follows the word even after a calibration offset. The cue
    // adds a small bead of ink without jumping between two sweep curves.
    if (raw < .42) {
      return { progress: .45 * smoothstep(0, .42, raw), isHesitating: false, hesitationRatio: 0 };
    }
    if (raw < .72) {
      const dwell = (raw - .42) / .30;
      return {
        progress: .45 + dwell * .035,
        isHesitating: true,
        hesitationRatio: Math.sin(dwell * Math.PI) * (hesitateCallActive ? 1 : .86),
      };
    }
    return { progress: lerp(.485, 1, smoothstep(.72, 1, raw)), isHesitating: false, hesitationRatio: 0 };
  }

  // Short syllables carry momentum. Ease more gradually into a held note.
  const eased = lerp(raw, smoothstep(0, 1, raw), .27 + .56 * smoothstep(.15, .85, dur));
  return { progress: eased, isHesitating: false, hesitationRatio: 0 };
}

// One small set of uniforms per sheet replaces a multi-megapixel redraw and
// texture upload on every sung syllable. Rows in a layout share one pitch.
export const MAX_MARKS = 24;

export class Marker {
  readonly grid = new Vector4();
  readonly script = new Vector4();
  readonly strokes = Array.from({length: MAX_MARKS}, () => new Vector4());
  readonly pigment = Array.from({length: MAX_MARKS}, () => new Vector4());
  readonly accents = Array.from({length: MAX_MARKS}, () => new Vector4());
  /** Horizontal ink limits in sheet UVs. By default the complete line is visible. */
  readonly ink = new Float32Array(MAX_MARKS).fill(1.5);
  readonly uniforms = {
    uGrid: { value: this.grid },
    uScript: { value: this.script },
    uStrokes: { value: this.strokes },
    uPigment: { value: this.pigment },
    uAccents: { value: this.accents },
    uInk: { value: this.ink },
    uInkBias: { value: .53 },
  };

  update(layout: PageLayout, time: number, hesitate: boolean): void {
    this.ink.fill(1.5);
    this.uniforms.uInkBias.value = layout.inkBias;
    const { visualLines: rows, widthPx: w, heightPx: h } = layout;
    this.grid.set(rows[0]?.baselineY / h || 0, layout.lineSpacing / h, Math.min(rows.length, MAX_MARKS), h / w);
    const last = rows.at(-1);
    if (last) {
      const x = (last.x + last.width * .681) / w;
      const r = Math.min(.023, Math.max(.019, 7.7 / layout.viewportWidth));
      const y = last.baselineY + last.fontSize * .375 + r * w - layout.writingSlope * (x - .5) * w;
      this.script.set(layout.writingSlope * w / h, x, Math.max(.083, 1 - y / h), r);
    } else {
      this.script.set(0, 0, 0, 0);
    }
    let lifted = 0;
    for (let i = this.grid.z - 1; i >= 0; i--) {
      const line = rows[i];
      const em = line.fontSize;
      let end = -1;
      let pressure = 0;
      let gap = -1;
      let gapWidth = 0;
      let keepStart = 2;
      let keepEnd = -1;
      // Browser media clocks can round the seek point to a microsecond.
      // Put the nib down at the boundary, then follow the timed word sweep.
      for (let j = 0; j < line.words.length; j++) {
        const {word, x, width} = line.words[j];
        if (time + .00001 < word.start_s) continue;
        const sweep = computeWordSweepProgress(word, time, hesitate);
        // Neighbouring words share the space between them. On a longer
        // breath, park the nib at the word's end before gliding to the next.
        const before = line.words[j - 1], after = line.words[j + 1];
        const enter = before && word.start_s - before.word.end_s < .07
          ? (before.x + before.width + x) * .5 : x;
        const gapSec = after ? after.word.start_s - word.end_s : 0;
        const exit = !after ? x + width + em * .17
          : gapSec < .07 ? (x + width + after.x) * .5 : x + width;
        const glide = gapSec >= .07 ? (after.x - exit) *
          smoothstep(after.word.start_s - Math.min(.13, gapSec), after.word.start_s, time) : 0;
        end = Math.max(end, lerp(enter, exit, sweep.progress) + glide);
        pressure = Math.max(pressure, sweep.hesitationRatio);
        if (word.cueTag === 'spacebar-gap' && gap < 0) {
          // Both words carry the cue. Leave one dry seam in place when
          // the second word begins, including when the phrase wraps.
          const pair = after?.word.cueTag === 'spacebar-gap';
          const seam = pair ? (x + width + after.x) * .5 : j === 0 ? x : x + width;
          const skip = pair ? Math.max(.22 * em, after.x - x - width) : .19 * em;
          gap = (seam - skip * .5) / w;
          gapWidth = skip / w;
        }
        if (word.preserveHighlight) {
          keepStart = Math.min(keepStart, x / w);
          keepEnd = Math.max(keepEnd, (x + width) / w);
        }
      }
      const start = (line.x - em * 0.19) / w;
      const tip = Math.max(end, line.x + Math.min(em * .33, line.words[0].width));
      const finish = (tip + em * .05) / w;
      this.strokes[i].set(start, end > 0 ? finish : -1, em / h, line.voice === 'male' ? 0.205 : 0.199);
      const next = rows[i + 1];
      if (next && next.lineIndex !== line.lineIndex) lifted = .83 * smoothstep(-.25, 0, time - next.start_s);
      const dry = Math.max(lifted, smoothstep(0.60, 5.5, time - line.end_s));
      this.pigment[i].set(dry, pressure, gap, gapWidth);
      this.accents[i].set(keepStart, keepEnd, (line.seed % 2017) * 0.013, line.words[0].pen.pressure);
    }
  }
}
