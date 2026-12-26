import type { AppMode, TrackId, TrackMeta } from '../types.ts';
import type { TiltState } from '../scene/DeskTilt.ts';

export interface ControlsCallbacks {
  onOpenJournal: () => void;
  onSelectTrack: (trackId: TrackId, options?: { autoPlay?: boolean; openJournal?: boolean }) => void;
  onTogglePlay: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onSeek: (timeSec: number) => void;
  onSeekRelative: (deltaSec: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  onTogglePlayBoth: () => void;
  onToggleTranscript: () => void;
  onToggleReducedMotion: () => void;
  onToggleTilt: () => void;
  onReturnToCover: () => void;
  onReplay: () => void;
  onContinueToNext: () => void;
  onTrackOffsetChange: (trackId: TrackId, offsetMs: number) => void;
  onPhraseOffsetChange: (trackId: TrackId, lineIndex: number, offsetMs: number) => void;
  onResetCalibration: (trackId: TrackId) => void;
}

export interface ControlsOptions {
  tracks: TrackMeta[];
  volumeControlSupported: boolean;
  openingLabel: string;
  callbacks: ControlsCallbacks;
}

const IDLE_DIM_DELAY_MS = 2400;

const ICONS = {
  replay: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4v6h6M4.5 10A8 8 0 1 1 5 16" stroke="currentColor" stroke-width="1.65" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  play: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.5v13l10.5-6.5L8 5.5Z" fill="currentColor"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="7" y="5.5" width="3" height="13" fill="currentColor"/><rect x="14" y="5.5" width="3" height="13" fill="currentColor"/></svg>`,
  prev: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6.5 6v12" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/><path d="M17.5 6.5L9.5 12l8 5.5V6.5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`,
  next: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M17.5 6v12" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/><path d="M6.5 6.5L14.5 12l-8 5.5V6.5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`,
  volumeHigh: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 9.5H8l4.5-4v13L8 14.5H4.5v-5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M16 9a4.2 4.2 0 0 1 0 6M18.6 6.8a7.4 7.4 0 0 1 0 10.4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  volumeMuted: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 9.5H8l4.5-4v13L8 14.5H4.5v-5Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  transcript: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5h14v17H5z M8 8h8m-8 4h8m-8 4h5" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  close: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/></svg>`,
  calibrate: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 8h10M18 8h2M4 16h4M12 16h8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="16" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="16" r="2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>`,
  fullscreenEnter: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square"/></svg>`,
  fullscreenExit: `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9 4.5V9H4.5M19.5 9H15V4.5M15 19.5V15h4.5M4.5 15H9v4.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square"/></svg>`,
  cover: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 17.5H6.5a2 2 0 0 0 0 4H19m-14.5-2v-15a2 2 0 0 1 2-2H19v15m-2 0v4m-4.5-19v9L10 9l-2.5 2.5v-9" stroke="currentColor" stroke-width="1.45" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
};

export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function spokenTime(seconds: number): string {
  const [m, s] = formatTime(seconds).split(':').map(Number);
  return `${m} minute${m === 1 ? '' : 's'} ${s} second${s === 1 ? '' : 's'}`;
}

export class Controls {
  private readonly container: HTMLElement;
  private readonly tracks: TrackMeta[];
  private readonly callbacks: ControlsCallbacks;
  private readonly volumeControlSupported: boolean;
  private lastAudibleVolume = 1;
  private readonly fullscreenSupported: boolean;

  private mode: AppMode = 'cover';
  private trackId: TrackId = 'track1';
  private playing = false;
  private currentTime = 0;
  private duration = 0;
  private volume = 1;
  private muted = false;
  private playBoth = false;
  private transcriptOpen = false;
  private reducedMotion = false;
  private isSeeking = false;
  private touchSeek?: { id: number; left: number; span: number; offset: number; start: number };
  private endedVisible = false;
  private openPopover: 'track' | 'calibration' | null = null;
  private idleTimer: number | null = null;
  private intimatePassage = false;
  private noticeTimer: number | null = null;
  private currentLineIndex: number | null = null;
  private currentTrackOffsetMs = 0;
  private currentLineOffsetMs = 0;
  private bootDone = false;
  private bootProgress = 0;
  private disposed = false;

  // DOM references
  private readonly rootEl: HTMLElement;
  private readonly bootCurtainEl: HTMLElement;
  private readonly bootTrackEl: HTMLElement;
  private readonly bootFillEl: HTMLElement;
  private readonly bootStatusEl: HTMLElement;
  private readonly coverEl: HTMLElement;
  private readonly coverMargin: HTMLElement;
  private readonly openJournalBtn: HTMLButtonElement;
  private readonly barEl: HTMLElement;
  private readonly reflection: HTMLElement;
  private reflectionOffset = 0;
  private reflectedShade = false;
  private readonly lamp: HTMLElement;
  private lampLevel = 0;
  private readonly statusEl: HTMLElement;
  private readonly volumeReadout: HTMLElement;
  private readonly playPauseBtn: HTMLButtonElement;
  private readonly seekInput: HTMLInputElement;
  private readonly timeReadout: HTMLElement;
  private readonly elapsedReadout: HTMLElement;
  private readonly totalReadout: HTMLElement;
  private readonly trackPickerBtn: HTMLButtonElement;
  private readonly trackPopover: HTMLElement;
  private readonly trackOptionButtons: Map<TrackId, HTMLButtonElement> = new Map();
  private readonly playBothBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly settingsMuteBtn: HTMLButtonElement;
  private readonly volumeSlider: HTMLInputElement;
  private readonly transcriptBtn: HTMLButtonElement;
  private readonly calibrateBtn: HTMLButtonElement;
  private readonly calibrationPopover: HTMLElement;
  private readonly trackOffsetReadout: HTMLElement;
  private readonly trackOffsetSlider: HTMLInputElement;
  private readonly phraseSection: HTMLElement;
  private readonly phraseLabel: HTMLElement;
  private readonly phraseOffsetReadout: HTMLElement;
  private readonly phraseOffsetSlider: HTMLInputElement;
  private readonly motionBtn: HTMLButtonElement;
  private readonly tiltBtn: HTMLButtonElement;
  private tilt: TiltState = 'unavailable';
  private readonly fullscreenBtn: HTMLButtonElement;
  private readonly endedPromptEl: HTMLElement;
  private readonly endedContinueBtn: HTMLButtonElement;
  private readonly noticeEl: HTMLElement;
  private readonly noticeTextEl: HTMLElement;
  private readonly loadingEl: HTMLElement;

