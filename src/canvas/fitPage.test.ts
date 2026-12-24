import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRACK_LIST } from '../data/tracks';
import { buildTrackTranscript } from '../lyrics/alignment';
import { computeCueState } from '../director/CueDirector';
import { readingPages } from '../lyrics/readingPages';
import { frameJournal, pageTextureSize } from '../scene/Framing';
import { keepsakeLift } from '../scene/keepsakeLift';
import type { LyricPage } from '../types';
import { fitPage } from './fitPage';
import { computeWordSweepProgress, Marker, MAX_MARKS } from './Highlighter';
import { handwriting } from './handwriting';

const tracks = TRACK_LIST.map(meta => buildTrackTranscript(
  meta, JSON.parse(readFileSync('public' + meta.lyricsJsonUrl, 'utf8')),
  readFileSync('public' + meta.lyricsTxtUrl, 'utf8'),
));

// Use a deliberately wide fallback face here. Browser tests exercise the real fonts.
const measure = {
  font: '',
  measureText(text: string) {
    const em = Number(this.font.match(/(\d+)px/)?.[1]);
    return { width: text.length * em * (text === ' ' ? 0.29 : 0.53) };
  },
};

const screens = [
  [320, 568, 124], [390, 844, 158], [568, 320, 60],
  [844, 390, 81], [768, 1024, 92], [1440, 900, 92],
  [2560, 1440, 92], [3440, 1440, 92],
];

