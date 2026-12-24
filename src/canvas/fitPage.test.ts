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
import { Marker, MAX_MARKS } from './Highlighter';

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
      const sheets = readingPages(track, page => layout(page).minLyricCssPx >= 17.5).pages;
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