  constructor(container: HTMLElement, options: ControlsOptions) {
    this.container = container;
    this.tracks = options.tracks;
    this.callbacks = options.callbacks;
    this.volumeControlSupported = options.volumeControlSupported;
    this.fullscreenSupported = Boolean(document.fullscreenEnabled);

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'ui-layer is-arriving';
    // Announce changes of song or playback state, never the per-frame clock.
    this.statusEl = document.createElement('div');
    this.statusEl.className = 'sr-only';
    this.statusEl.setAttribute('role', 'status');
    this.statusEl.setAttribute('aria-atomic', 'true');
    this.rootEl.append(this.statusEl);

    // Keep the first-paint element in place across hydration so its animation continues.
    this.bootCurtainEl = this.container.querySelector<HTMLElement>('.boot-curtain')!;
    this.bootTrackEl = this.bootCurtainEl.querySelector('.boot-track') as HTMLElement;
    this.bootFillEl = this.bootCurtainEl.querySelector('.boot-track-fill') as HTMLElement;
    this.bootStatusEl = this.bootCurtainEl.querySelector('.boot-status') as HTMLElement;

    // Index slip resting below the closed journal.
    this.coverEl = document.createElement('section');
    this.coverEl.className = 'cover-overlay';
    this.coverEl.setAttribute('aria-label', 'Dear Anyone');

    const trackLink = (track: TrackMeta) => `
      <button type="button" class="cover-link" data-cover-track="${track.id}"
        aria-label="Play ${track.title}, ${spokenTime(track.durationSec)}" title="Play ${track.title}">
        <span class="cover-catalog">${ICONS.play}${track.romanNumeral}<i></i><span>${formatTime(track.durationSec)}</span></span>
        <span class="cover-link-title" id="cover-title-${track.id}"><span>${track.title}</span></span>
      </button>`;

    this.coverEl.innerHTML = `
      <h1 class="sr-only">Dear Anyone</h1>
      <div class="cover-scrim" aria-hidden="true"></div>
      <span class="sr-only">A journal in two songs</span>
      <div class="cover-margin">
        <span class="cover-clip" aria-hidden="true"></span>
        <button type="button" class="cover-open-btn" data-action="open-journal" aria-label="${options.openingLabel}" aria-keyshortcuts="Space K">
          ${ICONS.play}<span id="cover-action">${options.openingLabel}</span>
        </button>
        ${this.tracks.map(trackLink).join('')}
        <button type="button" class="cover-subtle-link" data-action="open-transcript" title="Transcript (T)"
          aria-label="Read lyrics" aria-keyshortcuts="T" aria-controls="journal-transcript" aria-expanded="false">
          ${ICONS.transcript}<span>Read lyrics</span>
        </button>
      </div>
    `;
    this.coverMargin = this.coverEl.querySelector('.cover-margin') as HTMLElement;
    this.openJournalBtn = this.coverEl.querySelector('[data-action="open-journal"]') as HTMLButtonElement;

    // Quiet loading indicator
    this.loadingEl = document.createElement('div');
    this.loadingEl.className = 'ui-loading';
    this.loadingEl.setAttribute('aria-hidden', 'true');
    this.loadingEl.hidden = true;
    this.loadingEl.textContent = 'Opening…';

    // Notice / toast (only for errors / blocked playback / context restore — never lyrics)
    this.noticeEl = document.createElement('div');
    this.noticeEl.className = 'ui-notice';
    this.noticeEl.setAttribute('role', 'status');
    this.noticeEl.setAttribute('aria-live', 'polite');
    this.noticeEl.hidden = true;
    this.noticeTextEl = document.createElement('span');
    this.noticeEl.appendChild(this.noticeTextEl);

    // End-of-track quiet prompt
    this.endedPromptEl = document.createElement('div');
    this.endedPromptEl.className = 'ended-prompt';
    this.endedPromptEl.setAttribute('role', 'region');
    this.endedPromptEl.setAttribute('aria-label', 'Recording ended');
    this.endedPromptEl.hidden = true;
    this.endedPromptEl.innerHTML = `
      <div class="ended-prompt-inner">
        <button type="button" aria-keyshortcuts="R" class="ended-btn ended-btn--primary" data-action="ended-replay" aria-label="Replay" title="Replay (R)">${ICONS.replay}<span>Replay</span></button>
        <button type="button" class="ended-btn ctrl-key ended-btn--continue" data-action="ended-continue" hidden aria-label="Continue to track II" title="Continue to track II">${ICONS.next}<span>Continue to II</span></button>
        <button type="button" class="ended-btn ctrl-key" data-action="ended-cover" aria-label="Return to cover" title="Return to cover">${ICONS.cover}<span>Cover</span></button>
      </div>
    `;
    this.endedContinueBtn = this.endedPromptEl.querySelector('[data-action="ended-continue"]') as HTMLButtonElement;

    // Margin controls bar
    this.barEl = document.createElement('nav');
    this.barEl.className = 'controls-bar';
    this.barEl.setAttribute('aria-label', 'Playback controls');
    this.barEl.setAttribute('aria-hidden', 'true');
    this.barEl.innerHTML = `
      <span class="desk-reflection" aria-hidden="true"></span>
      <button type="button" class="ctrl-btn ctrl-key ctrl-btn--cover" data-action="return-cover" aria-label="Return to cover" title="Return to cover">
        ${ICONS.cover}
      </button>
      <button type="button" class="ctrl-btn ctrl-track" data-action="toggle-track-popover"
        aria-label="Select song" aria-expanded="false" aria-controls="song-picker" title="Select song">
        <span class="ctrl-roman">I</span><span class="ctrl-song-title"></span>${ICONS.chevron}
      </button>
      <div class="ctrl-popover ctrl-popover--tracks" id="song-picker" role="group" aria-label="Songs" hidden>
        ${this.tracks.map((t) => `
          <button type="button" class="popover-track-item" aria-pressed="false" data-track-select="${t.id}">
            <span class="popover-track-num">${t.romanNumeral}.</span>
            <span class="popover-track-title">${t.title}</span>
            <span class="popover-duration">${formatTime(t.durationSec)}</span>
          </button>`).join('')}
        <button type="button" class="picker-cover" data-action="picker-cover">${ICONS.cover} Return to cover</button>
      </div>
      <div class="controls-transport">
        <button type="button" class="ctrl-btn ctrl-key" data-action="prev-track" aria-label="Previous track" title="Previous track">
          ${ICONS.prev}
        </button>
        <button type="button" class="ctrl-btn ctrl-btn--play" data-action="toggle-play" aria-label="Play" aria-keyshortcuts="Space K" title="Play / Pause (Space)">
          ${ICONS.play}
        </button>
        <button type="button" class="ctrl-btn ctrl-key" data-action="next-track" aria-label="Next track" title="Next track">
          ${ICONS.next}
        </button>
      </div>
      <div class="controls-timeline">
        <span class="dial-light" aria-hidden="true"></span>
        <label class="sr-only" for="journal-seek-slider">Seek playback position</label>
        <input
          id="journal-seek-slider"
          type="range"
          class="seek-slider"
          min="0"
          max="1"
          step="0.01"
          value="0"
          aria-label="Seek" aria-keyshortcuts="ArrowLeft ArrowRight J L"
        />
        <span class="ctrl-current-title" aria-hidden="true"></span>
        <span class="time-readout" aria-label="Elapsed and total time"><span class="time-elapsed">00:00</span><span class="time-total"> / 00:00</span></span>
      </div>

      <button type="button" class="ctrl-btn ctrl-key ctrl-mute" data-action="toggle-volume" aria-label="Mute" aria-keyshortcuts="M" title="Mute (M)">
        ${ICONS.volumeHigh}
      </button>
      <button type="button" class="ctrl-btn ctrl-key ctrl-lyrics" data-action="toggle-transcript" aria-controls="journal-transcript"
        aria-expanded="false" aria-label="Toggle transcript" aria-keyshortcuts="T" title="Lyrics (T)">
        ${ICONS.transcript}
      </button>
      <button type="button" class="ctrl-btn ctrl-key ctrl-settings" data-action="toggle-calibration" aria-controls="journal-settings"
        aria-expanded="false" aria-label="Playback settings" title="Playback settings">
        ${ICONS.calibrate}
      </button>
      <div class="ctrl-popover ctrl-popover--calibration" id="journal-settings" role="group" aria-label="Playback settings" hidden>
        <div class="settings-head">Playback
          <button type="button" data-action="close-settings" class="ctrl-btn" aria-label="Close settings">${ICONS.close}</button>
        </div>
        <div class="settings-volume">
          <button type="button" data-action="settings-mute" class="ctrl-btn" aria-label="Mute">${ICONS.volumeHigh}</button>
          <input id="journal-volume-slider" type="range" class="volume-slider" min="0" max="1" step="0.02" value="1"
            aria-label="Volume level" ${this.volumeControlSupported ? '' : 'hidden'} />
          <span class="volume-readout" aria-hidden="true" ${this.volumeControlSupported ? '' : 'hidden'}></span>
          ${this.volumeControlSupported ? '' : '<span>Use your device volume.</span>'}
        </div>
        <button type="button" class="settings-toggle" data-action="toggle-play-both" aria-pressed="false">Play both songs</button>
        <button type="button" class="settings-toggle" data-action="toggle-motion" aria-pressed="false">Reduced motion</button>
        <button type="button" class="settings-toggle" data-action="toggle-tilt" hidden aria-pressed="false">Tilt to look around</button>
        <div class="calib-header">
          <span class="calib-title">Timing offset</span>
          <button type="button" class="calib-reset" data-action="calib-reset">Reset</button>
        </div>
        <div class="calib-row">
          <div class="calib-label-row">
            <span>Track shift</span>
            <span class="calib-value" data-calib="track-val">0 ms</span>
          </div>
          <div class="calib-controls">
            <button type="button" class="calib-step" data-action="track-offset-minus" aria-label="Shift track timing earlier by 50 milliseconds">−50</button>
            <input type="range" class="calib-slider" data-calib="track-slider" min="-2000" max="2000" step="25" value="0" aria-label="Track timing offset in milliseconds" />
            <button type="button" class="calib-step" data-action="track-offset-plus" aria-label="Shift track timing later by 50 milliseconds">+50</button>
          </div>
        </div>
        <div class="calib-row" data-calib="phrase-section">
          <div class="calib-label-row">
            <span data-calib="phrase-label">Current line</span>
            <span class="calib-value" data-calib="phrase-val">0 ms</span>
          </div>
          <div class="calib-controls">
            <button type="button" class="calib-step" data-action="phrase-offset-minus" aria-label="Shift current line earlier by 50 milliseconds">−50</button>
            <input type="range" class="calib-slider" data-calib="phrase-slider" min="-1500" max="1500" step="25" value="0" aria-label="Current line timing offset in milliseconds" />
            <button type="button" class="calib-step" data-action="phrase-offset-plus" aria-label="Shift current line later by 50 milliseconds">+50</button>
          </div>
        </div>

      </div>
      <button
        type="button"
        class="ctrl-btn ctrl-key${this.fullscreenSupported ? '' : ' is-unsupported'}"
        data-action="toggle-fullscreen"
        aria-label="Fullscreen" aria-keyshortcuts="F"
        title="Fullscreen (F)"
      >
        ${ICONS.fullscreenEnter}
      </button>
    `;
    this.barEl.classList.toggle('no-fullscreen', !this.fullscreenSupported);
    this.reflection = this.barEl.querySelector('.desk-reflection')!;
    this.lamp = this.barEl.querySelector('.dial-light')!;
    this.playPauseBtn = this.barEl.querySelector('[data-action="toggle-play"]') as HTMLButtonElement;
    this.seekInput = this.barEl.querySelector('#journal-seek-slider') as HTMLInputElement;
    this.timeReadout = this.barEl.querySelector('.time-readout') as HTMLElement;
    this.elapsedReadout = this.barEl.querySelector('.time-elapsed') as HTMLElement;
    this.totalReadout = this.barEl.querySelector('.time-total') as HTMLElement;
    this.trackPickerBtn = this.barEl.querySelector('[data-action="toggle-track-popover"]') as HTMLButtonElement;
    this.trackPopover = this.barEl.querySelector('.ctrl-popover--tracks') as HTMLElement;
    this.playBothBtn = this.barEl.querySelector('[data-action="toggle-play-both"]') as HTMLButtonElement;
    this.muteBtn = this.barEl.querySelector('[data-action="toggle-volume"]') as HTMLButtonElement;
    this.volumeReadout = this.barEl.querySelector('.volume-readout') as HTMLElement;
    this.settingsMuteBtn = this.barEl.querySelector('[data-action="settings-mute"]') as HTMLButtonElement;
    this.volumeSlider = this.barEl.querySelector('#journal-volume-slider') as HTMLInputElement;
    this.transcriptBtn = this.barEl.querySelector('[data-action="toggle-transcript"]') as HTMLButtonElement;
    this.calibrateBtn = this.barEl.querySelector('[data-action="toggle-calibration"]') as HTMLButtonElement;
    this.calibrationPopover = this.barEl.querySelector('.ctrl-popover--calibration') as HTMLElement;
    this.trackOffsetReadout = this.barEl.querySelector('[data-calib="track-val"]') as HTMLElement;
    this.trackOffsetSlider = this.barEl.querySelector('[data-calib="track-slider"]') as HTMLInputElement;
    this.phraseSection = this.barEl.querySelector('[data-calib="phrase-section"]') as HTMLElement;
    this.phraseLabel = this.barEl.querySelector('[data-calib="phrase-label"]') as HTMLElement;
    this.phraseOffsetReadout = this.barEl.querySelector('[data-calib="phrase-val"]') as HTMLElement;
    this.phraseOffsetSlider = this.barEl.querySelector('[data-calib="phrase-slider"]') as HTMLInputElement;
    this.motionBtn = this.barEl.querySelector('[data-action="toggle-motion"]') as HTMLButtonElement;
    this.fullscreenBtn = this.barEl.querySelector('[data-action="toggle-fullscreen"]') as HTMLButtonElement;
    this.tiltBtn = this.barEl.querySelector('[data-action="toggle-tilt"]') as HTMLButtonElement;

    this.barEl.querySelectorAll<HTMLButtonElement>('[data-track-select]').forEach((btn) => {
      const id = btn.dataset.trackSelect as TrackId;
      this.trackOptionButtons.set(id, btn);
    });

    this.barEl.querySelector('.controls-transport')!.after(this.endedPromptEl);
    this.rootEl.append(
      this.coverEl,
      this.loadingEl,
      this.noticeEl,
      this.barEl
    );
    this.container.appendChild(this.rootEl);

    this.syncTrackUI();
    this.syncModeUI();
    this.bindEvents();
  }

