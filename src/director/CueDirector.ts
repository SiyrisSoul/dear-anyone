import { TRACKS } from '../data/tracks';
import type { CameraTarget, CueState, LyricPage, TrackId } from '../types';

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

export function computePageTurnProgress(time: number, page: LyricPage): number {
  const duration = TRACKS[page.trackId].durationSec;
  // Do not turn away from the final sheet of a track.
  if (page.displayEnd_s >= duration - 0.05) {
    return 0;
  }
  const pageSpan = Math.max(0.01, page.displayEnd_s - page.displayStart_s);
  const turnWindow = Math.min(0.85, pageSpan * 0.25);
  return smoothstep(page.displayEnd_s - turnWindow, page.displayEnd_s, time);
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

  const isFinalSilence = t >= 252.23;
  const isSparseFinal = t >= 244.48;
  const hesitateCallActive = t >= 58.5 && t <= 59.35;

  // Opening stillness: faint ghost indentations caught in diagonal amber light.
  const embossOpeningAmount =
    t < 14.03
      ? lerp(0.58, 0.78, smoothstep(0, 10, t))
      : 0.78 * (1 - smoothstep(14.03, 24.0, t));

  // Second chorus: embossed "I'm sorry" pressure marks peak around "You never said you're sorry".
  const embossApologyAmount = pulse(121.15, 131.36, 139.0, 146.5, t);

  // Bridge burn accelerates through lower-right corner around "I kept my word enough for two" (158.33–160.24s).
  let burnAmount = 0;
  if (t >= 155.2 && t <= 171.0) {
    burnAmount = pulse(155.2, 160.2, 163.4, 171.0, t) * 0.58;
  } else if (t >= 189.06 && t < 244.48) {
    burnAmount = 0.08 * (1 - smoothstep(236, 244.48, t));
  }

  // Slow outer-edge burn climbs gently through the chorus & bridge, lingering softly after 189s.
  const edgeBurnAmount = isSparseFinal
    ? lerp(0.32, 0.24, smoothstep(244.48, 258.0, t))
    : lerp(0.03, 0.56, smoothstep(32, 164, t)) - 0.14 * smoothstep(189.06, 232, t);

  // Ember seam glows intensely during bridge burn, then cools cleanly to 0 before final sheet (244.48s).
  const rawEmber =
    pulse(154.0, 158.33, 161.4, 168.5, t) * 0.94 +
    pulse(120.5, 128.0, 139.0, 147.0, t) * 0.16 +
    pulse(168.5, 172.0, 224.0, 242.0, t) * 0.12;
  const emberBoost = !reducedMotion && rawEmber > 0.2 ? energy * 0.06 : 0;
  const emberIntensity = reducedMotion ? 0 : clamp01(rawEmber + emberBoost);

  // Sparse rising smoke wisps follow the active bridge burn and die out cleanly afterward.
  const rawSmoke = pulse(155.5, 158.5, 161.5, 170.5, t) * 0.78;
  const smokeIntensity = reducedMotion ? 0 : clamp01(rawSmoke);

  // Diagonal warm amber shaft glides gently in the opening and settles calmly at the end.
  const introGlide = t < 14.03 ? Math.sin(t * 0.24) * 0.06 : 0;
  const lightShaftAngle = reducedMotion ? 0.58 : 0.58 + introGlide + Math.sin(t * 0.05) * 0.025;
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
  const teardropAlpha = smoothstep(245.2, 254.0, t) * 0.85;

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
          x: lerp(0.02, 0, smoothstep(244.48, 254, t)),
          y: lerp(-0.02, -0.01, smoothstep(244.48, 254, t)),
          z: lerp(3.26, 3.16, smoothstep(244.48, 255, t)),
          rotZ: lerp(-0.006, 0, smoothstep(244.48, 254, t)),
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
    burnAmount: clamp01(burnAmount),
    edgeBurnAmount: clamp01(edgeBurnAmount),
    emberIntensity,
    smokeIntensity,
    lightShaftAngle,
    lightShaftWarmth,
    ambientCoolness,
    embossApologyAmount: clamp01(embossApologyAmount),
    embossOpeningAmount: clamp01(embossOpeningAmount),
    coverAlignBlend: 0,
    turtleVisibility: 0,
    turtleGlow: 0,
    twinFlameWarmth: 0,
    splitScreenLineAlpha: 0,
    audioReactivityScale,
    cameraTarget,
    hesitateCallActive,
    spacebarGapActive: false,
    isMaleVoiceSection: false,
    pageTurnProgress: computePageTurnProgress(t, page),
    teardropAlpha: clamp01(teardropAlpha),
    isFinalSilence,
    isQuietPassage: false,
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

  const isQuietPassage = t >= 66.26 && t <= 92.61;
  const isMaleVoiceSection = t >= 135.99;
  const isSpokenOutro = t >= 243.95;
  const isFinalSilence = t >= 272.26;
  const spacebarGapActive = t >= 23.7 && t <= 25.4;

  // "Dear anyone" matches Dear-Anyone.jpg framing and lighting around 132.40–135.40s.
  const coverAlignBlend = pulse(132.0, 133.1, 134.5, 135.6, t);

  // Glass turtle reveals smoothly at "How'd that little glass turtle" (155.80–159.0s) and stays through EOF.
  const turtleVisibility = t < 155.8 ? 0 : t >= 159.0 ? 1 : smoothstep(155.8, 159.0, t);

  // Twin-flame warmth ("My Isis, my other flame") peaks around 207.5–212.5s.
  const twinFlameWarmth = pulse(202.06, 207.5, 212.5, 216.2, t);

  // Subtle vertical hairline split-screen divider ("split screen" 218.50–229.00s).
  const splitScreenLineAlpha = pulse(218.5, 221.2, 225.8, 229.0, t) * 0.52;

  // Internal glass refraction glow accompanies the turtle and brightens during the twin flame.
  const turtleGlow =
    turtleVisibility <= 0
      ? 0
      : clamp01(turtleVisibility * (0.34 + twinFlameWarmth * 0.52 + (isSpokenOutro ? 0.14 : 0)));

  // Cool petrol opening (0–38.45s) softens into warmth after 135.99s.
  const ambientCoolness = clamp01(
    0.72 * (1 - smoothstep(38.0, 155.0, t)) +
      (isQuietPassage ? 0.14 * pulse(66.26, 72.0, 86.0, 92.61, t) : 0)
  );

  const lightShaftWarmth = isQuietPassage
    ? 0.36
    : clamp01(
        0.38 +
          smoothstep(132.4, 158.0, t) * 0.4 +
          twinFlameWarmth * 0.2 +
          (isSpokenOutro ? 0.08 : 0) +
          (reducedMotion || isSpokenOutro ? 0 : energy * 0.04)
      );

  // Strict stillness during quiet passage (66.26–92.61s) and clean cool-down before "I love you, too." (271.43s).
  let burnAmount = 0;
  let edgeBurnAmount = 0;
  let emberIntensity = 0;
  let smokeIntensity = 0;

  if (!isQuietPassage) {
    burnAmount =
      pulse(105.7, 118.0, 128.0, 132.1, t) * 0.24 +
      pulse(189.4, 205.0, 214.0, 220.0, t) * 0.22;

    if (t < 66.26) {
      edgeBurnAmount = lerp(0.04, 0.16, smoothstep(10, 62, t));
    } else if (t > 92.61 && t < 243.95) {
      edgeBurnAmount = lerp(0.08, 0.28, smoothstep(93, 185, t));
    } else if (t >= 243.95) {
      edgeBurnAmount = lerp(0.24, 0.12, smoothstep(243.95, 271.0, t));
    }

    // Ember strictly dies to 0 by 269.5s (well before "I love you, too." at 271.43s).
    const rawEmber =
      t >= 269.5
        ? 0
        : pulse(110.0, 120.0, 128.5, 132.1, t) * 0.18 +
          pulse(198.0, 206.0, 213.5, 220.0, t) * 0.36 +
          pulse(220.0, 232.0, 260.0, 269.5, t) * 0.08 * (1 - smoothstep(265.0, 269.5, t));

    emberIntensity = reducedMotion ? 0 : clamp01(rawEmber);

    // Zero smoke during quiet passage, spoken "Nicole." outro, and after 269.5s.
    const rawSmoke =
      isSpokenOutro || t >= 269.5 ? 0 : pulse(203.0, 207.5, 212.5, 217.5, t) * 0.24;
    smokeIntensity = reducedMotion ? 0 : clamp01(rawSmoke);
  }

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
    : lerp(0.56, 0.52, coverAlignBlend) + Math.sin(t * 0.04) * (isSpokenOutro ? 0 : 0.02);

  let cameraTarget: CameraTarget;
  if (reducedMotion) {
    cameraTarget = {
      x: 0,
      y: 0,
      z: isSpokenOutro ? 2.88 : 3.25,
      rotZ: 0,
    };
  } else if (isSpokenOutro) {
    // Intimate close framing, zero drift during spoken "Nicole." & final line.
    cameraTarget = {
      x: 0,
      y: -0.02,
      z: lerp(3.02, 2.84, smoothstep(243.95, 267.18, t)),
      rotZ: 0,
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
    burnAmount: clamp01(burnAmount),
    edgeBurnAmount: clamp01(edgeBurnAmount),
    emberIntensity,
    smokeIntensity,
    lightShaftAngle,
    lightShaftWarmth,
    ambientCoolness,
    embossApologyAmount: 0,
    embossOpeningAmount: 0,
    coverAlignBlend: clamp01(coverAlignBlend),
    turtleVisibility: clamp01(turtleVisibility),
    turtleGlow: clamp01(turtleGlow),
    twinFlameWarmth: clamp01(twinFlameWarmth),
    splitScreenLineAlpha: clamp01(splitScreenLineAlpha),
    audioReactivityScale,
    cameraTarget,
    hesitateCallActive: false,
    spacebarGapActive,
    isMaleVoiceSection,
    pageTurnProgress: computePageTurnProgress(t, page),
    teardropAlpha: 0,
    isFinalSilence,
    isQuietPassage,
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