describe('journal typesetting', () => {
  it('keeps the two hands distinct and stable as the same words recur', () => {
    const [first, reply] = tracks;
    for (const track of tracks) {
      for (const line of track.lines) {
        const hand = handwriting(line);
        expect(line.trackId).toBe(track.trackId);
        expect(hand).toEqual(handwriting(line));
        expect(hand.words.map(w => w.text)).toEqual(line.words.map(w => w.text));
        expect(hand.words.every(w => w.pressure >= 0 && w.pressure <= 1)).toBe(true);
      }
    }
    const chorus = first.lines.filter(l => l.text === 'I wrote you here instead').map(handwriting);
    expect(chorus[0].family).toBe(chorus[1].family);
    expect(chorus[0].words.map(w => w.tilt)).not.toEqual(chorus[1].words.map(w => w.tilt));

    const bridge = reply.stanzas.find(lines => lines[0].text === 'You want something specific')!;
    expect(bridge).toHaveLength(8);
    expect(bridge.at(-1)?.text).toBe('It burns brighter again');
    expect(bridge.every(l => l.voice === 'male')).toBe(true);
    expect(handwriting(bridge[0]).family).not.toBe(chorus[0].family);
    expect(handwriting(bridge[0]).words[0].unsteady)
      .toBeGreaterThan(handwriting(bridge.at(-1)!).words[0].unsteady);
  });

  it('reacts to phrasing without changing the words or their timings', () => {
    const line = tracks[1].lines.find(l => l.text === "I'm scared I'll get it wrong")!;
    const before = structuredClone(line);
    const {words} = handwriting(line);
    const adjusted = structuredClone(line);
    const word = adjusted.words[1];
    word.end_s = word.start_s + .08;
    const fast = handwriting(adjusted).words[1];
    expect(fast.pressure).toBeLessThan(words[1].pressure);
    expect(fast.stretch).toBeLessThan(words[1].stretch);
    expect(line).toEqual(before);
  });

  it('never jumps across the hesitation, even when lyrics are offset', () => {
    const word = tracks[0].lines.flatMap(l => l.words).find(w => w.cueTag === 'hesitate-call')!;
    let progress = 0;
    for (let frame = 0; frame <= 240; frame++) {
      const time = word.start_s + (word.end_s - word.start_s) * frame / 240;
      const sweep = computeWordSweepProgress(word, time, frame > 110 && frame < 150);
      expect(sweep.progress).toBeGreaterThanOrEqual(progress);
      expect(sweep.progress - progress).toBeLessThan(.02);
      progress = sweep.progress;
    }
    expect(progress).toBeCloseTo(1);
  });

  it('marks the exact onset when seeking and clears the reveal on a reverse seek', () => {
    const page = tracks[0].pages.at(-1)!;
    const sheet = fitPage(measure as unknown as CanvasRenderingContext2D,
      page, 'last', 1536, 1536, 768, false, () => ({ cssFamily: 'serif', weight: 400 }));
    const marker = new Marker();
    const row = sheet.visualLines.findIndex(r => r.words[0].word.text === 'Why');
    const at = sheet.visualLines[row].start_s;
    marker.update(sheet, at, false);
    expect(marker.strokes[row].y).toBeGreaterThan(marker.strokes[row].x);
    expect(marker.pigment[row - 1].x).toBeGreaterThan(.8);
    marker.ink[row] = .1;
    marker.update(sheet, at - .001, false);
    expect(marker.ink[row]).toBeGreaterThan(1);
    expect(marker.strokes[row].y).toBeLessThan(0);
  });

  it('leaves a single dry seam in the same place through the second word', () => {
    const page = tracks[1].pages.find(p => p.lines.some(l => l.text.includes('space bar')))!;
    const sheet = fitPage(measure as unknown as CanvasRenderingContext2D,
      page, 'dry', 1536, 1536, 768, false, () => ({ cssFamily: 'serif', weight: 400 }));
    const marker = new Marker();
    const row = sheet.visualLines.findIndex(r => r.words.some(w => w.word.text === 'space'));
    const {words} = sheet.visualLines[row];
    const space = words.find(w => w.word.text === 'space')!;
    const bar = words.find(w => w.word.text === 'bar')!;
    marker.update(sheet, space.word.end_s, false);
    const {z: seam, w: width} = marker.pigment[row];
    expect(width).toBeGreaterThan(0);
    const center = (seam + width / 2) * sheet.widthPx;
    expect(center).toBeGreaterThan(space.x + space.width);
    expect(center).toBeLessThan(bar.x);
    marker.update(sheet, bar.word.end_s, false);
    expect(marker.pigment[row].z).toBe(seam);
    expect(marker.pigment[row].w).toBe(width);
  });

  it.each(screens)('keeps both recordings whole at %i × %i', (width, height, controls) => {
    const side = height === 390 ? 44 : 0;
    const frame = frameJournal(width, height, { controls, cover: controls + 32, left: side, right: side, top: 0 });
    const {widthPx, heightPx} = pageTextureSize(frame, 'high', 2);
    expect(heightPx / widthPx).toBeCloseTo(frame.heightScale, 2);
    expect(frame.pageWidth * frame.heightScale).toBeLessThan(height - controls);
    const layout = (page: LyricPage) => fitPage(
      measure as unknown as CanvasRenderingContext2D,
      page, String(page.pageIndex), widthPx, heightPx, frame.pageWidth,
      true, () => ({cssFamily: 'serif', weight: 600}),
    );

    for (const track of tracks) {
      const sheets = readingPages(track, page => layout(page).minLyricCssPx >= 18).pages;
      const ids = sheets.flatMap(page => layout(page).visualLines.flatMap(l => l.words.map(w => w.word.id)));
      expect(ids).toEqual(track.lines.flatMap(line => line.words.map(w => w.id)));
      let end = 0;
      for (const page of sheets) {
        expect(page.displayStart_s).toBe(end);
        const entrance = computeCueState(page.trackId, page.start_s, page, 0.2, false);
        expect(entrance.pageTurnOutProgress).toBeGreaterThan(0.77);
        const still = computeCueState(page.trackId, page.displayStart_s, page, 0.2, true);
        expect(still.cornerSettle).toBe(0);
        expect(still.outgoingPageIndex).toBeNull();
        expect(page.displayEnd_s).toBeGreaterThan(end);
        end = page.displayEnd_s;
        const sheet = layout(page);
        expect(sheet.visualLines.length).toBeLessThanOrEqual(MAX_MARKS);
        const limit = page.trackId === 'track2' && end > 155.8 ? 0.69 : 0.89;
        expect(sheet.visualLines.every(line =>
          line.baselineY - line.fontSize * 0.78 > 0 &&
          line.baselineY + line.fontSize * 0.29 < heightPx * limit &&
          line.x >= sheet.marginLeft &&
          line.x + line.width <= sheet.marginRight + 1,
        )).toBe(true);
        const marker = new Marker();
        marker.update(sheet, 0, false);
        if (sheet.writingSlope) {
          expect(page.layoutStyle).toBe('cover-align');
          expect(marker.script.x * heightPx).toBeCloseTo(sheet.writingSlope * widthPx, 5);
          for (const row of sheet.visualLines) {
            const rise = (row.x + row.width - widthPx * .5) * sheet.writingSlope;
            expect(row.baselineY - rise - row.fontSize).toBeGreaterThan(0);
            expect(row.baselineY - (row.x - widthPx * .5) * sheet.writingSlope + row.fontSize * .4).toBeLessThan(heightPx);
          }
        }
        expect(marker.strokes.every(s => s.y <= 0)).toBe(true);
        marker.update(sheet, end + 1, false);
        expect(marker.strokes.slice(0, sheet.visualLines.length).every(s => s.y > s.x)).toBe(true);
        marker.update(sheet, 0, false);
        expect(marker.strokes.every(s => s.y <= 0)).toBe(true);
      }
      expect(end).toBe(track.durationSec);
    }
  });

  it('clears the travelling page and settles for the final line', () => {
    for (let t = 0.08; t <= 0.65; t += 0.01) {
      expect(keepsakeLift(Math.sin(Math.PI * t) * 0.85, t)).toBeGreaterThan(0.87);
    }
    expect(keepsakeLift(0, 0.5)).toBe(0);
    expect(keepsakeLift(0, 1)).toBe(0);
  });
});
