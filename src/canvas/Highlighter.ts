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

// One small set of uniforms per sheet replaces a multi-megapixel redraw and
// texture upload on every sung syllable. Rows in a layout share one pitch.
export const MAX_MARKS = 24;

export class Marker {
  readonly grid = new Vector4();
  readonly script = new Vector4();
  readonly strokes = Array.from({length: MAX_MARKS}, () => new Vector4());
  readonly pigment = Array.from({length: MAX_MARKS}, () => new Vector4());
  readonly accents = Array.from({length: MAX_MARKS}, () => new Vector4());
  readonly uniforms = {
    uGrid: { value: this.grid },
    uScript: { value: this.script },
    uStrokes: { value: this.strokes },
    uPigment: { value: this.pigment },
    uAccents: { value: this.accents },
  };

  update(layout: PageLayout, time: number, hesitate: boolean): void {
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
    for (let i = 0; i < this.grid.z; i++) {
      const line = rows[i];
      const em = line.fontSize;
      let end = -1;
      let pressure = 0;
      let gap = -1;
      let gapWidth = 0;
      let keepStart = 2;
      let keepEnd = -1;
      for (const {word, x, width} of line.words) {
        if (time <= word.start_s) continue;
        const sweep = computeWordSweepProgress(word, time, hesitate);
        end = Math.max(end, x + width * sweep.progress);
        pressure = Math.max(pressure, sweep.hesitationRatio);
        if (word.cueTag === 'spacebar-gap') {
          gap = (x + width * 0.08) / w;
          gapWidth = Math.max(em * 0.16, Math.min(width * 0.24, em * 0.34)) / w;
        }
        if (word.preserveHighlight) {
          keepStart = Math.min(keepStart, x / w);
          keepEnd = Math.max(keepEnd, (x + width) / w);
        }
      }
      const start = (line.x - em * 0.15) / w;
      const finish = (end + em * (time >= line.end_s ? 0.22 : 0.05)) / w;
      this.strokes[i].set(start, end > 0 ? finish : -1, em / h, line.voice === 'male' ? 0.238 : 0.199);
      this.pigment[i].set(smoothstep(0.60, 5.5, time - line.end_s), pressure, gap, gapWidth);
      this.accents[i].set(keepStart, keepEnd, (line.seed % 2017) * 0.013, smoothstep(0.0, 0.12, time - line.start_s));
    }
  }
}
