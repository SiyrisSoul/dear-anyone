import './styles/main.css';

import { AudioClock } from './audio/AudioClock.ts';
import { getBindingClothTextures } from './canvas/PaperGrain.ts';
import { PageTextureRenderer } from './canvas/PageTextureRenderer.ts';
import {
  loadTimingCalibration,
  resetTimingCalibration,
  saveTimingCalibration,
} from './data/timingOverrides.ts';
import { TRACK_LIST, TRACKS } from './data/tracks.ts';
import { computeCueState } from './director/CueDirector.ts';
import {
  applyTimingCalibration,
  buildTrackTranscript,
  findActiveLineIndexAt,
  findActivePageIndexAt,
} from './lyrics/alignment.ts';
import { JournalScene } from './scene/JournalScene.ts';
import type {
  AppMode,
  CueState,
  QualityTier,
  RawAlignmentJson,
  TimingCalibration,
  TrackId,
  TrackTranscript,
} from './types.ts';
import { Controls } from './ui/Controls.ts';
import { FallbackView } from './ui/FallbackView.ts';
import { TranscriptDrawer } from './ui/TranscriptDrawer.ts';

function detectInitialQualityTier(): QualityTier {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  const isMobile = window.matchMedia('(max-width: 640px)').matches || /iPhone|iPad|Android/i.test(navigator.userAgent);
  const cores = navigator.hardwareConcurrency || 4;
  if (isMobile) {
    return cores >= 6 && dpr >= 2 ? 'medium' : 'low';
  }
  if (cores >= 8 && Math.max(vw, vh) * dpr >= 2560) {
    return 'ultra';
  }
  return cores >= 4 ? 'high' : 'medium';
}

function getPageTextureDimensions(
  viewportWidth: number,
  viewportHeight: number,
  qualityTier: QualityTier
): { widthPx: number; heightPx: number } {
  const isPortrait = viewportHeight > viewportWidth;
  if (isPortrait) {
    const w = qualityTier === 'ultra' || qualityTier === 'high' ? 1280 : qualityTier === 'medium' ? 1152 : 1024;
    return { widthPx: w, heightPx: w };
  }
  if (qualityTier === 'ultra') {
    const target = viewportWidth >= 1920 ? 2560 : 2048;
    return { widthPx: target, heightPx: target };
  }
  if (qualityTier === 'high') return { widthPx: 1792, heightPx: 1792 };
  if (qualityTier === 'medium') return { widthPx: 1408, heightPx: 1408 };
  return { widthPx: 1024, heightPx: 1024 };
}

function getTurtleUvForViewport(
  viewportWidth: number,
  viewportHeight: number,
  isFinalPage: boolean
): { u: number; v: number } {
  const isPortrait = viewportHeight > viewportWidth;
  if (isFinalPage) {
    return isPortrait ? { u: 0.56, v: 0.27 } : { u: 0.58, v: 0.26 };
  }
  return isPortrait ? { u: 0.58, v: 0.22 } : { u: 0.57, v: 0.23 };
}