  private bindEvents(): void {
    this.coverEl.addEventListener('click', this.handleCoverClick);
    this.barEl.addEventListener('click', this.handleBarClick);

    this.seekInput.addEventListener('pointerdown', this.handleSeekStart);
    this.seekInput.addEventListener('pointermove', this.handleSeekMove);
    this.seekInput.addEventListener('touchstart', this.preventNativeDrag, { passive: false });
    this.seekInput.addEventListener('input', this.handleSeekInput);
    this.seekInput.addEventListener('change', this.handleSeekCommit);
    this.seekInput.addEventListener('lostpointercapture', this.handleSeekEnd);
    this.seekInput.addEventListener('blur', this.handleSeekEnd);
    document.addEventListener('pointerup', this.handleSeekEnd);
    document.addEventListener('pointercancel', this.handleSeekEnd);

    this.volumeSlider.addEventListener('input', this.handleVolumeInput);
    this.trackOffsetSlider.addEventListener('input', this.handleTrackOffsetSlider);
    this.phraseOffsetSlider.addEventListener('input', this.handlePhraseOffsetSlider);

    document.addEventListener('keydown', this.handleKeyDown);
    document.addEventListener('pointerdown', this.dismissOutside);
    document.addEventListener('pointerdown', this.handleUserActivity, { passive: true });
    document.addEventListener('pointermove', this.handleUserActivity, { passive: true });
    document.addEventListener('touchstart', this.handleUserActivity, { passive: true });
    document.addEventListener('focusin', this.handleFocus);
    document.addEventListener('fullscreenchange', this.handleFullscreenChange);
  }

