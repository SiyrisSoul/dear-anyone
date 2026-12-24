import { describe, expect, it } from 'vitest';
import type { LyricPage, TrackId } from '../types';
import { computeCueState } from './CueDirector';
import { cameraBeat } from './CameraBeats';

function makeDummyPage(
  trackId: TrackId,
  pageIndex: number,
  displayStart_s: number,
  displayEnd_s: number
): LyricPage {
  return {
    pageIndex,
    trackId,
    lines: [],
    start_s: displayStart_s,
    end_s: displayEnd_s,
    displayStart_s,
    displayEnd_s,
    layoutStyle: 'standard',
    voice: 'female',
    marginStyle: 'default',
    spacingMultiplier: 1,
    burnSeed: 42,
    baseBurnLevel: 0,
  };
}

describe('CueDirector', () => {
  it('cuts on the glass lyric and eases out without changing the reduced-motion view', () => {
    const page = makeDummyPage('track2', 14, 174.996, 188.8);
    page.lines = [{
      lineIndex: 0, stanzaIndex: 0, text: 'How a little bit of glass can hold that much',
      start_s: page.start_s, end_s: 178.99, words: [], voice: 'male', marginStyle: 'reply',
      spacingMultiplier: 1, glassCloseUp: true,
    }];
    const shot = (time: number, reduced = false) =>
      cameraBeat(computeCueState('track2', time, page, .4, reduced), 1, 2);
    expect(shot(175).pitch).toBeGreaterThan(.5);
    expect(shot(176.5).focus).toBe(1);
    expect(shot(178.5).approach).toBeLessThan(shot(176.5).approach);
    expect(shot(180).pitch).toBe(0);
    expect(shot(176.5, true).focus).toBe(0);
    expect(shot(176.5, true).approach).toBe(0);
    const beat = shot(176.5);
    page.start_s += 1.25;
    expect(shot(177.75).focus).toBeCloseTo(beat.focus);
    expect(shot(177.75).pitch).toBeCloseTo(beat.pitch);
    const outgoing = makeDummyPage('track2', 13, 162, 174.92);
    expect(computeCueState('track2',174.91,outgoing,0,false).glassDetail).toBe(false);
  });

  it('cools the quiet passage, then warms the answer and settles at the final question', () => {
    const t2 = makeDummyPage('track2', 4, 65, 100);
    const quiet = computeCueState('track2', 78, t2, 0, false);
    const reply = computeCueState('track2', 150, t2, 0, false);
    expect(quiet.ambientCoolness - reply.ambientCoolness).toBeGreaterThan(.6);
    expect(reply.lightShaftWarmth - quiet.lightShaftWarmth).toBeGreaterThan(.5);
    expect(computeCueState('track2', 78, t2, 0, true).windowOffset).toBe(0);
    const t1 = makeDummyPage('track1', 13, 244, 260);
    const wet = (t: number, reduced = false) => computeCueState('track1',t,t1,0,reduced).teardropAlpha;
    expect(wet(251.39)).toBe(0);
    expect(wet(251.89)).toBeGreaterThan(.5);
    expect(wet(254.4)).toBe(1);
    expect(wet(251.89,true)).toBe(0);
    expect(wet(252.24,true)).toBe(1);
  });

  it('is strictly deterministic when scrubbing forward and backward', () => {
    const p1 = makeDummyPage('track1', 9, 158, 182);
    const a = computeCueState('track1', 20, p1, 0.4, false);
    const b = computeCueState('track1', 160, p1, 0.9, false);
    const aAgain = computeCueState('track1', 20, p1, 0.4, false);

    expect(aAgain).toEqual(a);
    expect(b.burnAmount).toBeGreaterThan(a.burnAmount);

    const p2 = makeDummyPage('track2', 12, 150, 162);
    const c = computeCueState('track2', 158, p2, 0.5, false);
    computeCueState('track2', 275, p2, 0, false);
    const cAgain = computeCueState('track2', 158, p2, 0.5, false);
    expect(cAgain).toEqual(c);
  });

  it('directs Track 1 opening, hesitation, apology emboss, bridge burn, and final silence', () => {
    const p = makeDummyPage('track1', 0, 0, 260.56);

    const opening = computeCueState('track1', 6, p, 0.1, false);
    expect(opening.embossOpeningAmount).toBeGreaterThan(0.5);
    expect(opening.hesitateCallActive).toBe(false);
    expect(opening.isFinalSilence).toBe(false);

    const hesitate = computeCueState('track1', 58.9, p, 0.5, false);
    expect(hesitate.hesitateCallActive).toBe(true);

    const apology = computeCueState('track1', 135, p, 0.5, false);
    expect(apology.embossApologyAmount).toBeCloseTo(1, 3);

    const bridge = computeCueState('track1', 159.4, p, 0.8, false);
    expect(bridge.burnAmount).toBeGreaterThan(0.52);
    expect(bridge.emberIntensity).toBeGreaterThan(0.8);
    expect(bridge.smokeIntensity).toBeGreaterThan(0.6);

    const finalSheet = computeCueState('track1', 253.5, p, 0.2, false);
    expect(finalSheet.isFinalSilence).toBe(true);
    expect(finalSheet.emberIntensity).toBe(0);
    expect(finalSheet.smokeIntensity).toBe(0);
    expect(finalSheet.teardropAlpha).toBeGreaterThan(0.75);
    expect(finalSheet.audioReactivityScale).toBe(0);
  });

  it('directs Track 2 cool intro, spacebar, quiet passage, cover align, turtle, twin flame, split screen, and spoken outro', () => {
    const p = makeDummyPage('track2', 0, 0, 285);

    const intro = computeCueState('track2', 8, p, 0.3, false);
    expect(intro.ambientCoolness).toBeGreaterThan(0.68);
    expect(intro.cameraTarget.z).toBeLessThan(3.1);

    const spacebar = computeCueState('track2', 24.3, p, 0.4, false);
    expect(spacebar.spacebarGapActive).toBe(true);

    const quiet = computeCueState('track2', 78, p, 0.6, false);
    expect(quiet.isQuietPassage).toBe(true);
    expect(quiet.burnAmount).toBe(0);
    expect(quiet.edgeBurnAmount).toBe(0);
    expect(quiet.emberIntensity).toBe(0);
    expect(quiet.smokeIntensity).toBe(0);

    const dear = computeCueState('track2', 133.8, p, 0.3, false);
    expect(dear.coverAlignBlend).toBeCloseTo(1, 3);
    expect(dear.isMaleVoiceSection).toBe(false);

    const maleStart = computeCueState('track2', 142, p, 0.5, false);
    expect(maleStart.isMaleVoiceSection).toBe(true);
    expect(maleStart.turtleVisibility).toBe(0);

    const turtleMid = computeCueState('track2', 157.4, p, 0.5, false);
    expect(turtleMid.turtleVisibility).toBeGreaterThan(0);
    expect(turtleMid.turtleVisibility).toBeLessThan(1);

    const turtleFull = computeCueState('track2', 160, p, 0.5, false);
    expect(turtleFull.turtleVisibility).toBe(1);

    const twinFlame = computeCueState('track2', 210, p, 0.7, false);
    expect(twinFlame.twinFlameWarmth).toBeCloseTo(1, 3);

    const split = computeCueState('track2', 223.5, p, 0.4, false);
    expect(split.splitScreenLineAlpha).toBeCloseTo(0.52, 2);

    const splitAfter = computeCueState('track2', 231, p, 0.4, false);
    expect(splitAfter.splitScreenLineAlpha).toBe(0);

    const nicole = computeCueState('track2', 250, p, 0.9, false);
    expect(nicole.audioReactivityScale).toBe(0);
    expect(nicole.smokeIntensity).toBe(0);
    expect(nicole.cameraTarget.z).toBeLessThan(3.05);

    // Ember must be completely dead strictly before "I love you, too." at 271.43s.
    const beforeFinalLine = computeCueState('track2', 270.0, p, 0.5, false);
    expect(beforeFinalLine.emberIntensity).toBe(0);
    expect(beforeFinalLine.smokeIntensity).toBe(0);
    expect(beforeFinalLine.turtleVisibility).toBe(1);

    const finalSilence = computeCueState('track2', 276, p, 0.5, false);
    expect(finalSilence.isFinalSilence).toBe(true);
    expect(finalSilence.emberIntensity).toBe(0);
    expect(finalSilence.smokeIntensity).toBe(0);
    expect(finalSilence.turtleVisibility).toBe(1);
    expect(finalSilence.turtleCardVisibility).toBe(1);
  });

  it('keeps Track 1 bridge burn strictly monotonic across key samples', () => {
    const bridgePage = makeDummyPage('track1', 9, 158.18, 184.99);
    const b157 = computeCueState('track1', 157.0, bridgePage, 0.7, false);
    const b158 = computeCueState('track1', 158.33, bridgePage, 0.7, false);
    const b160 = computeCueState('track1', 160.2, bridgePage, 0.7, false);
    const b164 = computeCueState('track1', 164.0, bridgePage, 0.7, false);
    const b170 = computeCueState('track1', 170.0, bridgePage, 0.7, false);

    expect(b157.burnAmount).toBeLessThan(b158.burnAmount);
    expect(b158.burnAmount).toBeLessThan(b160.burnAmount);
    expect(b160.burnAmount).toBeLessThan(b164.burnAmount);
    expect(b164.burnAmount).toBeLessThan(b170.burnAmount);
    expect(b158.burnAmount).toBeCloseTo(0.48, 3);
    expect(b160.burnAmount).toBeCloseTo(0.58, 3);
    expect(b164.burnAmount).toBeCloseTo(0.64, 3);
    expect(b170.burnAmount).toBeCloseTo(0.68, 3);
    expect(b170.emberIntensity).toBeGreaterThan(0.62);
    expect(b170.smokeIntensity).toBeGreaterThanOrEqual(0.68);
  });

  it('turns his reply above the resting keepsakes', () => {
    const page = makeDummyPage('track2', 12, 165.0, 180.0);

    const midTurn = computeCueState('track2', page.displayStart_s + 0.55, page, 0.4, false);
    expect(midTurn.outgoingPageIndex).toBe(11);
    expect(midTurn.pageTurnOutProgress).toBeGreaterThan(0.3);
    expect(midTurn.pageTurnOutProgress).toBeLessThan(0.7);
    expect(midTurn.pageTurnProgress).toBe(0);
    expect(midTurn.turtleLift).toBe(0);

    const settled = computeCueState('track2', page.displayStart_s + 1.5, page, 0.4, false);
    expect(settled.outgoingPageIndex).toBeNull();
    expect(settled.pageTurnOutProgress).toBe(1);
    expect(settled.turtleLift).toBe(0);
    expect(settled.pageTurnProgress).toBe(0);
  });

  it('reveals turtleCardVisibility strictly after Track 2 turtle arrival with zero spoilers', () => {
    const p1 = makeDummyPage('track1', 9, 158.18, 184.99);
    const p2Early = makeDummyPage('track2', 2, 40, 60);
    const p2Reveal = makeDummyPage('track2', 11, 155, 165);

    expect(computeCueState('track1', 161, p1, 0.5, false).turtleCardVisibility).toBe(0);
    expect(computeCueState('track2', 50, p2Early, 0.5, false).turtleCardVisibility).toBe(0);
    expect(computeCueState('track2', 161, p2Reveal, 0.5, false).turtleCardVisibility).toBe(1);
  });

  it('respects reducedMotion while preserving story state', () => {
    const p1 = makeDummyPage('track1', 0, 0, 260.56);
    const p2 = makeDummyPage('track2', 0, 0, 285);
    const p2Turn = makeDummyPage('track2', 12, 165.0, 180.0);

    const t1Bridge = computeCueState('track1', 159.4, p1, 0.9, true);
    expect(t1Bridge.smokeIntensity).toBe(0);
    expect(t1Bridge.emberIntensity).toBe(0);
    expect(t1Bridge.dustIntensity).toBe(0);
    expect(t1Bridge.audioReactivityScale).toBe(0);
    expect(t1Bridge.cameraTarget).toEqual({ x: 0, y: 0, z: 3.25, rotZ: 0 });
    expect(t1Bridge.burnAmount).toBeGreaterThan(0.5);

    const t1Apology = computeCueState('track1', 135, p1, 0.9, true);
    expect(t1Apology.embossApologyAmount).toBeCloseTo(1, 3);

    const t2Cover = computeCueState('track2', 133.8, p2, 0.5, true);
    expect(t2Cover.coverAlignBlend).toBeCloseTo(1, 3);
    expect(t2Cover.smokeIntensity).toBe(0);
    expect(t2Cover.emberIntensity).toBe(0);
    expect(t2Cover.dustIntensity).toBe(0);

    const t2Turn = computeCueState('track2', 165.55, p2Turn, 0.5, true);
    expect(t2Turn.turtleLift).toBe(0);
    expect(t2Turn.outgoingPageIndex).toBeNull();
    expect(t2Turn.pageTurnOutProgress).toBe(1);
    expect(t2Turn.turtlePosOffset).toEqual({ du: 0, dv: 0, rotZ: 0 });

    const t2Split = computeCueState('track2', 223.5, p2, 0.5, true);
    expect(t2Split.turtleVisibility).toBe(1);
    expect(t2Split.splitScreenLineAlpha).toBeCloseTo(0.52, 2);
    expect(t2Split.isMaleVoiceSection).toBe(true);

    const t2Nicole = computeCueState('track2', 250, p2, 0.9, true);
    expect(t2Nicole.cameraTarget).toEqual({ x: 0, y: 0, z: 2.88, rotZ: 0 });
  });
});
