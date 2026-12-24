import { describe, expect, it } from 'vitest';
import type { LyricPage, TrackId } from '../types';
import { computeCueState } from './CueDirector';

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
  });

  it('respects reducedMotion while preserving story state', () => {
    const p1 = makeDummyPage('track1', 0, 0, 260.56);
    const p2 = makeDummyPage('track2', 0, 0, 285);

    const t1Bridge = computeCueState('track1', 159.4, p1, 0.9, true);
    expect(t1Bridge.smokeIntensity).toBe(0);
    expect(t1Bridge.emberIntensity).toBe(0);
    expect(t1Bridge.audioReactivityScale).toBe(0);
    expect(t1Bridge.cameraTarget).toEqual({ x: 0, y: 0, z: 3.25, rotZ: 0 });
    expect(t1Bridge.burnAmount).toBeGreaterThan(0.5);

    const t1Apology = computeCueState('track1', 135, p1, 0.9, true);
    expect(t1Apology.embossApologyAmount).toBeCloseTo(1, 3);

    const t2Cover = computeCueState('track2', 133.8, p2, 0.5, true);
    expect(t2Cover.coverAlignBlend).toBeCloseTo(1, 3);
    expect(t2Cover.smokeIntensity).toBe(0);
    expect(t2Cover.emberIntensity).toBe(0);

    const t2Split = computeCueState('track2', 223.5, p2, 0.5, true);
    expect(t2Split.turtleVisibility).toBe(1);
    expect(t2Split.splitScreenLineAlpha).toBeCloseTo(0.52, 2);
    expect(t2Split.isMaleVoiceSection).toBe(true);

    const t2Nicole = computeCueState('track2', 250, p2, 0.9, true);
    expect(t2Nicole.cameraTarget).toEqual({ x: 0, y: 0, z: 2.88, rotZ: 0 });
  });
});