  private readonly handleCoverClick = (event: MouseEvent): void => {
    const target = (event.target as HTMLElement | null)?.closest('button');
    if (!target) return;

    if (target.dataset.action === 'open-journal') {
      this.callbacks.onOpenJournal();
    } else if (target.dataset.action === 'open-transcript') {
      this.callbacks.onToggleTranscript();
    } else if (target.dataset.coverTrack) {
      const id = target.dataset.coverTrack as TrackId;
      this.callbacks.onSelectTrack(id, { autoPlay: true, openJournal: true });
    }
  };

  private readonly handleBarClick = (event: MouseEvent): void => {
    const target = (event.target as HTMLElement | null)?.closest('button');
    if (!target) return;
    this.wakeControls();
    if (!target.closest('.ctrl-popover, .ctrl-settings, .ctrl-track')) this.closePopovers();

    const trackSelect = target.dataset.trackSelect as TrackId | undefined;
    if (trackSelect) {
      this.closePopovers(true);
      this.callbacks.onSelectTrack(trackSelect, { autoPlay: true, openJournal: true });
      return;
    }

    switch (target.dataset.action) {
      case 'picker-cover':
      case 'return-cover':
        this.closePopovers();
        this.callbacks.onReturnToCover();
        break;
      case 'prev-track':
        this.callbacks.onPrevTrack();
        break;
      case 'toggle-play':
        this.callbacks.onTogglePlay();
        break;
      case 'next-track':
        this.callbacks.onNextTrack();
        break;
      case 'toggle-track-popover':
        this.togglePopover('track');
        break;
      case 'toggle-play-both':
        this.callbacks.onTogglePlayBoth();
        break;
      case 'toggle-volume':
      case 'settings-mute':
        this.toggleMute();
        break;
      case 'close-settings':
        this.closePopovers(true);
        break;
      case 'toggle-transcript':
        this.closePopovers();
        this.callbacks.onToggleTranscript();
        break;
      case 'toggle-calibration':
        this.togglePopover('calibration');
        break;
      case 'track-offset-minus':
        this.emitTrackOffset(this.currentTrackOffsetMs - 50);
        break;
      case 'track-offset-plus':
        this.emitTrackOffset(this.currentTrackOffsetMs + 50);
        break;
      case 'phrase-offset-minus':
        this.emitPhraseOffset(this.currentLineOffsetMs - 50);
        break;
      case 'phrase-offset-plus':
        this.emitPhraseOffset(this.currentLineOffsetMs + 50);
        break;
      case 'calib-reset':
        this.callbacks.onResetCalibration(this.trackId);
        break;
      case 'toggle-motion':
        this.callbacks.onToggleReducedMotion();
        break;
      case 'toggle-tilt':
        this.callbacks.onToggleTilt();
        break;
      case 'toggle-fullscreen':
        this.toggleFullscreen();
        break;
      case 'ended-replay':
        this.callbacks.onReplay();
        break;
      case 'ended-continue':
        this.callbacks.onContinueToNext();
        break;
      case 'ended-cover':
        this.callbacks.onReturnToCover();
        break;
    }
  };

  // Some native range widgets ignore the first 16px of touch travel. That
  // can span a whole verse here. Capture small drags, preserving the point
  // where the finger caught the brass thumb. Mouse and keyboard stay native.
  private readonly handleSeekStart = (event: PointerEvent): void => {
    if (!event.isPrimary) return;
    this.isSeeking = true;
    this.wakeControls();
    if (event.pointerType !== 'touch') return;
    event.preventDefault();
    const rect = this.seekInput.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(this.seekInput).getPropertyValue('--thumb-width')) || 0;
    const left = rect.left + thumb / 2;
    const span = Math.max(1, rect.width - thumb);
    const dx = event.clientX - left - span * this.seekInput.valueAsNumber / Number(this.seekInput.max);
    const offset = Math.abs(dx) < thumb / 2 ? dx : 0;
    this.touchSeek = { id: event.pointerId, left, span, offset, start: event.clientX };
    this.seekInput.setPointerCapture(event.pointerId);
    this.handleSeekMove(event);
  };

