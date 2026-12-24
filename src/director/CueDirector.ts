import { TRACKS } from '../data/tracks';
import { isGlassDetail } from './CameraBeats';
import type { CameraTarget, CueState, LyricPage, TrackId, TurtlePosOffset } from '../types';

export const TURN_DURATION_S = 1.15;

function clamp01(value: number): number {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function pulse(start: number, peakStart: number, peakEnd: number, end: number, x: number): number {
  if (x <= start || x >= end) return 0;
  if (x < peakStart) return smoothstep(start, peakStart, x);
  if (x > peakEnd) return 1 - smoothstep(peakEnd, end, x);
  return 1;
}

function computeSheetProgress(time: number, page: LyricPage): number {
  return clamp01((time - page.displayStart_s) / Math.max(0.5, page.displayEnd_s - page.displayStart_s));
}

function computePageTurnOut(
  time: number,
  page: LyricPage,
  reducedMotion: boolean
): { outgoingPageIndex: number | null; pageTurnOutProgress: number } {
  if (page.pageIndex === 0 || reducedMotion || page.settleOnly) {
    return { outgoingPageIndex: null, pageTurnOutProgress: 1 };
  }
  // A short intake of breath gets a quicker turn. Preserve the full sweep
  // on longer instrumental rests and leave the first sung word in view.
  const lead = Math.max(0, page.start_s - page.displayStart_s);
  // A brisk turn for a quarter-second breath. Clear the new line before
  // the next entrance without cutting off the previous highlight.
  const turnDuration = page.lines.length
    ? Math.min(TURN_DURATION_S, Math.max(.25, lead / (lead < .35 ? .86 : .70)))
    : TURN_DURATION_S;
  const pageTurnOutProgress = smoothstep(
    page.displayStart_s,
    page.displayStart_s + turnDuration,
    time
  );
  const outgoingPageIndex = pageTurnOutProgress < 0.998 ? page.pageIndex - 1 : null;
  return { outgoingPageIndex, pageTurnOutProgress };
}

function cornerSettle(t: number, page: LyricPage, reduced: boolean): number {
  if (reduced || !page.settleOnly) return 0;
  const x = clamp01((t - page.displayStart_s) / 0.62);
  return (1 - x) ** 2 * (0.58 + 0.42 * Math.cos(8.0 * x));
}

function computeTrack1BridgeBurn(t: number): number {
  if (t < 158.33) return lerp(0.06, 0.48, smoothstep(155.2, 158.33, t));
  if (t < 160.2) return lerp(0.48, 0.58, smoothstep(158.33, 160.2, t));
  if (t < 164.0) return lerp(0.58, 0.64, smoothstep(160.2, 164.0, t));
  if (t < 170.0) return lerp(0.64, 0.68, smoothstep(164.0, 170.0, t));
  return lerp(.68, .706, smoothstep(170.0, 183.05, t));
}

/** Legacy helper kept for backwards compatibility; seated activePageMesh stays at 0. */
export function computePageTurnProgress(_time: number, _page: LyricPage): number {
  return 0;
}

function computeTrack1CueState(
  time: number,
  page: LyricPage,
  audioEnergy: number,
  reducedMotion: boolean
): CueState {
  const duration = TRACKS.track1.durationSec;
  const t = Math.max(0, Math.min(duration, time));
  const energy = clamp01(audioEnergy);
  const sheetProgress = computeSheetProgress(t, page);
  const { outgoingPageIndex, pageTurnOutProgress } = computePageTurnOut(t, page, reducedMotion);

  const isFinalSilence = t >= 252.23;
  const isSparseFinal = page.layoutStyle === 'sparse-final' || t >= 244.48;
  const hesitateCallActive = t >= 58.5 && t <= 59.35;

  // Opening stillness: faint ghost indentations caught in diagonal amber light.
  const embossOpeningAmount =
    t < 14.03
      ? lerp(0.58, 0.78, smoothstep(0, 10, t))
      : 0.78 * (1 - smoothstep(14.03, 24.0, t));

  // Second chorus: embossed "I'm sorry" pressure marks peak around "You never said you're sorry".
  const embossApologyAmount = pulse(121.15, 131.36, 144.51, 146.5, t);

  // Strictly monotonic burn physics per sheet across Track 1.
  let burnAmount = 0;
  let edgeBurnAmount = 0.02;
  let emberIntensity = 0;
  let smokeIntensity = 0;

  if (t < 14.03) {
    // Opening stillness.
    burnAmount = 0;
    edgeBurnAmount = 0.02;
    emberIntensity = 0;
    smokeIntensity = 0;
  } else if (t < 155.2) {
    // Outer-edge singe climbs smoothly: 0.02 (14s) -> 0.18 (55s) -> 0.38 (125s) -> 0.56 (155s).
    if (t < 55) {
      edgeBurnAmount = lerp(0.02, 0.18, smoothstep(14.03, 55, t));
    } else if (t < 125) {
      edgeBurnAmount = lerp(0.18, 0.38, smoothstep(55, 125, t));
    } else {
      edgeBurnAmount = lerp(0.38, 0.56, smoothstep(125, 155.2, t));
    }

    if (page.pageIndex >= 1) {
      if (t < 68) {
        burnAmount = sheetProgress * 0.07;
        emberIntensity = reducedMotion ? 0 : lerp(0.08, 0.22, sheetProgress);
        smokeIntensity = 0;
      } else if (t < 121) {
        burnAmount = sheetProgress * 0.11;
        emberIntensity = reducedMotion ? 0 : lerp(0.16, 0.28, sheetProgress);
        smokeIntensity = reducedMotion ? 0 : lerp(0.12, 0.24, sheetProgress);
      } else {
        burnAmount = sheetProgress * 0.16;
        emberIntensity = reducedMotion ? 0 : lerp(0.24, 0.38, sheetProgress);
        smokeIntensity = reducedMotion ? 0 : lerp(0.18, 0.32, sheetProgress);
      }
    }
  } else if (page.layoutStyle !== 'spaced' && !isSparseFinal) {
    // Bridge burn climbs strictly monotonically (pageIndex 9 holds "I kept my word enough for two").
    const bridgeBurn = computeTrack1BridgeBurn(t);
    burnAmount = page.start_s < 155.2 ? Math.max(sheetProgress * 0.16, bridgeBurn) : bridgeBurn;
    edgeBurnAmount = lerp(0.56, 0.66, smoothstep(155.2, 184.0, t));

    if (!reducedMotion) {
      if (t < 156.0) {
        emberIntensity = lerp(0.38, 0.85, smoothstep(155.2, 156.0, t));
        smokeIntensity = lerp(0.32, 0.68, smoothstep(155.2, 156.0, t));
      } else if (t < 168.0) {
        const peakCurve = pulse(156.0, 158.5, 163.5, 168.0, t);
        emberIntensity = clamp01(lerp(0.85, 0.94, peakCurve) + energy * 0.04);
        smokeIntensity =
          t < 162.0
            ? lerp(0.68, 0.85, smoothstep(156.0, 162.0, t))
            : lerp(0.85, 0.68, smoothstep(162.0, 189.06, t));
      } else {
        emberIntensity = lerp(0.85, 0.62, smoothstep(168.0, 189.06, t));
        smokeIntensity = lerp(0.85, 0.68, smoothstep(162.0, 189.06, t));
      }
    }
  } else if (!isSparseFinal) {
    // Spaced late sheets (189.06 <= t < 244.48): fresh sheet with gentle singe memory.
    burnAmount = sheetProgress * 0.04;
    edgeBurnAmount = lerp(.38, .22, smoothstep(189.06, 244.48, page.start_s));
    emberIntensity = reducedMotion ? 0 : 0.1 * (1 - smoothstep(189.0, 232.0, t));
    smokeIntensity = reducedMotion ? 0 : 0.08 * (1 - smoothstep(189.0, 224.0, t));
  } else {
    // Final sparse sheet (t >= 244.48, "Why am I crying?").
    burnAmount = 0;
    edgeBurnAmount = 0.18;
    emberIntensity = 0;
    smokeIntensity = 0;
  }

  // Diagonal warm amber shaft glides gently in the opening and settles completely still at 252.23s.
  const introGlide = (1 - smoothstep(5, 14.03, t)) * .135;
  const windowOffset = reducedMotion ? 0 :
    .278 * (1 - smoothstep(.85, 14.03, t)) - .053 * pulse(153, 159, 174, 190, t)
    + .026 * Math.sin(t * .052) * (1 - smoothstep(234, 249, t));
  const lightShaftAngle =
    reducedMotion || isFinalSilence ? 0.58 : 0.58 + introGlide + Math.sin(t * 0.05) * 0.025;
  const lightShaftWarmth = clamp01(
    0.78 +
      pulse(154, 159, 165, 174, t) * 0.16 -
      smoothstep(189.06, 250, t) * 0.24 +
      (reducedMotion || isFinalSilence ? 0 : energy * 0.04)
  );
  const ambientCoolness = clamp01(
    0.16 + smoothstep(189.06, 248, t) * 0.22 + (isFinalSilence ? 0.04 : 0)
  );

  // Capillary teardrop stain rises near the bottom of the almost-blank final sheet.
  // The drop beads as she reaches the last word, then wicks into the stock.
  const teardropAlpha = reducedMotion ? (t >= 252.23 ? 1 : 0)
    : .56 * smoothstep(251.56, 251.82, t) + .44 * smoothstep(251.82, 254.35, t);

  const dustIntensity = reducedMotion
    ? 0
    : isFinalSilence
      ? 0.28
      : t >= 155.2 && t < 189.06
        ? 1.0
        : 0.85;

  const audioReactivityScale =
    reducedMotion || isFinalSilence
      ? 0
      : isSparseFinal
        ? 0.22
        : t < 14.03
          ? 0.18
          : 0.75;

  const cameraTarget: CameraTarget = reducedMotion
    ? { x: 0, y: 0, z: 3.25, rotZ: 0 }
    : isSparseFinal
      ? {
          x: lerp(0.02, 0, smoothstep(244.48, 252.23, t)),
          y: lerp(-0.02, -0.01, smoothstep(244.48, 252.23, t)),
          z: lerp(3.26, 3.16, smoothstep(244.48, 252.23, t)),
          rotZ: lerp(-0.006, 0, smoothstep(244.48, 252.23, t)),
        }
      : {
          x: Math.sin(t * 0.07) * 0.045,
          y: Math.cos(t * 0.055) * 0.03 - pulse(156, 159.5, 164, 170, t) * 0.04,
          z:
            3.28 -
            pulse(156, 159.5, 164, 171, t) * 0.16 +
            smoothstep(189.06, 232, t) * 0.08 -
            (t < 14.03 ? 0.06 * (1 - smoothstep(0, 14.03, t)) : 0),
          rotZ: Math.sin(t * 0.045) * 0.012,
        };

  return {
    trackId: 'track1',
    time: t,
    pageIndex: page.pageIndex,
    outgoingPageIndex,
    pageTurnOutProgress,
    cornerSettle: cornerSettle(t, page, reducedMotion),
    burnAmount: clamp01(burnAmount),
    edgeBurnAmount: clamp01(edgeBurnAmount),
    emberIntensity: clamp01(emberIntensity),
    smokeIntensity: clamp01(smokeIntensity),
    lightShaftAngle,
    windowOffset,
    lightShaftWarmth,
    ambientCoolness,
    embossApologyAmount: clamp01(embossApologyAmount),
    embossOpeningAmount: clamp01(embossOpeningAmount),
    coverAlignBlend: 0,
    turtleVisibility: 0,
    turtleLift: 0,
    turtlePosOffset: { du: 0, dv: 0, rotZ: 0 },
    turtleCardVisibility: 0,
    turtleGlow: 0,
    twinFlameWarmth: 0,
    splitScreenLineAlpha: 0,
    dustIntensity,
    audioReactivityScale,
    cameraTarget,
    hesitateCallActive,
    spacebarGapActive: false,
    isMaleVoiceSection: false,
    pageTurnProgress: 0,
    teardropAlpha: clamp01(teardropAlpha),
    isFinalSilence,
    isQuietPassage: false,
    pageTime: t - page.start_s,
    glassDetail: false,
  };
}

function computeTrack2CueState(
  time: number,
  page: LyricPage,
  audioEnergy: number,
  reducedMotion: boolean
): CueState {
  const duration = TRACKS.track2.durationSec;
  const t = Math.max(0, Math.min(duration, time));
  const energy = clamp01(audioEnergy);
  const sheetProgress = computeSheetProgress(t, page);
  const { outgoingPageIndex, pageTurnOutProgress } = computePageTurnOut(t, page, reducedMotion);

  const isQuietPassage = t >= 66.26 && t <= 92.61;
  const isMaleVoiceSection = t >= 135.99;
  const isSpokenOutro = t >= 243.95;
  const isFinalSilence = t >= 272.26;
  const spacebarGapActive = t >= 23.7 && t <= 25.4;

  // "Dear anyone" matches Dear-Anyone.jpg framing and lighting around 132.40–135.40s.
  const coverAlignBlend = pulse(132.0, 133.1, 134.5, 135.6, t);

  // Teeny Turtle & Keepsake Card reveals (strictly 0 on Track 1 & early Track 2).
  const turtleVisibility = t < 155.8 ? 0 : t >= 159.2 ? 1 : smoothstep(155.8, 159.2, t);
  const turtleCardVisibility = t < 156.4 ? 0 : t >= 160.8 ? 1 : smoothstep(156.4, 160.8, t);

  // Twin-flame warmth ("My Isis, my other flame") peaks around 207.5–212.5s.
  const twinFlameWarmth = pulse(202.06, 207.5, 212.5, 216.2, t);

  // Subtle vertical hairline split-screen divider ("split screen" 218.50–229.00s).
  const splitScreenLineAlpha = pulse(218.5, 221.2, 225.8, 229.0, t) * 0.52;

  // Internal glass refraction glow accompanies the turtle and brightens during the twin flame.
  const turtleGlow =
    turtleVisibility <= 0
      ? 0
      : clamp01(turtleVisibility * (0.34 + twinFlameWarmth * 0.52 + (isSpokenOutro ? 0.14 : 0)));

  // Once the gift has landed it rests on the lower backing sheet. His
  // shorter notes turn above it without tossing the glass or the sleeve.
  const arrivalLift = turtleVisibility > 0 && turtleVisibility < 1 ? (1 - turtleVisibility) * .55 : 0;
  const turtleLift = reducedMotion ? 0 : arrivalLift;

  // Calm resting pose offset choreography across Track 2.
  let turtlePosOffset: TurtlePosOffset;
  if (reducedMotion || turtleVisibility <= 0) {
    turtlePosOffset = { du: 0, dv: 0, rotZ: 0 };
  } else if (isSpokenOutro) {
    const settle = smoothstep(243.95, 248.0, t);
    const prevDu = Math.sin((243.95 - 155.8) * 0.14) * 0.015;
    const prevRotZ = Math.sin((243.95 - 155.8) * 0.11) * 0.03;
    turtlePosOffset = {
      du: lerp(prevDu, 0.0, settle),
      dv: lerp(0.012, 0.018, settle),
      rotZ: lerp(prevRotZ, -0.06, settle),
    };
  } else {
    turtlePosOffset = {
      du: Math.sin((t - 155.8) * 0.14) * 0.015,
      dv: 0.012,
      rotZ: Math.sin((t - 155.8) * 0.11) * 0.03,
    };
  }

  // Cool petrol opening (0–38.45s) softens into warmth after 135.99s.
  // The window falls into blue shade in the first voice. A thin shaft
  // returns along the handwritten title and opens as the reply arrives.
  const quiet = pulse(57, 69, 88, 99, t);
  const dawn = smoothstep(123, 142, t);
  const ambientCoolness = clamp01(
    .75 + .25 * quiet - .16 * smoothstep(90, 124, t) - .53 * dawn
  );
  const windowOffset = reducedMotion ? 0 :
    -.098 * (1 - smoothstep(0, 34, t)) + .079 * quiet -
    .068 * pulse(133, 144, 151, 159, t) + .026 * pulse(201, 208, 220, 240, t);
  const lightShaftWarmth = clamp01(
    .31 - quiet * .23 + dawn * .48 + twinFlameWarmth * .2 +
    .135 * smoothstep(238, 267, t) + (reducedMotion || isSpokenOutro ? 0 : energy * .037)
  );

  // Strictly monotonic per-sheet burn physics across Track 2.
  let burnAmount = 0;
  let edgeBurnAmount = 0;
  let emberIntensity = 0;
  let smokeIntensity = 0;

  if (isQuietPassage) {
    // Darkest quiet passage (66.26–92.61s): absolute stillness.
    burnAmount = 0;
    edgeBurnAmount = 0;
    emberIntensity = 0;
    smokeIntensity = 0;
  } else if (t < 66.26) {
    burnAmount = 0;
    edgeBurnAmount = lerp(0.03, 0.14, smoothstep(10, 62, t));
    emberIntensity = 0;
    smokeIntensity = 0;
  } else if (t < 105.7) {
    burnAmount = 0;
    edgeBurnAmount = lerp(0.06, 0.12, smoothstep(92.61, 105.7, t));
    emberIntensity = 0;
    smokeIntensity = 0;
  } else if (page.start_s < 132 && t < 135.4) {
    // Chorus 2: strictly monotonic gentle corner warmth per sheet.
    burnAmount = 0.04 + sheetProgress * 0.16;
    edgeBurnAmount = lerp(0.12, 0.22, smoothstep(105.7, 132.4, t));
    emberIntensity = reducedMotion ? 0 : lerp(0.16, 0.28, sheetProgress);
    smokeIntensity = reducedMotion ? 0 : lerp(0.1, 0.18, sheetProgress);
  } else if (t < 135.4) {
    // "Dear anyone" cover alignment sheet.
    burnAmount = 0;
    edgeBurnAmount = 0.12;
    emberIntensity = 0;
    smokeIntensity = 0;
  } else if (t < 189.4) {
    burnAmount = 0;
    edgeBurnAmount = lerp(0.12, 0.26, smoothstep(135.4, 189.4, t));
    emberIntensity = 0;
    smokeIntensity = 0;
  } else if (page.start_s >= 189 && page.start_s < 215.8) {
    // Twin-flame warmth: strictly monotonic gentle corner burn per sheet.
    burnAmount = sheetProgress * 0.183;
    edgeBurnAmount = lerp(0.26, 0.3, smoothstep(189.4, 216.2, t));
    emberIntensity = reducedMotion ? 0 : lerp(0.24, 0.42, sheetProgress);
    smokeIntensity = reducedMotion ? 0 : lerp(0.16, 0.26, sheetProgress);
  } else if (t < 243.95) {
    burnAmount = 0;
    edgeBurnAmount = lerp(0.28, 0.2, smoothstep(216.2, 243.95, t));
    emberIntensity = reducedMotion ? 0 : 0.08 * (1 - smoothstep(216.2, 243.95, t));
    smokeIntensity = 0;
  } else {
    // Spoken "Nicole." outro & closing: ember strictly 0 well before 269.5s / "I love you, too." (271.43s).
    burnAmount = 0;
    edgeBurnAmount = lerp(0.2, 0.1, smoothstep(243.95, 271.0, t));
    emberIntensity = 0;
    smokeIntensity = 0;
  }

  const dustIntensity = reducedMotion
    ? 0
    : isQuietPassage || isFinalSilence
      ? 0.28
      : t >= 189.4 && t < 216.2
        ? 1.0
        : 0.85;

  const audioReactivityScale =
    reducedMotion || isSpokenOutro || isFinalSilence
      ? 0
      : isQuietPassage
        ? 0.25
        : t < 38.45
          ? 0.45
          : 0.72;

  const lightShaftAngle = reducedMotion
    ? 0.56
    : lerp(.56 + quiet * .219 - .045 * dawn, .39, coverAlignBlend)
      + Math.sin(t * .04) * .023 * (1 - smoothstep(237, 244, t));

  let cameraTarget: CameraTarget;
  if (reducedMotion) {
    cameraTarget = {
      x: 0,
      y: 0,
      z: isSpokenOutro ? 2.88 : 3.25,
      rotZ: 0,
    };
  } else if (t >= 239) {
    // Settle before his first spoken word without a one-frame lens jump.
    const still = smoothstep(239,243.95,t);
    cameraTarget = {
      x: lerp(Math.sin(t * .055) * .04, 0, still),
      y: lerp(Math.cos(t * .045) * .025, -.02, still),
      z: t < 243.95 ? lerp(3.24, 3.02, still) : lerp(3.02, 2.84, smoothstep(243.95, 267.18, t)),
      rotZ: lerp(Math.sin(t * .035) * .01, 0, still),
    };
  } else if (coverAlignBlend > 0.01) {
    cameraTarget = {
      x: lerp(Math.sin(t * 0.06) * 0.03, 0, coverAlignBlend),
      y: lerp(Math.cos(t * 0.05) * 0.02, 0.01, coverAlignBlend),
      z: lerp(3.2, 3.12, coverAlignBlend),
      rotZ: lerp(Math.sin(t * 0.04) * 0.01, -0.025, coverAlignBlend),
    };
  } else if (isMaleVoiceSection) {
    // Wider, warmer perspective once he answers at 135.99s.
    cameraTarget = {
      x: Math.sin(t * 0.055) * 0.04,
      y: Math.cos(t * 0.045) * 0.025,
      z: lerp(3.2, 3.44, smoothstep(135.99, 172.0, t)) - smoothstep(218, 243.95, t) * 0.22,
      rotZ: Math.sin(t * 0.035) * 0.01,
    };
  } else {
    // Close & cool opening framing.
    cameraTarget = {
      x: Math.sin(t * 0.05) * 0.025,
      y: Math.cos(t * 0.04) * 0.02,
      z: lerp(3.02, 3.24, smoothstep(0, 66, t)),
      rotZ: Math.sin(t * 0.03) * 0.008,
    };
  }

  return {
    trackId: 'track2',
    time: t,
    pageIndex: page.pageIndex,
    outgoingPageIndex,
    pageTurnOutProgress,
    cornerSettle: cornerSettle(t, page, reducedMotion),
    burnAmount: clamp01(burnAmount),
    edgeBurnAmount: clamp01(edgeBurnAmount),
    emberIntensity: clamp01(emberIntensity),
    smokeIntensity: clamp01(smokeIntensity),
    lightShaftAngle,
    windowOffset,
    lightShaftWarmth,
    ambientCoolness,
    embossApologyAmount: 0,
    embossOpeningAmount: 0,
    coverAlignBlend: clamp01(coverAlignBlend),
    turtleVisibility: clamp01(turtleVisibility),
    turtleLift,
    turtlePosOffset,
    turtleCardVisibility: clamp01(turtleCardVisibility),
    turtleGlow: clamp01(turtleGlow),
    twinFlameWarmth: clamp01(twinFlameWarmth),
    splitScreenLineAlpha: clamp01(splitScreenLineAlpha),
    dustIntensity,
    audioReactivityScale,
    cameraTarget,
    hesitateCallActive: false,
    spacebarGapActive,
    isMaleVoiceSection,
    pageTurnProgress: 0,
    teardropAlpha: 0,
    isFinalSilence,
    isQuietPassage,
    pageTime: t - page.start_s,
    glassDetail: !reducedMotion && isGlassDetail(page),
  };
}

export function computeCueState(
  trackId: TrackId,
  time: number,
  page: LyricPage,
  audioEnergy: number,
  reducedMotion: boolean
): CueState {
  if (trackId === 'track1') {
    return computeTrack1CueState(time, page, audioEnergy, reducedMotion);
  }
  return computeTrack2CueState(time, page, audioEnergy, reducedMotion);
}
