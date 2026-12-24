import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TRACKS } from '../data/tracks';
import { createDefaultTimingCalibration } from '../data/timingOverrides';
import type { RawAlignmentJson, TrackId } from '../types';
import {
  applyTimingCalibration,
  buildTrackTranscript,
  findActiveLineIndexAt,
  findActivePageIndexAt,
  findActiveTokenIndexAt,
} from './alignment';

function loadTranscript(trackId: TrackId) {
  const meta = TRACKS[trackId];
  const mediaDir = resolve(process.cwd(), 'public/media');
  const rawJson = JSON.parse(
    readFileSync(resolve(mediaDir, `${meta.fileStem}.json`), 'utf8')
  ) as RawAlignmentJson;
  const cleanTxt = readFileSync(resolve(mediaDir, `${meta.fileStem}.txt`), 'utf8');
  return buildTrackTranscript(meta, rawJson, cleanTxt);
}

describe('alignment & transcript builder', () => {
  const t1 = loadTranscript('track1');
  const t2 = loadTranscript('track2');

  it('reconciles both actual media tracks with zero discrepancies', () => {
    expect(t1.discrepancies).toEqual([]);
    expect(t2.discrepancies).toEqual([]);
    expect(t1.lines.length).toBe(60);
    expect(t2.lines.length).toBe(80);
  });

  it('keeps the glass close-up on a single line when timing is adjusted', () => {
    const timing = createDefaultTimingCalibration();
    timing.track2.offsetSec = .75;
    const pages = applyTimingCalibration(t2, timing).pages;
    const cut = pages.filter(p => p.lines[0].glassCloseUp);
    expect(cut).toHaveLength(1);
    expect(cut[0].start_s).toBeCloseTo(175.746, 3);
  });

  it('preserves exact line boundaries across newline-bundled punctuation tokens', () => {
    // Track 2: "...\nI" right after "back" (269.011) must NOT stretch "back..." across the pause.
    const backLine = t2.lines.find((l) => l.text.includes('those few minutes back...'));
    const loveLine = t2.lines.find((l) => l.text === 'I love you, too.');
    expect(backLine).toBeDefined();
    expect(loveLine).toBeDefined();
    expect(backLine!.end_s).toBeCloseTo(269.011, 3);
    expect(backLine!.words.at(-1)?.text).toBe('back...');
    expect(backLine!.words.at(-1)?.end_s).toBeCloseTo(269.011, 3);
    expect(loveLine!.start_s).toBeCloseTo(271.428, 3);
    expect(loveLine!.words[0].text).toBe('I');
    expect(loveLine!.words[0].start_s).toBeCloseTo(271.428, 3);

    // Track 1: "?”\n\nI" after "without you" must not stretch quote line into "I got one today".
    const quoteLine = t1.lines.find((l) => l.text.includes('day without you'));
    const gotOneLine = t1.lines.find((l) => l.text === 'I got one today');
    expect(quoteLine).toBeDefined();
    expect(gotOneLine).toBeDefined();
    expect(quoteLine!.end_s).toBeLessThan(242.0);
    expect(gotOneLine!.start_s).toBeCloseTo(244.484, 3);

    // Track 1: final word " crying?\n\n" retains its own real end_s (252.227).
    const cryingLine = t1.lines.find((l) => l.text === 'Why am I crying?');
    expect(cryingLine).toBeDefined();
    expect(cryingLine!.end_s).toBeCloseTo(252.227, 3);

    // Track 2: ", too.\n\n" attaches comma to "you," without stretching "you," into "too.".
    expect(loveLine!.words.map((w) => w.text)).toEqual(['I', 'love', 'you,', 'too.']);
    expect(loveLine!.words[2].end_s).toBeCloseTo(272.022, 3);
    expect(loveLine!.words[3].start_s).toBeCloseTo(272.022, 3);
    expect(loveLine!.words[3].end_s).toBeCloseTo(272.262, 3);
  });

  it('merges multi-token contractions cleanly with clean printed word text', () => {
    const firstLine = t1.lines[0];
    expect(firstLine.words.map((w) => w.text)).toEqual([
      'Oh',
      'my',
      'God,',
      "you'd",
      'have',
      'died',
    ]);
    // Leading comma of ", you" must not stretch "God," into "you".
    expect(firstLine.words[2].end_s).toBeLessThanOrEqual(firstLine.words[3].start_s);
    for (const line of [...t1.lines, ...t2.lines]) {
      for (const word of line.words) {
        expect(word.text).toBe(word.text.trim());
        expect(word.text.length).toBeGreaterThan(0);
        expect(word.end_s).toBeGreaterThanOrEqual(word.start_s);
      }
    }
  });

  it('assigns voice, marginStyle, preserveHighlight, and cueTag anchors accurately', () => {
    expect(t1.lines.every((l) => l.voice === 'female' && l.marginStyle === 'default')).toBe(true);

    const callLine = t1.lines.find((l) => l.text.includes("wouldn't call"));
    expect(callLine?.words.find((w) => w.text === 'call')?.cueTag).toBe('hesitate-call');

    const wroteLines = t1.lines.filter((l) => l.text === 'I wrote you here instead');
    expect(wroteLines.length).toBe(4);
    expect(wroteLines.every((l) => l.words.every((w) => w.preserveHighlight))).toBe(true);

    const spaceLine = t2.lines.find((l) => l.text.includes('space bar sticks'));
    expect(spaceLine?.words.find((w) => w.text === 'space')?.cueTag).toBe('spacebar-gap');
    expect(spaceLine?.words.find((w) => w.text === 'bar')?.cueTag).toBe('spacebar-gap');

    const runLine = t2.lines.find((l) => l.text.includes('run together'));
    expect(runLine?.words.find((w) => w.text === 'run')?.cueTag).toBe('run-together');
    expect(runLine?.words.find((w) => w.text === 'together')?.cueTag).toBe('run-together');

    const dearLine = t2.lines.find((l) => l.text === 'Dear anyone');
    expect(dearLine?.voice).toBe('whisper-cover');
    expect(dearLine?.marginStyle).toBe('centered-whisper');
    expect(dearLine?.words.every((w) => w.preserveHighlight)).toBe(true);

    const maleLines = t2.lines.filter((l) => l.start_s >= 135.5);
    expect(maleLines.length).toBeGreaterThan(20);
    expect(maleLines.every((l) => l.voice === 'male' && l.marginStyle === 'reply')).toBe(true);

    const loveLine = t2.lines.at(-1)!;
    expect(loveLine.words.every((w) => w.preserveHighlight && w.cueTag === 'final-love-you')).toBe(
      true
    );
  });

  it('leaves the plea on the paper when the following verse begins', () => {
    const sheet = t2.pages.find(p => p.lines[0].text === "Please don't leave")!;
    expect(sheet.lines[1].text).toBe("I'm so tired of explaining");
    expect(sheet.start_s - t2.pages[sheet.pageIndex - 1].end_s).toBeGreaterThan(.4);
    expect(t2.pages.flatMap(p => p.lines)).toEqual(t2.lines);
  });

  it('reports mismatches, non-monotonic times, invalid ranges, failed and low-confidence alignments', () => {
    const raw: RawAlignmentJson = {
      id: 'synthetic',
      words: [
        { word: 'Hello', start_s: 2, end_s: 1, success: false, p_align: 0.2 },
        { word: ' world\n', start_s: 1.5, end_s: 2.5, success: true, p_align: 0.9 },
      ],
    };
    const result = buildTrackTranscript(TRACKS.track1, raw, 'Hello earth\n');
    const kinds = result.discrepancies.map((d) => d.kind);
    expect(kinds).toContain('invalid-range');
    expect(kinds).toContain('failed-align');
    expect(kinds).toContain('low-confidence');
    expect(kinds).toContain('non-monotonic');
    expect(kinds).toContain('mismatch');
  });

  it('handles binary search edge cases (before start, mid-word, gap, exact boundary, past end)', () => {
    expect(findActiveTokenIndexAt(t1.tokens, 0)).toBe(-1);
    expect(findActiveTokenIndexAt(t1.tokens, t1.tokens[0].start_s)).toBe(0);
    expect(findActiveTokenIndexAt(t1.tokens, (t1.tokens[0].start_s + t1.tokens[0].end_s) / 2)).toBe(
      0
    );
    // Gap between line 0 end (16.328) and line 1 start (18.675).
    expect(findActiveLineIndexAt(t1.lines, 17.5)).toBe(-1);
    expect(findActiveLineIndexAt(t1.lines, t1.lines[1].start_s)).toBe(1);
    expect(findActiveLineIndexAt(t1.lines, t1.lines[0].end_s)).toBe(0);
    expect(findActiveLineIndexAt(t1.lines, 999)).toBe(-1);
    expect(findActiveTokenIndexAt(t1.tokens, 999)).toBe(-1);

    expect(findActivePageIndexAt(t1.pages, -5)).toBe(0);
    expect(findActivePageIndexAt(t1.pages, 0)).toBe(0);
    expect(findActivePageIndexAt(t1.pages, 159)).toBe(
      t1.pages.findIndex((p) => p.lines.some((l) => l.text === 'I kept my word enough for two'))
    );
    expect(findActivePageIndexAt(t1.pages, 999)).toBe(t1.pages.length - 1);
  });

  it('applies timing calibration without mutating the source transcript', () => {
    const origFirstLineStart = t1.lines[0].start_s;
    const origLine2Start = t1.lines[2].start_s;

    const cal = createDefaultTimingCalibration();
    cal.track1.offsetSec = 1.25;
    cal.track1.phraseOffsets[2] = -0.5;

    const shifted = applyTimingCalibration(t1, cal);
    expect(t1.lines[0].start_s).toBe(origFirstLineStart);
    expect(t1.lines[2].start_s).toBe(origLine2Start);

    expect(shifted.lines[0].start_s).toBeCloseTo(origFirstLineStart + 1.25, 4);
    expect(shifted.lines[2].start_s).toBeCloseTo(origLine2Start + 0.75, 4);
    expect(shifted.pages[0].displayStart_s).toBe(0);
    expect(shifted.pages.at(-1)!.displayEnd_s).toBeGreaterThanOrEqual(t1.durationSec);
  });

  it('satisfies pagination invariants for both tracks', () => {
    for (const [transcript, duration] of [
      [t1, TRACKS.track1.durationSec],
      [t2, TRACKS.track2.durationSec],
    ] as const) {
      const { pages } = transcript;
      expect(pages.length).toBeGreaterThan(10);
      expect(pages[0].displayStart_s).toBe(0);
      expect(pages[0].heading).toBe(TRACKS[transcript.trackId].title);
      expect(pages.slice(1).every((p) => p.heading === undefined)).toBe(true);
      expect(pages.at(-1)!.displayEnd_s).toBe(duration);

      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        expect(p.lines.length).toBeGreaterThanOrEqual(1);
        expect(p.lines.length).toBeLessThanOrEqual(7);
        expect(p.displayStart_s).toBeLessThanOrEqual(p.start_s);
        expect(p.start_s).toBeLessThanOrEqual(p.end_s);
        expect(p.end_s).toBeLessThanOrEqual(p.displayEnd_s);
        if (i < pages.length - 1) {
          expect(p.displayEnd_s).toBe(pages[i + 1].displayStart_s);
        }
      }
    }

    // Track 1 special pages
    expect(t1.pages.at(-1)!.layoutStyle).toBe('sparse-final');
    const spacedPages = t1.pages.filter((p) => p.layoutStyle === 'spaced');
    expect(spacedPages.map((p) => p.spacingMultiplier)).toEqual([1.28, 1.48, 1.62]);

    // Track 2 special pages
    const dearPage = t2.pages.find((p) => p.layoutStyle === 'cover-align');
    expect(dearPage).toBeDefined();
    expect(dearPage!.lines.map((l) => l.text)).toEqual(['Dear anyone']);
    expect(dearPage!.voice).toBe('whisper-cover');
    expect(dearPage!.marginStyle).toBe('centered-whisper');

    const spokenPages = t2.pages.filter((p) => p.layoutStyle === 'spoken-close');
    expect(spokenPages.length).toBe(2);
    expect(spokenPages[0].lines[0].text).toBe('Nicole.');
    expect(spokenPages[1].lines.at(-1)?.text).toBe('I love you, too.');
  });
});