  private readonly preventNativeDrag = (event: TouchEvent): void => {
    if (this.touchSeek && event.cancelable) event.preventDefault();
  };

  private readonly handleSeekMove = (event: PointerEvent): void => {
    const drag = this.touchSeek;
    if (!drag || drag.id !== event.pointerId) return;
    // A direct tap near the thumb still targets the engraved scale.
    const tap = event.type === 'pointerup' && event.clientX === drag.start && Math.abs(drag.offset) > 1;
    const position = (event.clientX - drag.left - (tap ? 0 : drag.offset)) / drag.span;
    const previous = this.seekInput.value;
    this.seekInput.valueAsNumber = this.duration * Math.min(1, Math.max(0, position));
    if (this.seekInput.value !== previous) this.handleSeekInput();
  };

  private readonly handleSeekEnd = (event: PointerEvent | FocusEvent): void => {
    if (this.touchSeek && 'pointerId' in event) {
      if (this.touchSeek.id !== event.pointerId) return;
      if (event.type === 'pointerup') this.handleSeekMove(event);
    }
    this.touchSeek = undefined;
    this.isSeeking = false;
  };

  private readonly handleSeekInput = (): void => {
    this.isSeeking = true;
    const val = Number(this.seekInput.value);
    this.updateSeekVisuals(val, this.duration);
    this.callbacks.onSeek(val);
  };

  private readonly handleSeekCommit = (): void => {
    this.isSeeking = false;
    this.wakeControls();
  };

  private readonly handleVolumeInput = (): void => {
    const val = Number(this.volumeSlider.value);
    this.callbacks.onVolumeChange(val);
  };

  private readonly handleTrackOffsetSlider = (): void => {
    this.emitTrackOffset(Number(this.trackOffsetSlider.value));
  };

  private readonly handlePhraseOffsetSlider = (): void => {
    this.emitPhraseOffset(Number(this.phraseOffsetSlider.value));
  };

  private toggleMute(): void {
    if (this.volume <= 0 && this.volumeControlSupported) {
      this.callbacks.onVolumeChange(this.lastAudibleVolume);
    } else {
      this.callbacks.onToggleMute();
    }
  }

  private readonly handleFocus = (event: FocusEvent): void => {
    this.dismissOutside(event);
    this.wakeControls();
  };

  private readonly dismissOutside = (event: PointerEvent | FocusEvent): void => {
    if (!this.openPopover) return;
    const target = event.target as Element | null;
    if (target?.closest('.ctrl-popover, .ctrl-track, .ctrl-settings')) return;
    this.closePopovers();
  };

  private readonly handleUserActivity = (): void => this.wakeControls();

  // Only the reflected light moves. Keep the keys and scale stationary.
  public lightDesk(travel: number, coolness: number, energy: number): void {
    const offset = this.reducedMotion ? 0 : Math.round(travel * 400) * .25;
    const cool = coolness > .51;
    if (offset !== this.reflectionOffset) {
      this.reflectionOffset = offset;
      this.reflection.style.setProperty('--reflection-offset', offset + '%');
    }
    if (cool !== this.reflectedShade) {
      this.reflectedShade = cool;
      this.reflection.classList.toggle('is-cool', cool);
    }
    // Low tungsten glow behind the scale. Round before touching the DOM.
    const glow = this.reducedMotion || !this.playing ? 0 : Math.min(1, .25 + Math.round(energy * 14) / 12);
    if (this.lampLevel !== glow) {
      this.lampLevel = glow;
      this.lamp.style.opacity = String(glow);
    }
  }

