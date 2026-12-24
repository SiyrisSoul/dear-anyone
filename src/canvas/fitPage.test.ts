import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TRACK_LIST } from '../data/tracks';
import { buildTrackTranscript } from '../lyrics/alignment';
import { computeCueState } from '../director/CueDirector';
import { readingPages } from '../lyrics/readingPages';
import { frameJournal, pageTextureSize } from '../scene/Framing';
import { layInk } from '../director/InkDirector';
import { cameraBeat } from '../director/CameraBeats';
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
  it('turns both short breaths in Track I and keeps the glass cut in Track II', () => {
    for (const maxLines of [4, 12]) {
      const [song, reply] = tracks.map(t => readingPages(t, p => p.lines.length <= maxLines));
      expect(song.pages.filter(p => p.settleOnly)).toHaveLength(0);
      expect(reply.pages.filter(p => p.settleOnly).map(p => p.start_s)).toEqual([174.996]);
      for (const onset of [105.911, 158.329]) {
        const sheet = song.pages.find(p => p.start_s === onset)!;
        const prev = song.pages[sheet.pageIndex - 1];
        expect(sheet.displayStart_s).toBeGreaterThan(prev.end_s);
        const motion = (t: number) => computeCueState('track1', t, sheet, 0, false).pageTurnOutProgress;
        expect(motion(sheet.displayStart_s)).toBe(0);
        expect(motion(onset - .11)).toBeGreaterThan(.13);
        expect(motion(onset - .11)).toBeLessThan(.85);
        expect(motion(onset)).toBeGreaterThan(.93);
      }
    }
  });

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

  it('keeps the keepsakes grounded as the shorter notes turn', () => {
    const transcript = readingPages(tracks[1], () => true);
    for (const sheet of transcript.pages) {
      if (sheet.start_s < 160.8) continue;
      for (const delay of [0, .1, .4, .71, 1.12]) {
        const cue = computeCueState('track2', sheet.displayStart_s + delay, sheet, .4, false);
        expect(cue.turtleLift).toBe(0);
        expect(cue.turtleVisibility).toBe(1);
        expect(cue.turtleCardVisibility).toBe(1);
      }
    }
  });

  it('leaves the opening, final question, name and reply unwritten until their entrance', () => {
    const check = (page: LyricPage) => {
      const layout = fitPage(measure as unknown as CanvasRenderingContext2D,
        page, 'cues', 1536, 1536, 768, false, () => ({cssFamily: 'serif', weight: 400}));
      const marker = new Marker();
      return (time: number, reduced = false) => {
        marker.update(layout, time, false);
        layInk(marker.ink, page, layout, time, reduced);
        return Array.from(marker.ink.slice(0, layout.visualLines.length));
      };
    };
    const intro = check(tracks[0].pages[0]);
    expect(intro(1.12).every(x => x < 0)).toBe(true);
    expect(intro(5).some(x => x > 0)).toBe(true);
    expect(intro(13.1).every(x => x > 1)).toBe(true);
    const name = check(tracks[1].pages.find(p => p.lines[0].text === 'Nicole.')!);
    const question = check(tracks[0].pages.at(-1)!);
    const reply = check(tracks[1].pages.at(-1)!);
    for (const reduced of [true, false]) {
      expect(name(244.9, reduced).slice(1).every(x => x < 0)).toBe(true);
      expect(question(250.32, reduced).at(-1)).toBeLessThan(0);
      expect(question(252.24, reduced).at(-1)).toBeGreaterThan(1);
      expect(reply(271.17, reduced).at(-1)).toBeLessThan(0);
      expect(reply(272.36, reduced).at(-1)).toBeGreaterThan(1);
      expect(reply(271.17, reduced).at(-1)).toBeLessThan(0);
    }
  });

  it('resolves focus from the song clock and keeps fine detail in short frames', () => {
    const first = tracks[0].pages.find(p => p.lines.some(l => l.text.includes("you're sorry")))!;
    const lens = (t: number) => cameraBeat(computeCueState('track1', t, first, .31, false), .66, 1.84);
    const peak = lens(144.66);
    expect(peak.focus).toBeGreaterThan(.95);
    expect(lens(142).focus).toBeLessThan(.28);
    expect(lens(149).focus).toBe(0);
    expect(lens(144.66)).toEqual(peak);
    expect(peak.approach).toBeLessThan(.86);
  });
});
