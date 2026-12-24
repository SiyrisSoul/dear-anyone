import type { PageLayout } from '../canvas/PageTextureRenderer';
import type { LyricPage } from '../types';
import { isGlassDetail } from './CameraBeats';

function clamp(x: number) {
  return Math.max(0, Math.min(1, x));
}

/** Set the nib position in each printed row. Positions follow audio time,
 * including seeks and manual calibration. A wrapped line keeps its own cue. */
export function layInk(
  ink: Float32Array, page: LyricPage, layout: PageLayout, t: number, reduced: boolean,
): void {
  const opening = page.trackId === 'track1' && page.pageIndex === 0;
  const spoken = page.layoutStyle === 'spoken-close';
  const question = page.layoutStyle === 'sparse-final';
  const quiet = page.trackId === 'track2' && page.start_s > 65 && page.start_s < 105.5;
  // Allow a verse to be read in advance. The intimate lines have a shorter
  // lead so the answer is never on the paper during the preceding silence.
  if (page.layoutStyle === 'cover-align') return;

  const glass = isGlassDetail(page);
  const rows = layout.visualLines;
  for (let i = 0; i < rows.length && i < ink.length; ++i) {
    const row = rows[i];
    const reply = spoken && row.start_s >= 270;
    const finalQuestion = question && i > 0 && row.start_s > 249;
    const afterPlea = quiet && i > 0 && page.start_s > 90 && page.start_s < 92;
    const restrained = reply || finalQuestion || afterPlea;
    if (!opening && !spoken && !question && !quiet && (glass ? row.lineIndex === page.lines[0].lineIndex : i < 2)) continue;
    if (reduced) {
      if ((spoken || question || quiet) && t < row.start_s - (restrained ? .08 : .8)) ink[i] = -.2;
      continue;
    }

    let start: number;
    let end: number;
    if (opening) {
      // The piano has fourteen seconds alone. Let the pen breathe at each
      // return, leaving a held beat to read before the first vocal.
      const duration = Math.min(12.6, page.start_s - .85) - 1.55;
      start = 1.55 + duration * i / rows.length;
      end = start + duration * .88 / rows.length;
    } else {
      const span = row.end_s - row.start_s;
      const lead = restrained ? .14 : spoken ? .55 : quiet ? .92 : 2.05;
      const earliest = page.displayStart_s + (page.settleOnly ? -.27 : .08);
      start = Math.max(earliest, row.start_s - lead);
      end = Math.min(row.start_s + span * .61, start + Math.min(1.73, .33 + .042 * row.words.reduce((n, w) => n + w.word.text.length, 0)));
      if (!restrained && !spoken && !quiet) end = Math.min(end, row.start_s - .15);
      if (i === 0 && earliest > row.start_s - .55) continue;
    }
    if (t >= end) continue;
    if (t <= start) {
      ink[i] = -.2;
      continue;
    }

    // Separate the words with a short pen lift. Writing speed varies with
    // measured stroke length, never with the display's frame rate.
    const progress = clamp((t - start) / (end - start || .01));
    let x = row.x + progress * row.width;
    for (const word of row.words) {
      if (x < word.x || x > word.x + word.width) continue;
      const u = (x - word.x) / Math.max(1, word.width);
      const eased = u * .49 + u * u * (3 - 2 * u) * .51;
      x = word.x + word.width * eased;
      // The marker always has ink to pass over, even for a very short syllable.
      break;
    }
    for (const w of row.words) {
      const approach = clamp((t + .19 - w.word.start_s) / Math.max(.09, w.word.end_s - w.word.start_s));
      if (approach > 0) x = Math.max(x, w.x + approach * w.width + row.fontSize * .20);
    }
    ink[i] = (x + row.fontSize * .1 * (2 * progress - 1)) / layout.widthPx;
  }
}