  private readonly handleFullscreenChange = (): void => {
    const isFs = Boolean(document.fullscreenElement);
    this.fullscreenBtn.innerHTML = isFs ? ICONS.fullscreenExit : ICONS.fullscreenEnter;
    this.fullscreenBtn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Fullscreen');
    this.fullscreenBtn.title = isFs ? 'Exit fullscreen (F)' : 'Fullscreen (F)';
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (document.querySelector('dialog[open]') || event.isComposing) return;
    if (!this.bootDone) return;
    if (this.mode === 'playing') this.wakeControls();
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (event.repeat && /^(?: |k|m|r|f|t|escape)$/i.test(event.key)) {
      event.preventDefault();
      return;
    }
    if (this.openPopover === 'track' && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const choices = [...this.trackOptionButtons.values()];
      const focused = choices.findIndex(item => item === target);
      let next = event.key === 'Home' ? 0 : choices.length - 1;
      if (event.key === 'ArrowUp') next = focused > 0 ? focused - 1 : choices.length - 1;
      if (event.key === 'ArrowDown') next = (focused + 1) % choices.length;
      choices[next]?.focus();
      return;
    }
    if (target === this.seekInput && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      this.callbacks.onSeekRelative(event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -5 : 5);
      return;
    }
    if (target && !(target === this.seekInput && /^[ ktmljfr]$/i.test(event.key))) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
        if (event.key === 'Escape' && this.openPopover) {
          this.closePopovers(true);
        }
        return;
      }
    }

    const key = event.key;
    const lower = key.toLowerCase();

    if (key === 'Escape') {
      if (this.openPopover) {
        event.preventDefault();
        this.closePopovers(true);
        return;
      }
      if (this.transcriptOpen) {
        event.preventDefault();
        this.callbacks.onToggleTranscript();
      }
      return;
    }

    if (key === ' ' || lower === 'k') {
      // Allow Enter/Space to activate focused buttons natively
      if (key === ' ' && target?.tagName === 'BUTTON') return;
      event.preventDefault();
      this.wakeControls();
      if (this.mode === 'cover') {
        this.callbacks.onOpenJournal();
      } else {
        this.callbacks.onTogglePlay();
      }
      return;
    }

    if (lower === 't') {
      event.preventDefault();
      this.closePopovers();
      this.callbacks.onToggleTranscript();
      return;
    }

    if (lower === 'm') {
      event.preventDefault();
      this.wakeControls();
      this.toggleMute();
      return;
    }

    if (lower === 'f' && this.fullscreenSupported) {
      event.preventDefault();
      this.toggleFullscreen();
      return;
    }

    if (this.mode !== 'playing') return;

    if (key === 'ArrowLeft') {
      event.preventDefault();
      this.wakeControls();
      this.callbacks.onSeekRelative(-5);
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      this.wakeControls();
      this.callbacks.onSeekRelative(5);
    } else if (lower === 'j') {
      event.preventDefault();
      this.wakeControls();
      this.callbacks.onSeekRelative(-10);
    } else if (lower === 'l') {
      event.preventDefault();
      this.wakeControls();
      this.callbacks.onSeekRelative(10);
    } else if (lower === 'r') {
      event.preventDefault();
      this.wakeControls();
      this.callbacks.onReplay();
    }
  };

  private togglePopover(which: 'track' | 'calibration'): void {
    const next = this.openPopover === which ? null : which;
    this.openPopover = next;

    this.trackPopover.hidden = next !== 'track';
    this.trackPickerBtn.setAttribute('aria-expanded', String(next === 'track'));

    this.calibrationPopover.hidden = next !== 'calibration';
    this.calibrateBtn.setAttribute('aria-expanded', String(next === 'calibration'));

    if (next === 'calibration') this.calibrationPopover.scrollTop = 0;
    if (next === 'track') this.trackOptionButtons.get(this.trackId)?.focus({ preventScroll: true });
    this.wakeControls();
  }

  private closePopovers(refocus = false): void {
    if (!this.openPopover) return;
    if (refocus) {
      const trigger = this.openPopover === 'track' ? this.trackPickerBtn : this.calibrateBtn;
      trigger.focus({ preventScroll: true });
    }
    this.openPopover = null;
    this.trackPopover.hidden = true;
    this.trackPickerBtn.setAttribute('aria-expanded', 'false');
    this.calibrationPopover.hidden = true;
    this.calibrateBtn.setAttribute('aria-expanded', 'false');
    this.scheduleIdleDim();
  }

  private toggleFullscreen(): void {
    if (!this.fullscreenSupported) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => this.showNotice('Could not leave fullscreen.'));
    } else {
      document.documentElement.requestFullscreen?.().catch(() => this.showNotice('Fullscreen is unavailable.'));
    }
  }

  private emitTrackOffset(ms: number): void {
    const clamped = Math.max(-2000, Math.min(2000, Math.round(ms)));
    this.currentTrackOffsetMs = clamped;
    this.trackOffsetSlider.value = String(clamped);
    this.trackOffsetReadout.textContent = `${clamped > 0 ? '+' : ''}${clamped} ms`;
    this.callbacks.onTrackOffsetChange(this.trackId, clamped);
  }

  private emitPhraseOffset(ms: number): void {
    if (this.currentLineIndex === null) return;
    const clamped = Math.max(-1500, Math.min(1500, Math.round(ms)));
    this.currentLineOffsetMs = clamped;
    this.phraseOffsetSlider.value = String(clamped);
    this.phraseOffsetReadout.textContent = `${clamped > 0 ? '+' : ''}${clamped} ms`;
    this.callbacks.onPhraseOffsetChange(this.trackId, this.currentLineIndex, clamped);
  }

  private wakeControls(): void {
    this.barEl.classList.remove('is-dimmed');
    this.scheduleIdleDim();
  }

  private scheduleIdleDim(): void {
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }

    if (
      this.disposed ||
      this.reducedMotion ||
      this.mode !== 'playing' ||
      !this.playing ||
      this.openPopover !== null ||
      this.transcriptOpen ||
      this.endedVisible
    ) {
      this.barEl.classList.remove('is-dimmed');
      return;
    }

    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      if (
        !this.disposed &&
        this.mode === 'playing' &&
        this.playing &&
        this.openPopover === null &&
        !this.transcriptOpen &&
        !this.endedVisible
      ) {
        this.barEl.classList.add('is-dimmed');
      }
    }, IDLE_DIM_DELAY_MS);
  }

  private syncModeUI(immediate = false): void {
    const isCover = this.mode === 'cover';

    if (immediate) {
      this.coverEl.classList.add('is-immediate');
      this.barEl.classList.add('is-immediate');
    }

    this.coverEl.classList.toggle('is-hidden', !isCover);
    this.coverEl.setAttribute('aria-hidden', String(!isCover));
    if ('inert' in this.coverEl) {
      this.coverEl.inert = !this.bootDone || !isCover;
    }

    this.barEl.classList.toggle('is-visible', !isCover);
    this.barEl.setAttribute('aria-hidden', String(isCover));
    if ('inert' in this.barEl) {
      (this.barEl as HTMLElement & { inert: boolean }).inert = isCover;
    }

    if (immediate) {
      void this.coverEl.offsetWidth;
      void this.barEl.offsetWidth;
      window.requestAnimationFrame(() => {
        if (this.disposed) return;
        this.coverEl.classList.remove('is-immediate');
        this.barEl.classList.remove('is-immediate');
      });
    }

    if (isCover) {
      this.barEl.classList.remove('is-dimmed');
      this.closePopovers();
      this.hideEndedPrompt();
      if (this.idleTimer !== null) {
        window.clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }
    } else {
      this.scheduleIdleDim();
    }
  }

  private announcePlayback(): void {
    if (this.mode === 'cover' || !this.bootDone) return;
    const track = this.tracks.find(t => t.id === this.trackId);
    const state = this.endedVisible ? 'Finished' : this.playing ? 'Playing' : 'Paused';
    const message = `${state}. ${track?.title ?? ''}`;
    if (this.statusEl.textContent !== message) this.statusEl.textContent = message;
  }

  private syncTrackUI(): void {
    const track = this.tracks.find((t) => t.id === this.trackId);
    // The cover also reappears when the listener returns from a different song.
    this.coverEl.querySelectorAll<HTMLButtonElement>('[data-cover-track]').forEach((btn) => {
      if (btn.dataset.coverTrack === this.trackId) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
    this.openJournalBtn.setAttribute('aria-labelledby', `cover-action cover-title-${this.trackId}`);
    const action = this.openJournalBtn.querySelector('span');
    if (track && action?.textContent?.startsWith('Play song ')) {
      action.textContent = `Play song ${track.romanNumeral}`;
      this.openJournalBtn.setAttribute('aria-label', action.textContent);
    }
    const romanEl = this.trackPickerBtn.querySelector('.ctrl-roman');
    if (romanEl) {
      romanEl.textContent = track?.romanNumeral ?? 'I';
    }
    const title = this.trackPickerBtn.querySelector('.ctrl-song-title');
    if (title) title.textContent = track?.title ?? '';
    this.barEl.querySelector('.ctrl-current-title')!.textContent = track?.title ?? '';
    this.trackPickerBtn.title = `Select song · ${track?.title ?? ''}`;
    this.trackPickerBtn.setAttribute('aria-label', this.trackPickerBtn.title);
    this.trackOptionButtons.forEach((btn, id) => {
      const selected = id === this.trackId;
      btn.classList.toggle('is-active', selected);
      btn.setAttribute('aria-pressed', String(selected));
    });
  }

  private updateSeekVisuals(timeSec: number, durationSec: number): void {
    const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 1;
    const safeTime = Math.max(0, Math.min(safeDuration, Number.isFinite(timeSec) ? timeSec : 0));
    const pct = (safeTime / safeDuration) * 100;

    if (this.seekInput.max !== String(safeDuration)) this.seekInput.max = String(safeDuration);
    if (!this.isSeeking) this.seekInput.value = String(safeTime);
    this.seekInput.style.setProperty('--seek-pct', `${pct.toFixed(2)}%`);
    const elapsed = formatTime(safeTime);
    const total = formatTime(durationSec);
    const text = `${elapsed} / ${total}`;
    if (this.timeReadout.textContent !== text || !this.seekInput.hasAttribute('aria-valuetext')) {
      this.seekInput.setAttribute('aria-valuetext', `${spokenTime(safeTime)} of ${spokenTime(durationSec)}`);
      this.elapsedReadout.textContent = elapsed;
      this.totalReadout.textContent = ' / ' + total;
    }
  }

  public getBottomInset(mode: AppMode = this.mode): number {
    const el = mode === 'cover' ? this.coverMargin : this.barEl;
    return el.offsetHeight + parseFloat(getComputedStyle(el).bottom);
  }

  // Public API
  public setBootProgress(progress01: number, label?: string): void {
    if (this.disposed) return;
    const clamped = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
    this.bootProgress = Math.max(this.bootProgress, clamped);
    const pct = Math.round(this.bootProgress * 100);
    this.bootFillEl.style.transform = `scaleX(${this.bootProgress.toFixed(4)})`;
    this.bootTrackEl.setAttribute('aria-valuenow', String(pct));
    if (label !== undefined) {
      this.bootStatusEl.textContent = label;
    }
  }

  public finishBoot(immediate = false): void {
    if (this.disposed) return;
    this.bootDone = true;
    if (immediate) this.coverEl.classList.add('is-immediate');
    this.rootEl.classList.remove('is-arriving');
    this.coverEl.inert = this.mode !== 'cover';
    this.bootProgress = 1;
    this.bootFillEl.style.transform = 'scaleX(1)';
    this.bootTrackEl.setAttribute('aria-valuenow', '100');

    if (immediate) {
      this.bootCurtainEl.classList.add('is-immediate');
    }

    if (this.bootCurtainEl.contains(document.activeElement)) this.openJournalBtn.focus({ preventScroll: true });
    this.bootCurtainEl.classList.add('is-done');
    this.bootCurtainEl.setAttribute('aria-hidden', 'true');
    if ('inert' in this.bootCurtainEl) {
      (this.bootCurtainEl as HTMLElement & { inert: boolean }).inert = true;
    }

    if (immediate) {
      void this.bootCurtainEl.offsetWidth;
      window.requestAnimationFrame(() => {
        if (this.disposed) return;
        this.bootCurtainEl.classList.remove('is-immediate');
        this.coverEl.classList.remove('is-immediate');
      });
    }
  }

  public isBootFinished(): boolean {
    return this.bootDone;
  }

  public setMode(mode: AppMode, immediate = false): void {
    if (this.mode === mode && !immediate) return;
    const active = document.activeElement;
    const focus = !immediate && this.rootEl.contains(active);
    if (focus && active instanceof HTMLElement) active.blur();
    // Keep the audition wording on the slip until it has left the desk.
    if (this.mode === 'playing' && mode === 'cover' && this.openJournalBtn.getAttribute('aria-label') !== 'Open journal') {
      this.openJournalBtn.setAttribute('aria-label', 'Open journal');
      this.openJournalBtn.querySelector('span')!.textContent = 'Open journal';
    }
    this.mode = mode;
    this.syncModeUI(immediate);
    if (focus) (mode === 'cover' ? this.openJournalBtn : this.playPauseBtn).focus({ preventScroll: true });
  }

  public setTrack(trackId: TrackId): void {
    this.trackId = trackId;
    this.syncTrackUI();
    this.announcePlayback();
  }

  public setPlaying(playing: boolean): void {
    this.playing = playing;
    this.playPauseBtn.innerHTML = playing ? ICONS.pause : ICONS.play;
    this.playPauseBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    if (playing) {
      this.hideEndedPrompt();
      this.scheduleIdleDim();
    } else {
      this.wakeControls();
    }
    this.announcePlayback();
  }

  public setTime(timeSec: number, durationSec: number): void {
    this.currentTime = timeSec;
    this.duration = durationSec;
    // The two codas and the quiet second verse leave the desk light lower.
    // This only affects an idle player, never a paused or focused control.
    const intimate = this.trackId === 'track1' ? timeSec >= 244.48
      : timeSec >= 243 || (timeSec >= 66.26 && timeSec <= 92.61);
    if (this.intimatePassage !== intimate) {
      this.intimatePassage = intimate;
      this.barEl.classList.toggle('is-intimate', intimate);
    }
    if (!this.isSeeking) {
      this.updateSeekVisuals(timeSec, durationSec);
    }
  }

  public setVolume(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    this.volumeSlider.value = String(muted ? 0 : volume);
    this.volumeSlider.style.setProperty('--vol-pct', `${((muted ? 0 : volume) * 100).toFixed(1)}%`);
    this.muteBtn.innerHTML = muted || volume <= 0.001 ? ICONS.volumeMuted : ICONS.volumeHigh;
    if (volume > 0) this.lastAudibleVolume = volume;
    this.muteBtn.setAttribute('aria-label', muted || volume <= 0.001 ? 'Unmute' : 'Mute');
    this.muteBtn.title = muted || volume <= 0.001 ? 'Unmute (M)' : 'Mute (M)';
    this.settingsMuteBtn.innerHTML = this.muteBtn.innerHTML;
    this.settingsMuteBtn.setAttribute('aria-label', this.muteBtn.getAttribute('aria-label')!);
    this.volumeReadout.textContent = `${Math.round((muted ? 0 : volume) * 100)}%`;
    this.volumeSlider.setAttribute('aria-valuetext', this.volumeReadout.textContent);
  }

  public setPlayBoth(enabled: boolean): void {
    this.playBoth = enabled;
    this.playBothBtn.classList.toggle('is-active', enabled);
    this.playBothBtn.setAttribute('aria-pressed', String(enabled));
  }

  public setTranscriptOpen(open: boolean): void {
    this.transcriptOpen = open;
    this.coverEl.querySelector('[data-action="open-transcript"]')?.setAttribute('aria-expanded', String(open));
    this.transcriptBtn.classList.toggle('is-active', open);
    this.transcriptBtn.setAttribute('aria-expanded', String(open));
    this.scheduleIdleDim();
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
    this.wakeControls();
    document.documentElement.dataset.reducedMotion = enabled ? 'true' : 'false';
    this.motionBtn.classList.toggle('is-active', enabled);
    this.motionBtn.setAttribute('aria-pressed', String(enabled));
    this.motionBtn.setAttribute('aria-label', 'Reduced motion');
    this.setTilt(this.tilt);
  }

  public setTilt(state: TiltState): void {
    const warning = 'Tilt is unavailable. You can still use touch controls.';
    if (state === 'denied' && this.tilt !== 'denied') this.showNotice(warning, 4000);
    else if ((state !== 'denied' || this.reducedMotion) && this.noticeTextEl.textContent === warning) this.hideNotice();
    this.tilt = state;
    const enabled = state === 'on' && !this.reducedMotion;
    this.tiltBtn.hidden = state === 'unavailable';
    this.tiltBtn.disabled = this.reducedMotion || state === 'pending';
    this.tiltBtn.classList.toggle('is-active', enabled);
    this.tiltBtn.setAttribute('aria-pressed', String(enabled));
    this.tiltBtn.textContent = this.reducedMotion ? 'Tilt off in reduced motion'
      : state === 'pending' ? 'Checking tilt…'
      : state === 'denied' ? 'Retry tilt access'
      : 'Tilt to look around';
  }

  public setCalibration(
    trackId: TrackId,
    offsetMs: number,
    currentLineIndex: number | null,
    currentLineOffsetMs: number
  ): void {
    if (trackId !== this.trackId) return;
    if (
      this.currentTrackOffsetMs === offsetMs &&
      this.currentLineIndex === currentLineIndex &&
      this.currentLineOffsetMs === currentLineOffsetMs &&
      this.phraseOffsetSlider.disabled === (currentLineIndex === null)
    ) return;
    this.currentTrackOffsetMs = Math.round(offsetMs);
    this.trackOffsetSlider.value = String(Math.max(-2000, Math.min(2000, this.currentTrackOffsetMs)));
    this.trackOffsetReadout.textContent = `${this.currentTrackOffsetMs > 0 ? '+' : ''}${this.currentTrackOffsetMs} ms`;

    this.currentLineIndex = currentLineIndex;
    this.currentLineOffsetMs = Math.round(currentLineOffsetMs);
    const hasLine = currentLineIndex !== null;
    this.phraseSection.classList.toggle('is-disabled', !hasLine);
    this.phraseOffsetSlider.disabled = !hasLine;
    this.phraseSection.querySelectorAll('button').forEach(btn => { btn.disabled = !hasLine; });
    this.phraseLabel.textContent = hasLine ? `Line ${currentLineIndex + 1}` : 'Current line';
    this.phraseOffsetSlider.value = String(Math.max(-1500, Math.min(1500, this.currentLineOffsetMs)));
    this.phraseOffsetReadout.textContent = `${this.currentLineOffsetMs > 0 ? '+' : ''}${this.currentLineOffsetMs} ms`;
  }

  public showEndedPrompt(options: { showContinueToTrack2: boolean }): void {
    const focus = this.barEl.contains(document.activeElement)
      && !!document.activeElement?.closest('.controls-transport, .ctrl-btn--cover');
    this.endedVisible = true;
    this.barEl.classList.add('is-finished');
    this.announcePlayback();
    this.endedContinueBtn.hidden = !options.showContinueToTrack2;
    this.endedPromptEl.hidden = false;
    if (focus) this.endedPromptEl.querySelector('button')?.focus({ preventScroll: true });
    this.wakeControls();
  }

  public hideEndedPrompt(): void {
    if (!this.endedVisible) return;
    this.barEl.classList.remove('is-finished');
    if (this.endedPromptEl.contains(document.activeElement) && this.mode === 'playing') {
      this.playPauseBtn.focus({ preventScroll: true });
    }
    this.endedVisible = false;
    this.endedPromptEl.hidden = true;
    this.scheduleIdleDim();
  }

  public showNotice(message: string, durationMs = 4500): void {
    if (this.noticeTimer !== null) {
      window.clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.noticeTextEl.textContent = message;
    this.noticeEl.hidden = false;
    this.noticeEl.classList.add('is-visible');

    if (durationMs > 0) {
      this.noticeTimer = window.setTimeout(() => {
        this.hideNotice();
      }, durationMs);
    }
  }

  public hideNotice(): void {
    if (this.noticeTimer !== null) {
      window.clearTimeout(this.noticeTimer);
      this.noticeTimer = null;
    }
    this.noticeEl.classList.remove('is-visible');
    this.noticeEl.hidden = true;
  }

  public setLoading(loading: boolean): void {
    this.loadingEl.hidden = !loading;
    this.loadingEl.setAttribute('aria-hidden', String(!loading));
  }

  public getFocusTargetForCover(): HTMLButtonElement {
    return this.openJournalBtn;
  }

  public getState(): {
    mode: AppMode;
    trackId: TrackId;
    playing: boolean;
    volume: number;
    muted: boolean;
    playBoth: boolean;
    reducedMotion: boolean;
    endedVisible: boolean;
    currentTime: number;
    duration: number;
  } {
    return {
      mode: this.mode,
      trackId: this.trackId,
      playing: this.playing,
      volume: this.volume,
      muted: this.muted,
      playBoth: this.playBoth,
      reducedMotion: this.reducedMotion,
      endedVisible: this.endedVisible,
      currentTime: this.currentTime,
      duration: this.duration,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    if (this.idleTimer !== null) window.clearTimeout(this.idleTimer);
    if (this.noticeTimer !== null) window.clearTimeout(this.noticeTimer);

    this.coverEl.removeEventListener('click', this.handleCoverClick);
    this.barEl.removeEventListener('click', this.handleBarClick);

    this.seekInput.removeEventListener('pointerdown', this.handleSeekStart);
    this.seekInput.removeEventListener('pointermove', this.handleSeekMove);
    this.seekInput.removeEventListener('touchstart', this.preventNativeDrag);
    this.seekInput.removeEventListener('input', this.handleSeekInput);
    this.seekInput.removeEventListener('change', this.handleSeekCommit);
    this.seekInput.removeEventListener('lostpointercapture', this.handleSeekEnd);
    this.seekInput.removeEventListener('blur', this.handleSeekEnd);
    document.removeEventListener('pointerup', this.handleSeekEnd);
    document.removeEventListener('pointercancel', this.handleSeekEnd);

    this.volumeSlider.removeEventListener('input', this.handleVolumeInput);
    this.trackOffsetSlider.removeEventListener('input', this.handleTrackOffsetSlider);
    this.phraseOffsetSlider.removeEventListener('input', this.handlePhraseOffsetSlider);

    document.removeEventListener('keydown', this.handleKeyDown);
    document.removeEventListener('pointerdown', this.dismissOutside);
    document.removeEventListener('pointerdown', this.handleUserActivity);
    document.removeEventListener('pointermove', this.handleUserActivity);
    document.removeEventListener('touchstart', this.handleUserActivity);
    document.removeEventListener('focusin', this.handleFocus);
    document.removeEventListener('fullscreenchange', this.handleFullscreenChange);

    this.rootEl.remove();
  }
}
