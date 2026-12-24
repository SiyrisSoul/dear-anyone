import type { LyricPage, TrackTranscript } from '../types';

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

    const pivot = Math.ceil(lines.length / 2);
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
  return { ...transcript, pages };
}
