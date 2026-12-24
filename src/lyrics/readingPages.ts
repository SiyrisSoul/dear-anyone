import type { LyricPage, TrackTranscript } from '../types';

const SHORT_TURN = .24;

/**
 * Keep stanza timing and transcript indices intact. Only split between phrases,
 * measuring again after a split because an opening title only belongs to page 1.
 */
export function readingPages(
  transcript: TrackTranscript,
  legible: (sheet: LyricPage) => boolean,
): TrackTranscript {
  const pages: LyricPage[] = [];
  const append = (source: LyricPage) => {
    const page = { ...source, pageIndex: pages.length };
    const lines = page.lines;
    if (lines.length < 2 || legible(page)) {
      pages.push(page);
      return;
    }

    // A short landscape page can break the stanza on either side of
    // its midpoint. Prefer a real breath over a cut inside one phrase.
    let pivot = Math.ceil(lines.length / 2);
    const gapAt = (at: number) => lines[at].start_s - lines[at - 1].end_s;
    if (lines.length >= 4 && gapAt(pivot) < SHORT_TURN) {
      const alternate = [pivot - 1, pivot + 1]
        .filter(i => i >= 2 && i <= lines.length - 2 && gapAt(i) >= SHORT_TURN)
        .sort((a, b) => gapAt(b) - gapAt(a))[0];
      if (alternate) pivot = alternate;
    }
    const before = lines[pivot - 1];
    const after = lines[pivot];
    const at = (before.end_s + after.start_s) / 2;
    append({ ...page, lines: lines.slice(0, pivot), end_s: before.end_s, displayEnd_s: at });
    append({
      ...page, lines: lines.slice(pivot), heading: undefined,
      start_s: after.start_s, displayStart_s: at,
      burnSeed: (page.burnSeed + 1571 * (1 + after.lineIndex)) % 100000,
    });
  };

  for (const sheet of transcript.pages) append(sheet);
  // Choose the cut from the silence actually available between performances.
  // A full turn must clear the lyric block before the next vocal attack.
  for (let i = 1; i < pages.length; i++) {
    const prev = pages[i - 1];
    const next = pages[i];
    const gap = next.start_s - prev.end_s;
    if (gap < SHORT_TURN) {
      // A match cut on the phrase boundary, with the new leaf still settling.
      // No full sheet crosses a word during a nearly continuous vocal.
      next.settleOnly = true;
      continue;
    }
    const hold = Math.min(gap * 0.5, Math.max(0.027, gap - 0.86));
    prev.displayEnd_s = next.displayStart_s = prev.end_s + hold;
  }
  return { ...transcript, pages };
}
