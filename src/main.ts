import './styles/main.css';

import { AudioClock } from './audio/AudioClock.ts';
import { getBindingClothTextures } from './canvas/PaperGrain.ts';
import { PageTextureRenderer } from './canvas/PageTextureRenderer.ts';
import {
  loadTimingCalibration,
  resetTimingCalibration,
  saveTimingCalibration,
} from './data/timingOverrides.ts';
import { listeningEdition, TRACK_LIST, TRACKS } from './data/tracks.ts';
import { layInk } from './director/InkDirector';
import { computeCueState } from './director/CueDirector.ts';
import {
  applyTimingCalibration,
  buildTrackTranscript,
  findActiveLineIndexAt,
  findActivePageIndexAt,
} from './lyrics/alignment.ts';
import { readingPages } from './lyrics/readingPages.ts';
import { pageTextureSize } from './scene/Framing.ts';
import { DeskTilt } from './scene/DeskTilt.ts';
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
import { Keepsake } from './ui/Keepsake.ts';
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
  const { recordings, firstTrack, cue, label } = listeningEdition(window.location.search);
  const curtain = appEl.querySelector<HTMLElement>('.boot-curtain')!;
  const takeOpeningInput = () => curtain.dispatchEvent(new Event('journal-ready'));

  // Check WebGL2 upfront so fallback path doesn't wait unnecessarily
  if (!JournalScene.isWebGL2Supported()) {
    takeOpeningInput();
    const [rawT1, rawT2] = await Promise.all([fetchTrackData('track1'), fetchTrackData('track2')]);
    const cal = loadTimingCalibration();
    new FallbackView(appEl, {
      tracks: [recordings.track1, recordings.track2],
      firstTrack, cue,
      transcripts: {
        track1: applyTimingCalibration(rawT1, cal),
        track2: applyTimingCalibration(rawT2, cal),
      },
    });
    return;
  }

  // App state
  let mode: AppMode = 'cover';
  let trackId: TrackId = firstTrack;
  let playBoth = true;
  let reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const qualityTier: QualityTier = detectInitialQualityTier();
  let lastPageIndex = -1;
  let lastUnderPageKey = '';
  let lastOutgoingPageKey = '';
  let lastMinLyricCssPx = 20;
  let endedPromptVisible = false;
  let rafId: number | null = null;
  let lastFrameMs = performance.now();
  let atmosphereTime = 0;
  let wakeUntilMs = performance.now() + 2600;
  let disposed = false;

  // Fetch cue sheets in parallel with the environment and shader warm-up.
  const dataReady = Promise.all([fetchTrackData('track1'), fetchTrackData('track2')]);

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


  // Audio master clock
  const audio = new AudioClock({
    onPlayStateChange: (playing) => {
      controls?.setPlaying(playing);
      if (playing) {
        controls?.hideNotice();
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
    openingLabel: label,
    volumeControlSupported: audio.canControlVolume(),
    callbacks: {
      onOpenJournal: () => {
        void openJournal(trackId, true);
      },
      onSelectTrack: (selectedId, opts) => {
        audio.unlockAudio();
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
        wake(350);
      },
      onToggleTilt: () => {
        if (!reducedMotion) void tilt.toggle();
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

  const tilt = new DeskTilt(status => controls.setTilt(status), (x, y) => {
    scene.setTilt(x, y);
    wake(900);
  });
  controls.setBootProgress(.18);

  // Stage 1: Load both exact transcripts
  const [rawT1, rawT2] = await dataReady;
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

  controls.setBootProgress(.48);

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
        void openAndSeek(selectedId, timeSec, !audio.isPaused());
      },
      onClose: () => {
        transcriptDrawer.setOpen(false);
        controls.setTranscriptOpen(false);
        wake(350);
      },
    },
  });

  const keepsake = new Keepsake(appEl, () => {
    wake(1200);
    renderFrame(true);
  }, () => {
    audio.unlockAudio();
    void audio.togglePlay();
    wake(600);
  });

  controls.setBootProgress(.74);

  // Wait for bundled local fonts (gracefully bounded to 2.5s) and the selected recording
  await Promise.all([
    scene.ready(),
    pageRenderer.ensureFontsLoaded(2500),
    audio.loadTrack(recordings[trackId], false),
  ]);

  // The camera, glyph layout and page turns share one measured film gate.
  let sheetSize = pageTextureSize(scene.getFraming(), qualityTier, window.devicePixelRatio);
  function fitSheets(): void {
    const css = getComputedStyle(document.documentElement);
    const safe = (edge: string) => parseFloat(css.getPropertyValue('--safe-' + edge)) || 0;
    const width = stageEl.clientWidth || window.innerWidth;
    const height = stageEl.clientHeight || window.innerHeight;
    scene.resize(width, height, {
      controls: controls.getBottomInset('playing'),
      cover: controls.getBottomInset('cover'),
      top: safe('top'), left: safe('left'), right: safe('right'),
    });
    keepsake.resize();
    const frame = scene.getFraming();
    sheetSize = pageTextureSize(frame, scene.getQualityTier(), window.devicePixelRatio);
    pageRenderer.invalidate();
    for (const tid of ['track1', 'track2'] as const) {
      const original = applyTimingCalibration(rawTranscripts[tid], calibration);
      const min = 18;
      transcripts[tid] = readingPages(original, page => {
        const { widthPx, heightPx } = sheetSize;
        const layout = pageRenderer.getLayout(page, widthPx, heightPx, frame.pageWidth, frame.pageWidth * frame.heightScale);
        return layout.minLyricCssPx >= min;
      });
    }
    lastPageIndex = -1;
    lastUnderPageKey = '';
    lastOutgoingPageKey = '';
  }

  // Sync initial UI state
  document.documentElement.dataset.reducedMotion = String(reducedMotion);
  controls.setReducedMotion(reducedMotion);
  controls.setPlayBoth(playBoth);
  controls.setTrack(trackId);
  controls.setMode(mode, true);
  controls.setVolume(audio.getVolume(), audio.isMuted());
  controls.setTime(cue, TRACKS[trackId].durationSec);
  transcriptDrawer.setReducedMotion(reducedMotion);
  fitSheets();
  transcriptDrawer.setPlayingTrack(trackId);
  transcriptDrawer.setDisplayedTrack(trackId);
  if (cue) audio.seek(cue);
  syncCalibrationReadout(cue);

  controls.setBootProgress(1, 'Journal ready');
  takeOpeningInput();
  const arrivalDuration = 2100;
  let arrivalStart = Infinity;
  let arriving = !reducedMotion && !curtain.hasAttribute('data-skip');
  function settle(immediate: boolean) {
    if (!arriving && controls.isBootFinished()) return;
    arriving = false;
    scene.setArrival(1);
    controls.finishBoot(immediate);
  }

  // Start at exactly the same lens position as first-light.webp. Begin the
  // shot clock after the GPU has finished its first render, even on a cold visit.
  if (arriving) scene.setArrival(0);
  else settle(true);
  renderFrame(true);
  if (arriving) {
    requestAnimationFrame(() => {
      if (!arriving || disposed) return;
      curtain.classList.add('is-exposing');
      arrivalStart = performance.now();
      wake(arrivalDuration + 350);
    });
  }
  startLoopIfNeeded();

  const skipArrival = (e: KeyboardEvent) => {
    if (!arriving || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLAnchorElement) return;
    if (['Escape', 'Enter', ' ', 'Tab'].includes(e.key)) {
      settle(true);
      renderFrame(true);
      if (e.key !== 'Tab') {
        e.stopPropagation();
        e.preventDefault();
      }
    }
  };
  window.addEventListener('keydown', skipArrival, true);
  const canvas = scene.getCanvas();
  const overBook = (e: MouseEvent) => mode === 'cover' && !transcriptDrawer.isOpen() && scene.overCover(e.clientX, e.clientY);
  const onCoverClick = (e: MouseEvent) => {
    if (e.target instanceof HTMLAnchorElement) return;
    if (arriving) {
      settle(true);
      renderFrame(true);
    } else if (overBook(e)) {
      canvas.style.cursor = '';
      void openJournal(trackId, true);
    }
  };
  canvas.addEventListener('click', onCoverClick);
  curtain.addEventListener('click', onCoverClick);

  function setReducedMotion(enabled: boolean): void {
    reducedMotion = enabled;
    if (enabled) {
      settle(true);
      tilt.stop();
    }
    document.documentElement.dataset.reducedMotion = String(enabled);
    controls.setReducedMotion(enabled);
    transcriptDrawer.setReducedMotion(enabled);
    wake(600);
    renderFrame(true);
  }

  function applyAndSaveCalibration(): void {
    saveTimingCalibration(calibration);
    fitSheets();
    transcriptDrawer.setTranscripts(transcripts);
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
      await audio.loadTrack(recordings[trackId], autoPlay);
    }

    scene.triggerCoverTransition('open', reducedMotion);
    wake(1600);
    renderFrame(true);

    if (!switching && autoPlay) {
      await audio.play();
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
      await audio.loadTrack(recordings[trackId], false);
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

    await audio.loadTrack(recordings[trackId], false);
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
    keepsake.dismissIfOpen();
    if (trackId === 'track1' && playBoth) {
      // A blocked start remains on II at the first frame, ready to play.
      void switchTrack('track2', 0, true, true);
      return;
    }

    endedPromptVisible = true;
    controls.showEndedPrompt({
      showContinueToTrack2: trackId === 'track1',
    });
    wake(600);
    renderFrame(true);
  }

  function getCurrentCueState(timeSec: number): { cueState: CueState; pageIndex: number; energy: number } {
    const transcript = transcripts[trackId];
    const pageIndex = Math.max(0, findActivePageIndexAt(transcript.pages, timeSec));
    const page = transcript.pages[pageIndex] ?? transcript.pages[0];
    const energy = reducedMotion || audio.isPaused() ? 0 : audio.getAudioEnergy();
    const cueState = computeCueState(trackId, timeSec, page, energy, reducedMotion);
    return { cueState, pageIndex, energy };
  }

  function renderFrame(forceImmediate = false): void {
    if (!transcripts) return;
    const nowMs = performance.now();
    const dt = Math.min(Math.max((nowMs - lastFrameMs) / 1000, 0), 0.05);
    lastFrameMs = nowMs;

    if (arriving && Number.isFinite(arrivalStart)) {
      const t = (nowMs - arrivalStart) / arrivalDuration;
      if (t >= 1 || mode !== 'cover' || reducedMotion) settle(false);
      else scene.setArrival(t);
    }
    const currentTime = audio.getTime();
    const transcript = transcripts[trackId];
    const { cueState, pageIndex, energy } = getCurrentCueState(currentTime);
    const activePage = transcript.pages[pageIndex] ?? transcript.pages[0];
    const nextPage = transcript.pages[Math.min(pageIndex + 1, transcript.pages.length - 1)] ?? activePage;

    const { widthPx, heightPx } = sheetSize;
    const { pageWidth: viewportWidth, heightScale } = scene.getFraming();
    const viewportHeight = viewportWidth * heightScale;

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

    scene.marker.update(texResult.layout, currentTime, cueState.hesitateCallActive);
    layInk(scene.marker.ink, activePage, texResult.layout, currentTime, reducedMotion);
    const title = texResult.layout.visualLines[0];
    scene.setSalutation(title.x / widthPx, title.width / widthPx);
    scene.setPaperTexture(pageRenderer.paperTexture, pageRenderer.travel.texture, pageRenderer.impression);
    scene.setActivePageTextures(texResult.colorTexture, texResult.protectTexture, activePage.burnSeed,
      trackId === 'track2' && activePage.displayEnd_s >= 155.8);

    // Keep the actual curled leaf after it settles. Seeking directly to a
    // later stanza must give the same verso as watching the whole turn.
    if (pageIndex > 0) {
      const outPage = transcript.pages[pageIndex - 1];
      if (outPage) {
        const outKey = `${outPage.trackId}-${outPage.pageIndex}-${widthPx}-${heightPx}-${viewportWidth}-${pageRenderer.fontsFailed}`;
        if (texResult.updated || outKey !== lastOutgoingPageKey) {
          const outCue = computeCueState(
            trackId,
            Math.max(outPage.displayStart_s, outPage.displayEnd_s - .001),
            outPage,
            0,
            reducedMotion
          );
          const outTex = pageRenderer.renderOutgoingSheet(
            outPage,
            outPage.displayEnd_s,
            widthPx,
            heightPx,
            viewportWidth,
            viewportHeight,
            qualityTier
          );
          const outgoingLayout = pageRenderer.getLayout(outPage, widthPx, heightPx, viewportWidth, viewportHeight);
          scene.outgoingMarker.update(outgoingLayout, outPage.displayEnd_s, outCue.hesitateCallActive);
          const prior = outgoingLayout.visualLines[0];
          scene.setSalutation(prior.x / widthPx, prior.width / widthPx, true);
          scene.setOutgoingPageState(
            outTex.colorTexture,
            outTex.protectTexture,
            outPage.burnSeed,
            outCue.burnAmount,
            outCue.edgeBurnAmount,
            trackId === 'track2' && outPage.displayEnd_s >= 155.8,
            outCue.emberIntensity,
          );
          lastOutgoingPageKey = outKey;
        }
      }
    } else {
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

    scene.setTurtleUv(heightScale > 1.18 ? 0.42 : 0.565, heightScale < 0.85 ? 0.147 : 0.168);

    // Dust and window light keep the same phase across pause, resume and scrub.
    if (!reducedMotion) {
      const idle = audio.isPaused() ? Math.max(0, nowMs - wakeUntilMs) : 0;
      atmosphereTime += dt * Math.max(0, 1 - idle / restTime());
    }
    const study = keepsake.update(
      mode === 'playing' && !transcriptDrawer.isOpen() && cueState.turtleCardVisibility * scene.coverOpenMask > .98,
      audio.isPaused(),
    );
    scene.setLyricsInset(transcriptDrawer.getDeskInset(), reducedMotion);
    scene.update(cueState, energy, dt, atmosphereTime, reducedMotion, !audio.isPaused(), forceImmediate, study);
    if (mode === 'playing') controls.lightDesk(scene.deskReflection, cueState.ambientCoolness, energy);
    keepsake.position(scene);

    if (!audio.isPaused()) {
      controls.setTime(currentTime, audio.getDuration());
      transcriptDrawer.updateTime(currentTime);
      syncCalibrationReadout(currentTime);
      // Write the next sheet in short passes before the actual turn. A seek
      // can still display any page synchronously, even partway through a pass.
      if (!forceImmediate && nextPage !== activePage && activePage.displayEnd_s - currentTime <= 2) {
        pageRenderer.prepareTurn(nextPage, qualityTier, texture => scene.warmPageTexture(texture));
      }
    }

  }

  function wake(durationMs = 800): void {
    wakeUntilMs = Math.max(wakeUntilMs, performance.now() + durationMs);
    startLoopIfNeeded();
  }

  function restTime(): number {
    // A slow last breath at film cadence, then zero redraws while unattended.
    return mode === 'cover' ? (qualityTier === 'low' ? 5300 : 17500) : 3950;
  }

  function tick(): void {
    rafId = null;
    if (disposed) return;

    if (document.hidden) return;
    // A resting scene needs only film cadence. Interactions and live music
    // always use the display refresh rate.
    if (!audio.isPaused() || performance.now() < wakeUntilMs || performance.now() - lastFrameMs >= 39) {
      renderFrame(false);
    }

    // Let the light settle after the listener leaves a paused page alone.
    const ambientAlive = !reducedMotion && performance.now() < wakeUntilMs + restTime();
    const stillActive =
      ambientAlive ||
      !audio.isPaused() ||
      performance.now() < wakeUntilMs;

    if (stillActive) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function startLoopIfNeeded(): void {
    if (disposed || document.hidden || rafId !== null) return;
    lastFrameMs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  const onPointerActivity = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    canvas.style.cursor = e.target === canvas && overBook(e) ? 'pointer' : '';
    if (!reducedMotion) wake(1200);
  };
  window.addEventListener('pointermove', onPointerActivity, { passive: true });

  const handleResize = (): void => {
    fitSheets();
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
    if (document.hidden && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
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
      settle(true);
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
      await audio.loadTrack(recordings[trackId], false);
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
      settle(true);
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
      wake(900);
    },
    triggerEnded: () => {
      audio.pause();
      handleTrackEnded();
      renderFrame(true);
    },
    forceFontFallback: (failed = true) => {
      pageRenderer.setForceFontFallback(failed);
      fitSheets();
      lastPageIndex = -1;
      lastUnderPageKey = '';
      lastOutgoingPageKey = '';
      renderFrame(true);
    },
    finishBootImmediate: () => {
      settle(true);
      renderFrame(true);
    },
    getState: () => {
      const t = audio.getTime();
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
    window.removeEventListener('keydown', skipArrival, true);
    canvas.removeEventListener('click', onCoverClick);
    curtain.removeEventListener('click', onCoverClick);
    tilt.stop();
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

void bootstrap().catch(() => {
  // Missing alignment data, disabled storage, or a failed GPU initialization
  // should never leave the music locked behind a loading curtain.
  const song = new URLSearchParams(window.location.search).get('track');
  const section = song === '1' || song === '2' ? '#track-' + song : '';
  window.location.replace('/static.html' + section);
});