async function fetchTrackData(trackId: TrackId): Promise<TrackTranscript> {
  const meta = TRACKS[trackId];
  const [jsonRes, txtRes] = await Promise.all([
    fetch(meta.lyricsJsonUrl),
    fetch(meta.lyricsTxtUrl),
  ]);
  if (!jsonRes.ok || !txtRes.ok) {
    throw new Error(`Failed to load lyric data for ${meta.title}`);
  }
  const rawJson = (await jsonRes.json()) as RawAlignmentJson;
  const cleanTxt = await txtRes.text();
  return buildTrackTranscript(meta, rawJson, cleanTxt);
}

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app');
  if (!appEl) return;

  // Check WebGL2 upfront so fallback path doesn't wait unnecessarily
  if (!JournalScene.isWebGL2Supported()) {
    const [rawT1, rawT2] = await Promise.all([fetchTrackData('track1'), fetchTrackData('track2')]);
    const cal = loadTimingCalibration();
    new FallbackView(appEl, {
      tracks: TRACK_LIST,
      transcripts: {
        track1: applyTimingCalibration(rawT1, cal),
        track2: applyTimingCalibration(rawT2, cal),
      },
    });
    return;
  }

  // App state
  let mode: AppMode = 'cover';
  let trackId: TrackId = 'track1';
  let playBoth = true;
  let reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let qualityTier: QualityTier = detectInitialQualityTier();
  let viewportWidth = window.innerWidth;
  let viewportHeight = window.innerHeight;
  let lastPageIndex = -1;
  let lastUnderPageKey = '';
  let lastOutgoingPageKey = '';
  let lastMinLyricCssPx = 20;
  let lastTimeSec = 0;
  let endedPromptVisible = false;
  let rafId: number | null = null;
  let lastFrameMs = performance.now();
  let wakeUntilMs = performance.now() + 2600;
  let disposed = false;

  // Mount canvas stage container immediately behind boot curtain
  const stageEl = document.createElement('div');
  stageEl.className = 'journal-stage';
  appEl.appendChild(stageEl);

  // Temporary placeholders until transcripts resolve
  let rawTranscripts!: Record<TrackId, TrackTranscript>;
  let calibration: TimingCalibration = loadTimingCalibration();
  let transcripts!: Record<TrackId, TrackTranscript>;

  // Create scene immediately so cover texture & GPU environment warm up during boot
  const scene = new JournalScene(
    stageEl,
    qualityTier,
    () => {
      controls?.showNotice('Graphics context paused — restoring journal…', 6000);
    },
    () => {
      controls?.showNotice('Journal surface restored.', 2200);
      lastPageIndex = -1;
      lastUnderPageKey = '';
      lastOutgoingPageKey = '';
      wake(1200);
      renderFrame(true);
    }
  );
  scene.resize(viewportWidth, viewportHeight);

  // Audio master clock
  const audio = new AudioClock({
    onPlayStateChange: (playing) => {
      controls?.setPlaying(playing);
      if (playing) {
        endedPromptVisible = false;
        controls?.hideEndedPrompt();
        wake(1500);
      }
      startLoopIfNeeded();
    },
    onEnded: () => {
      handleTrackEnded();
    },
    onTimeUpdate: (timeSec, durationSec) => {
      controls?.setTime(timeSec, durationSec);
      syncCalibrationReadout(timeSec);
      transcriptDrawer?.updateTime(timeSec);
      if (!audio.isPaused()) wake(400);
    },
    onError: (msg) => {
      controls?.showNotice(msg, 5000);
    },
    onAutoplayBlocked: () => {
      controls?.showNotice('Tap play to begin audio.', 4000);
      wake(400);
    },
    onAudioInterrupt: () => {
      controls?.showNotice('Playback paused — tap play to resume.', 4000);
    },
  });

  // Controls & Boot Curtain mounted right away for an immediate cinematic loading screen
  const controls = new Controls(appEl, {
    tracks: TRACK_LIST,
    volumeControlSupported: audio.canControlVolume(),
    callbacks: {
      onOpenJournal: () => {
        void openJournal(trackId, true);
      },
      onSelectTrack: (selectedId, opts) => {
        if (opts?.openJournal || mode === 'playing') {
          void switchTrack(selectedId, 0, opts?.autoPlay ?? !audio.isPaused(), true);
        } else {
          trackId = selectedId;
          controls.setTrack(trackId);
          transcriptDrawer?.setDisplayedTrack(trackId);
          transcriptDrawer?.setPlayingTrack(trackId);
        }
      },
      onTogglePlay: () => {
        audio.unlockAudio();
        if (mode === 'cover') {
          void openJournal(trackId, true);
          return;
        }
        endedPromptVisible = false;
        controls.hideEndedPrompt();
        void audio.togglePlay();
        wake(600);
      },
      onPrevTrack: () => {
        const curTime = audio.getTime();
        if (curTime > 4) {
          seekTo(0);
        } else {
          void switchTrack('track1', 0, !audio.isPaused(), true);
        }
      },
      onNextTrack: () => {
        void switchTrack('track2', 0, !audio.isPaused(), true);
      },
      onSeek: (timeSec) => {
        seekTo(timeSec);
      },
      onSeekRelative: (deltaSec) => {
        seekTo(audio.getTime() + deltaSec);
      },
      onVolumeChange: (vol) => {
        audio.setVolume(vol);
        controls.setVolume(audio.getVolume(), audio.isMuted());
      },
      onToggleMute: () => {
        audio.setMuted(!audio.isMuted());
        controls.setVolume(audio.getVolume(), audio.isMuted());
      },
      onTogglePlayBoth: () => {
        playBoth = !playBoth;
        controls.setPlayBoth(playBoth);
      },
      onToggleTranscript: () => {
        if (!transcriptDrawer) return;
        const nextOpen = !transcriptDrawer.isOpen();
        transcriptDrawer.setDisplayedTrack(trackId);
        transcriptDrawer.setOpen(nextOpen);
        controls.setTranscriptOpen(nextOpen);
      },
      onToggleReducedMotion: () => {
        setReducedMotion(!reducedMotion);
      },
      onReturnToCover: () => {
        returnToCover();
      },
      onReplay: () => {
        endedPromptVisible = false;
        controls.hideEndedPrompt();
        audio.unlockAudio();
        seekTo(0);
        void audio.play();
      },
      onContinueToNext: () => {
        endedPromptVisible = false;
        controls.hideEndedPrompt();
        audio.unlockAudio();
        void switchTrack('track2', 0, true, true);
      },
      onTrackOffsetChange: (tid, offsetMs) => {
        calibration = {
          ...calibration,
          [tid]: {
            ...calibration[tid],
            offsetSec: offsetMs / 1000,
          },
        };
        applyAndSaveCalibration();
      },
      onPhraseOffsetChange: (tid, lineIndex, offsetMs) => {
        const nextPhrases = { ...calibration[tid].phraseOffsets };
        if (offsetMs === 0) {
          delete nextPhrases[lineIndex];
        } else {
          nextPhrases[lineIndex] = offsetMs / 1000;
        }
        calibration = {
          ...calibration,
          [tid]: {
            ...calibration[tid],
            phraseOffsets: nextPhrases,
          },
        };
        applyAndSaveCalibration();
      },
      onResetCalibration: (tid) => {
        calibration = {
          ...calibration,
          [tid]: { offsetSec: 0, phraseOffsets: {} },
        };
        if (
          tid === 'track1' &&
          Object.keys(calibration.track2.phraseOffsets).length === 0 &&
          calibration.track2.offsetSec === 0
        ) {
          calibration = resetTimingCalibration();
        }
        applyAndSaveCalibration();
      },
    },
  });

  controls.setBootProgress(0.18, 'Preparing paper & ink…');

  // Stage 1: Load both exact transcripts
  const [rawT1, rawT2] = await Promise.all([
    fetchTrackData('track1'),
    fetchTrackData('track2'),
  ]);
  rawTranscripts = { track1: rawT1, track2: rawT2 };
  transcripts = {
    track1: applyTimingCalibration(rawT1, calibration),
    track2: applyTimingCalibration(rawT2, calibration),
  };

  if (import.meta.env.DEV) {
    for (const tid of ['track1', 'track2'] as const) {
      if (transcripts[tid].discrepancies.length > 0) {
        console.info(`[Dear Anyone] ${tid} alignment discrepancies:`, transcripts[tid].discrepancies);
      }
    }
  }

  controls.setBootProgress(0.48, 'Stitching binding…');

  // Stage 2: Initialize paper/ink renderer & cloth spine textures
  const pageRenderer = new PageTextureRenderer();
  const bindingTex = getBindingClothTextures(512);
  scene.setBindingTextures(bindingTex.albedoCanvas, bindingTex.bumpCanvas);

  // Transcript drawer
  const transcriptDrawer = new TranscriptDrawer(appEl, {
    tracks: TRACK_LIST,
    transcripts,
    callbacks: {
      onSelectTrack: (selectedId) => {
        transcriptDrawer.setDisplayedTrack(selectedId);
      },
      onSeekLine: (selectedId, timeSec) => {
        void openAndSeek(selectedId, timeSec, false);
      },
      onClose: () => {
        transcriptDrawer.setOpen(false);
        controls.setTranscriptOpen(false);
      },
    },
  });

  controls.setBootProgress(0.74, 'Setting the desk light…');

  // Wait for bundled local fonts (gracefully bounded to 2.5s) + track1 metadata
  await Promise.all([
    pageRenderer.ensureFontsLoaded(2500),
    audio.loadTrack(TRACKS[trackId], false),
  ]);

  // Sync initial UI state
  document.documentElement.dataset.reducedMotion = String(reducedMotion);
  controls.setReducedMotion(reducedMotion);
  controls.setPlayBoth(playBoth);
  controls.setTrack(trackId);
  controls.setMode(mode, true);
  controls.setVolume(audio.getVolume(), audio.isMuted());
  controls.setTime(0, TRACKS[trackId].durationSec);
  transcriptDrawer.setReducedMotion(reducedMotion);
  syncCalibrationReadout(0);

  controls.setBootProgress(1.0, 'Opening the journal…');

  // Warm up first live 3D cover frame so dissolve reveals the sunlit desk instantaneously
  renderFrame(true);
  startLoopIfNeeded();

  // Gentle graceful curtain dissolve into live 3D scene
  window.setTimeout(() => {
    if (!disposed) {
      controls.finishBoot(reducedMotion);
    }
  }, 260);

  function setReducedMotion(enabled: boolean): void {
    reducedMotion = enabled;
    document.documentElement.dataset.reducedMotion = String(enabled);
    controls.setReducedMotion(enabled);
    transcriptDrawer.setReducedMotion(enabled);
    wake(600);
    renderFrame(true);
  }

  function applyAndSaveCalibration(): void {
    saveTimingCalibration(calibration);
    transcripts = {
      track1: applyTimingCalibration(rawTranscripts.track1, calibration),
      track2: applyTimingCalibration(rawTranscripts.track2, calibration),
    };
    lastPageIndex = -1;
    lastUnderPageKey = '';
    lastOutgoingPageKey = '';
    syncCalibrationReadout(audio.getTime());
    wake(400);
    renderFrame(true);
  }

  function syncCalibrationReadout(timeSec: number): void {
    if (!transcripts) return;
    const t = transcripts[trackId];
    const lineIdx = findActiveLineIndexAt(t.lines, timeSec);
    const activeLine = lineIdx >= 0 ? t.lines[lineIdx] : null;
    const trackOffsetMs = Math.round((calibration[trackId].offsetSec ?? 0) * 1000);
    const phraseOffsetMs = activeLine
      ? Math.round((calibration[trackId].phraseOffsets[activeLine.lineIndex] ?? 0) * 1000)
      : 0;
    controls.setCalibration(trackId, trackOffsetMs, activeLine?.lineIndex ?? null, phraseOffsetMs);
  }

  async function openJournal(targetTrackId: TrackId, autoPlay: boolean): Promise<void> {
    audio.unlockAudio();
    const switching = targetTrackId !== trackId;
    trackId = targetTrackId;
    mode = 'playing';
    endedPromptVisible = false;
    controls.hideEndedPrompt();
    controls.setMode('playing');
    controls.setTrack(trackId);
    transcriptDrawer.setPlayingTrack(trackId);
    transcriptDrawer.setDisplayedTrack(trackId);

    if (switching) {
      lastPageIndex = -1;
      lastUnderPageKey = '';
      lastOutgoingPageKey = '';
      await audio.loadTrack(TRACKS[trackId], autoPlay);
    }

    scene.triggerCoverTransition('open', reducedMotion);
    wake(1600);
    renderFrame(true);

    if (!switching && autoPlay) {
      const ok = await audio.play();
      if (!ok) {
        controls.showNotice('Tap play to begin audio.', 4000);
      }
    }
    startLoopIfNeeded();
  }

  async function openAndSeek(targetTrackId: TrackId, timeSec: number, autoPlay: boolean): Promise<void> {
    audio.unlockAudio();
    const wasCover = mode === 'cover';
    const switching = targetTrackId !== trackId;
    trackId = targetTrackId;
    mode = 'playing';
    endedPromptVisible = false;
    controls.hideEndedPrompt();
    controls.setMode('playing');
    controls.setTrack(trackId);
    transcriptDrawer.setPlayingTrack(trackId);

    if (switching) {
      lastPageIndex = -1;
      lastUnderPageKey = '';
      lastOutgoingPageKey = '';
      await audio.loadTrack(TRACKS[trackId], false);
    }

    if (wasCover) {
      scene.triggerCoverTransition('open', reducedMotion);
    }
    audio.seek(timeSec);
    controls.setTime(timeSec, audio.getDuration());
    transcriptDrawer.updateTime(timeSec);
    syncCalibrationReadout(timeSec);
    wake(1600);
    renderFrame(true);

    if (autoPlay) {
      await audio.play();
    }
    startLoopIfNeeded();
  }

  async function switchTrack(
    targetTrackId: TrackId,
    startTimeSec: number,
    autoPlay: boolean,
    openIfCover: boolean
  ): Promise<void> {
    const wasCover = mode === 'cover';
    trackId = targetTrackId;
    endedPromptVisible = false;
    controls.hideEndedPrompt();
    controls.setTrack(trackId);
    transcriptDrawer.setPlayingTrack(trackId);
    transcriptDrawer.setDisplayedTrack(trackId);

    lastPageIndex = -1;
    lastUnderPageKey = '';
    lastOutgoingPageKey = '';

    await audio.loadTrack(TRACKS[trackId], false);
    audio.seek(startTimeSec);
    controls.setTime(startTimeSec, audio.getDuration());
    transcriptDrawer.updateTime(startTimeSec);
    syncCalibrationReadout(startTimeSec);

    if (openIfCover && wasCover) {
      mode = 'playing';
      controls.setMode('playing');
      scene.triggerCoverTransition('open', reducedMotion);
    }

    wake(1600);
    renderFrame(true);

    if (autoPlay) {
      await audio.play();
    }
    startLoopIfNeeded();
  }

  function returnToCover(): void {
    audio.pause();
    mode = 'cover';
    endedPromptVisible = false;
    controls.hideEndedPrompt();
    controls.setMode('cover');
    transcriptDrawer.setOpen(false);
    controls.setTranscriptOpen(false);
    scene.triggerCoverTransition('close', reducedMotion);
    wake(1400);
    renderFrame(true);
    startLoopIfNeeded();
  }

  function seekTo(timeSec: number): void {
    const duration = audio.getDuration() || TRACKS[trackId].durationSec;
    const clamped = Math.max(0, Math.min(duration, timeSec));
    endedPromptVisible = false;
    controls.hideEndedPrompt();
    audio.seek(clamped);
    controls.setTime(clamped, duration);
    transcriptDrawer.updateTime(clamped);
    syncCalibrationReadout(clamped);
    wake(450);
    renderFrame(true);
    startLoopIfNeeded();
  }

  function handleTrackEnded(): void {
    if (trackId === 'track1' && playBoth) {
      void switchTrack('track2', 0, false, true).then(async () => {
        const started = await audio.play();
        if (!started) {
          endedPromptVisible = true;
          controls.showEndedPrompt({ showContinueToTrack2: true });
        }
      });
      return;
    }

    endedPromptVisible = true;
    controls.showEndedPrompt({
      showContinueToTrack2: trackId === 'track1',
    });
    wake(600);
    renderFrame(true);
  }

  function getCurrentCueState(timeSec: number): { cueState: CueState; pageIndex: number } {
    const transcript = transcripts[trackId];
    const pageIndex = Math.max(0, findActivePageIndexAt(transcript.pages, timeSec));
    const page = transcript.pages[pageIndex] ?? transcript.pages[0];
    const energy = reducedMotion || audio.isPaused() ? 0 : audio.getAudioEnergy();
    const cueState = computeCueState(trackId, timeSec, page, energy, reducedMotion);
    return { cueState, pageIndex };
  }

  function renderFrame(forceImmediate = false): void {
    if (!transcripts) return;
    const nowMs = performance.now();
    const dt = Math.min(Math.max((nowMs - lastFrameMs) / 1000, 0), 0.05);
    lastFrameMs = nowMs;

    const currentTime = audio.getTime();
    lastTimeSec = currentTime;
    const transcript = transcripts[trackId];
    const { cueState, pageIndex } = getCurrentCueState(currentTime);
    const activePage = transcript.pages[pageIndex] ?? transcript.pages[0];
    const nextPage = transcript.pages[Math.min(pageIndex + 1, transcript.pages.length - 1)] ?? activePage;

    const { widthPx, heightPx } = getPageTextureDimensions(viewportWidth, viewportHeight, qualityTier);

    const texResult = pageRenderer.render({
      page: activePage,
      trackTime: currentTime,
      cueState,
      viewportWidth,
      viewportHeight,
      qualityTier,
      widthPx,
      heightPx,
    });
    lastMinLyricCssPx = texResult.minLyricCssPx;

    scene.setActivePageTextures(texResult.colorTexture, texResult.protectTexture, activePage.burnSeed);

    // Zero-pop outgoing page curling layer when transitioning into activePage
    if (cueState.outgoingPageIndex !== null) {
      const outPage = transcript.pages[cueState.outgoingPageIndex];
      if (outPage) {
        const outKey = `${outPage.trackId}-${outPage.pageIndex}-${widthPx}-${heightPx}-${viewportWidth}-${pageRenderer.fontsFailed}`;
        if (outKey !== lastOutgoingPageKey) {
          const outCue = computeCueState(
            trackId,
            Math.max(outPage.displayStart_s, outPage.displayEnd_s - 0.1),
            outPage,
            0,
            reducedMotion
          );
          const outTex = pageRenderer.renderOutgoingSheet(
            outPage,
            outPage.displayEnd_s,
            outCue,
            widthPx,
            heightPx,
            viewportWidth,
            viewportHeight,
            qualityTier
          );
          scene.setOutgoingPageState(
            outTex.colorTexture,
            outTex.protectTexture,
            outPage.burnSeed,
            outCue.burnAmount,
            outCue.edgeBurnAmount
          );
          lastOutgoingPageKey = outKey;
        }
      }
    } else if (lastOutgoingPageKey !== '') {
      scene.setOutgoingPageState(null, null, 0, 0, 0);
      lastOutgoingPageKey = '';
    }

    const underKey = `${nextPage.trackId}-${nextPage.pageIndex}-${widthPx}-${heightPx}-${viewportWidth}-${pageRenderer.fontsFailed}`;
    if (underKey !== lastUnderPageKey || lastPageIndex !== pageIndex) {
      const underTex = pageRenderer.renderUnderSheet(
        nextPage,
        widthPx,
        heightPx,
        viewportWidth,
        viewportHeight,
        qualityTier
      );
      scene.setUnderPageTexture(underTex);
      lastUnderPageKey = underKey;
    }
    lastPageIndex = pageIndex;

    const turtleUv = getTurtleUvForViewport(
      viewportWidth,
      viewportHeight,
      activePage.layoutStyle === 'spoken-close'
    );
    scene.setTurtleUv(turtleUv.u, turtleUv.v);

    const audioEnergy = reducedMotion || audio.isPaused() ? 0 : audio.getAudioEnergy();
    // Use monotonic wall-clock time for ambient dust/dapple motion so even cover feels gently alive
    const fxTimeSec = audio.isPaused() ? nowMs / 1000 : currentTime;
    scene.update(cueState, audioEnergy, dt, fxTimeSec, reducedMotion);

    if (!audio.isPaused()) {
      controls.setTime(currentTime, audio.getDuration());
      transcriptDrawer.updateTime(currentTime);
      syncCalibrationReadout(currentTime);
    }

    if (forceImmediate) {
      scene.renderNow();
    }
  }

  function wake(durationMs = 800): void {
    wakeUntilMs = Math.max(wakeUntilMs, performance.now() + durationMs);
    startLoopIfNeeded();
  }

  function tick(): void {
    rafId = null;
    if (disposed) return;

    renderFrame(false);

    const ambientAlive = !reducedMotion && scene.getQualityTier() !== 'low';
    const stillActive =
      ambientAlive ||
      !audio.isPaused() ||
      performance.now() < wakeUntilMs;

    if (stillActive) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function startLoopIfNeeded(): void {
    if (disposed || rafId !== null) return;
    lastFrameMs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  const onPointerActivity = (): void => {
    if (!reducedMotion) {
      wake(1200);
    }
  };
  window.addEventListener('pointermove', onPointerActivity, { passive: true });

  const handleResize = (): void => {
    viewportWidth = window.innerWidth;
    viewportHeight = window.innerHeight;
    qualityTier = detectInitialQualityTier();
    scene.resize(viewportWidth, viewportHeight);
    lastPageIndex = -1;
    lastUnderPageKey = '';
    lastOutgoingPageKey = '';
    wake(600);
    renderFrame(true);
  };
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleResize);

  const reducedMotionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
  const handleMqChange = (e: MediaQueryListEvent): void => {
    setReducedMotion(e.matches);
  };
  reducedMotionMq.addEventListener('change', handleMqChange);

  const handleVisibility = (): void => {
    if (document.visibilityState === 'visible') {
      const t = audio.getTime();
      controls.setTime(t, audio.getDuration());
      transcriptDrawer.updateTime(t);
      wake(600);
      renderFrame(true);
    }
  };
  document.addEventListener('visibilitychange', handleVisibility);

  // Inspection handle for automated Playwright verification
  window.__DEAR_ANYONE_DEBUG__ = {
    openTrack: async (targetTrackId: TrackId, timeSec = 0, autoPlay = false) => {
      controls.finishBoot(true);
      trackId = targetTrackId;
      mode = 'playing';
      endedPromptVisible = false;
      controls.hideEndedPrompt();
      controls.setMode('playing', true);
      controls.setTrack(trackId);
      transcriptDrawer.setPlayingTrack(trackId);
      transcriptDrawer.setDisplayedTrack(trackId);
      lastPageIndex = -1;
      lastUnderPageKey = '';
      lastOutgoingPageKey = '';
      await audio.loadTrack(TRACKS[trackId], false);
      scene.triggerCoverTransition('open', true);
      audio.seek(timeSec);
      controls.setTime(timeSec, TRACKS[trackId].durationSec);
      transcriptDrawer.updateTime(timeSec);
      syncCalibrationReadout(timeSec);
      await pageRenderer.ensureFontsLoaded(1500);
      renderFrame(true);
      if (autoPlay) {
        await audio.play();
      }
      wake(300);
    },
    returnToCover: () => {
      controls.finishBoot(true);
      audio.pause();
      mode = 'cover';
      endedPromptVisible = false;
      controls.hideEndedPrompt();
      controls.setMode('cover', true);
      transcriptDrawer.setOpen(false);
      controls.setTranscriptOpen(false);
      scene.triggerCoverTransition('close', true);
      renderFrame(true);
    },
    seekTo: (timeSec: number) => {
      endedPromptVisible = false;
      controls.hideEndedPrompt();
      audio.seek(timeSec);
      controls.setTime(timeSec, TRACKS[trackId].durationSec);
      transcriptDrawer.updateTime(timeSec);
      syncCalibrationReadout(timeSec);
      renderFrame(true);
    },
    setReducedMotion: (enabled: boolean) => {
      setReducedMotion(enabled);
    },
    setTranscriptOpen: (open: boolean) => {
      transcriptDrawer.setDisplayedTrack(trackId);
      transcriptDrawer.setOpen(open);
      controls.setTranscriptOpen(open);
      if (open) transcriptDrawer.updateTime(audio.getTime());
    },
    triggerEnded: () => {
      audio.pause();
      handleTrackEnded();
      renderFrame(true);
    },
    forceFontFallback: (failed = true) => {
      pageRenderer.setForceFontFallback(failed);
      lastPageIndex = -1;
      lastUnderPageKey = '';
      lastOutgoingPageKey = '';
      renderFrame(true);
    },
    finishBootImmediate: () => {
      controls.finishBoot(true);
      renderFrame(true);
    },
    getState: () => {
      const t = audio.getTime() || lastTimeSec;
      const { cueState, pageIndex } = getCurrentCueState(t);
      const displayInfo = scene.getDisplayInfo();
      return {
        mode,
        trackId,
        time: t,
        duration: audio.getDuration() || TRACKS[trackId].durationSec,
        paused: audio.isPaused(),
        pageIndex,
        totalPages: transcripts[trackId].pages.length,
        cueState,
        reducedMotion,
        qualityTier: scene.getQualityTier(),
        transcriptOpen: transcriptDrawer.isOpen(),
        endedPromptVisible,
        canvasRenderCount: scene.getRenderCount(),
        minLyricCssPx: lastMinLyricCssPx,
        discrepancyCount:
          transcripts.track1.discrepancies.length + transcripts.track2.discrepancies.length,
        fontsFailed: pageRenderer.fontsFailed,
        isHdrActive: displayInfo.isHdr,
        colorGamut: displayInfo.colorGamut,
        renderWidth: displayInfo.renderWidth,
        renderHeight: displayInfo.renderHeight,
        turtleCardVisible: scene.isTurtleCardVisible(),
        pageTurnOutProgress: cueState.pageTurnOutProgress,
        turtleLift: cueState.turtleLift,
      };
    },
  };

  window.addEventListener('beforeunload', () => {
    disposed = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onPointerActivity);
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('orientationchange', handleResize);
    reducedMotionMq.removeEventListener('change', handleMqChange);
    document.removeEventListener('visibilitychange', handleVisibility);
    audio.dispose();
    controls.dispose();
    transcriptDrawer.dispose();
    pageRenderer.dispose();
    scene.dispose();
  });
}

void bootstrap();
