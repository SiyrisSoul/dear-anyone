import type { TrackMeta } from '../types.ts';

export interface AudioClockCallbacks {
  onPlayStateChange?: (playing: boolean) => void;
  onEnded?: () => void;
  onTimeUpdate?: (timeSec: number, durationSec: number) => void;
  onError?: (message: string) => void;
  onAutoplayBlocked?: () => void;
  onAudioInterrupt?: () => void;
}

const NOISE_GATE_FLOOR = 0.032;
const ENERGY_SMOOTHING_ATTACK = 0.38;
const ENERGY_SMOOTHING_RELEASE = 0.14;
const ENERGY_ZERO_SNAP = 0.004;

export class AudioClock {
  private readonly audio: HTMLAudioElement;
  private readonly callbacks: AudioClockCallbacks;

  private audioContext: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private timeBins: Uint8Array<ArrayBuffer> | null = null;
  private sourceAttempted = false;

  private currentTrack: TrackMeta | null = null;
  private pendingSeekSec: number | null = null;
  private smoothedEnergy = 0;
  private disposed = false;
  private volumeWritable: boolean | null = null;
  private desiredVolume = 1;
  private lastKnownPlaying = false;
  private attempt = 0;

  constructor(callbacks: AudioClockCallbacks = {}) {
    this.callbacks = callbacks;

    this.audio = document.createElement('audio');
    this.audio.preload = 'metadata';
    this.audio.crossOrigin = 'anonymous';
    this.audio.setAttribute('playsinline', '');
    (this.audio as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    this.audio.volume = this.desiredVolume;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.audio.addEventListener('play', this.handlePlay);
    this.audio.addEventListener('pause', this.handlePause);
    this.audio.addEventListener('ended', this.handleEnded);
    this.audio.addEventListener('timeupdate', this.handleTimeUpdate);
    this.audio.addEventListener('loadedmetadata', this.handleLoadedMetadata);
    this.audio.addEventListener('durationchange', this.handleTimeUpdate);
    this.audio.addEventListener('error', this.handleError);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private unbindEvents(): void {
    this.audio.removeEventListener('play', this.handlePlay);
    this.audio.removeEventListener('pause', this.handlePause);
    this.audio.removeEventListener('ended', this.handleEnded);
    this.audio.removeEventListener('timeupdate', this.handleTimeUpdate);
    this.audio.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
    this.audio.removeEventListener('durationchange', this.handleTimeUpdate);
    this.audio.removeEventListener('error', this.handleError);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
  }

  private readonly handlePlay = (): void => {
    this.lastKnownPlaying = true;
    this.callbacks.onPlayStateChange?.(true);
  };

  private readonly handlePause = (): void => {
    const wasPlaying = this.lastKnownPlaying;
    this.lastKnownPlaying = false;
    this.smoothedEnergy = 0;
    this.callbacks.onPlayStateChange?.(false);

    if (wasPlaying && !this.audio.ended && document.visibilityState === 'hidden') {
      this.callbacks.onAudioInterrupt?.();
    }
  };

  private readonly handleEnded = (): void => {
    this.lastKnownPlaying = false;
    this.smoothedEnergy = 0;
    this.callbacks.onPlayStateChange?.(false);
    this.callbacks.onTimeUpdate?.(this.getDuration(), this.getDuration());
    this.callbacks.onEnded?.();
  };

  private readonly handleTimeUpdate = (): void => {
    if (this.disposed) return;
    this.callbacks.onTimeUpdate?.(this.getTime(), this.getDuration());
  };

  private readonly handleLoadedMetadata = (): void => {
    if (this.disposed) return;
    if (this.pendingSeekSec !== null) {
      const target = this.clampTime(this.pendingSeekSec);
      this.pendingSeekSec = null;
      try {
        this.audio.currentTime = target;
      } catch {
        // Ignore seek errors on unbuffered streams
      }
    }
    this.callbacks.onTimeUpdate?.(this.getTime(), this.getDuration());
  };

  private readonly handleError = (): void => {
    if (this.disposed) return;
    const mediaError = this.audio.error;
    if (!mediaError) return;
    // A network failure can leave paused=false with a rejected play promise.
    // Retain the last usable position for a one-tap retry of this same file.
    this.attempt++;
    this.pendingSeekSec = this.getTime();
    this.audio.pause();
    const messages: Record<number, string> = {
      1: 'Audio loading was aborted.',
      2: 'Network error while loading audio.',
      3: 'Audio could not be decoded.',
      4: 'Audio file could not be loaded.',
    };
    this.lastKnownPlaying = false;
    this.smoothedEnergy = 0;
    this.callbacks.onPlayStateChange?.(false);
    this.callbacks.onError?.(messages[mediaError.code] ?? 'Audio playback error.');
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (document.visibilityState === 'visible') {
      if (this.audioContext && this.audioContext.state === 'suspended' && !this.audio.paused) {
        this.audioContext.resume().catch(() => {
          this.callbacks.onAudioInterrupt?.();
        });
      }
      this.callbacks.onTimeUpdate?.(this.getTime(), this.getDuration());
    }
  };

  private readonly handleAudioContextStateChange = (): void => {
    if (this.disposed || !this.audioContext) return;
    const state = this.audioContext.state as string;
    if (state === 'interrupted' && !this.isPaused()) {
      this.pause();
      this.callbacks.onAudioInterrupt?.();
    }
  };

  public unlockAudio(): void {
    if (this.disposed) return;

    if (!this.audioContext) {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;

        this.audioContext = new AudioCtx();
        this.audioContext.addEventListener('statechange', this.handleAudioContextStateChange);

        if (!this.sourceAttempted) {
          this.sourceAttempted = true;
          this.sourceNode = this.audioContext.createMediaElementSource(this.audio);
          this.analyserNode = this.audioContext.createAnalyser();
          this.analyserNode.fftSize = 256;
          this.analyserNode.smoothingTimeConstant = 0.82;

          this.sourceNode.connect(this.analyserNode);
          this.analyserNode.connect(this.audioContext.destination);

          this.freqBins = new Uint8Array(new ArrayBuffer(this.analyserNode.frequencyBinCount));
          this.timeBins = new Uint8Array(new ArrayBuffer(this.analyserNode.fftSize));
        }
      } catch {
        // Once the element is routed through Web Audio the analyser is optional.
        if (this.sourceNode && this.audioContext) {
          this.sourceNode.disconnect();
          this.sourceNode.connect(this.audioContext.destination);
        }
        this.analyserNode = null;
        this.freqBins = null;
        this.timeBins = null;
      }
    }

    if (this.audioContext && this.audioContext.state !== 'running') {
      this.audioContext.resume().catch(() => {
        // Some browsers require a subsequent gesture; keep playback flowing.
      });
    }
  }

  private hasFailed(): boolean {
    return !!this.audio.error || this.audio.networkState === HTMLMediaElement.NETWORK_NO_SOURCE;
  }

  public async loadTrack(meta: TrackMeta, autoPlay = false): Promise<void> {
    if (this.disposed) return;

    const isSameTrack = this.currentTrack?.id === meta.id && this.audio.getAttribute('src') === meta.audioUrl;
    this.currentTrack = meta;

    if (!isSameTrack || this.hasFailed()) {
      this.attempt++;
      this.smoothedEnergy = 0;
      this.pendingSeekSec = null;
      this.lastKnownPlaying = false;
      this.audio.pause();
      this.audio.src = meta.audioUrl;
      this.audio.load();
      this.callbacks.onTimeUpdate?.(0, meta.durationSec);
    }

    if (autoPlay) {
      await this.play();
    }
  }

  public async play(): Promise<boolean> {
    if (this.disposed) return false;
    this.unlockAudio();
    const attempt = ++this.attempt;
    if (this.currentTrack && this.hasFailed()) {
      this.pendingSeekSec = this.getTime();
      this.audio.load();
    }

    try {
      await this.audio.play();
      if (attempt !== this.attempt || this.disposed) return false;
      this.lastKnownPlaying = true;
      return true;
    } catch (err) {
      if (attempt !== this.attempt || this.disposed) return false;
      this.lastKnownPlaying = false;
      this.smoothedEnergy = 0;
      const error = err as DOMException | Error | undefined;
      if (error && (error.name === 'NotAllowedError' || error.name === 'AbortError')) {
        if (error.name === 'NotAllowedError') {
          this.callbacks.onAutoplayBlocked?.();
        }
      } else {
        this.callbacks.onError?.('Unable to start audio playback.');
      }
      this.callbacks.onPlayStateChange?.(false);
      return false;
    }
  }

  public pause(): void {
    if (this.disposed) return;
    this.attempt++;
    this.audio.pause();
    this.smoothedEnergy = 0;
  }

  public async togglePlay(): Promise<boolean> {
    if (this.isPaused() || this.isEnded()) {
      return this.play();
    }
    this.pause();
    return false;
  }

  public seek(timeSec: number): void {
    if (this.disposed) return;
    const clamped = this.clampTime(timeSec);

    if (this.audio.readyState < 1 || this.hasFailed()) {
      this.pendingSeekSec = clamped;
      this.callbacks.onTimeUpdate?.(clamped, this.getDuration());
      return;
    }

    try {
      this.audio.currentTime = clamped;
      this.pendingSeekSec = null;
    } catch {
      this.pendingSeekSec = clamped;
    }
    this.callbacks.onTimeUpdate?.(this.getTime(), this.getDuration());
  }

  public canControlVolume(): boolean {
    if (this.volumeWritable !== null) return this.volumeWritable;
    // Detect read-only volume (e.g. iOS Safari ignores JS writes to audio.volume).
    try {
      const prev = this.audio.volume;
      const probe = prev > 0.5 ? 0.49 : 0.51;
      this.audio.volume = probe;
      const writable = Math.abs(this.audio.volume - probe) < 0.05;
      this.audio.volume = prev;
      this.volumeWritable = writable;
      return writable;
    } catch {
      this.volumeWritable = false;
      return false;
    }
  }

  public setVolume(v: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
    this.desiredVolume = clamped;
    try {
      this.audio.volume = clamped;
      if (clamped > 0 && this.audio.muted) {
        this.audio.muted = false;
      }
    } catch {
      // Ignore on restricted platforms
    }
  }

  public getVolume(): number {
    return this.canControlVolume() ? this.audio.volume : this.desiredVolume;
  }

  public setMuted(muted: boolean): void {
    this.audio.muted = muted;
    if (muted) {
      this.smoothedEnergy = 0;
    }
  }

  public isMuted(): boolean {
    return this.audio.muted || this.audio.volume === 0;
  }

  public getTime(): number {
    if (this.pendingSeekSec !== null) {
      return this.pendingSeekSec;
    }
    const t = this.audio.currentTime;
    return Number.isFinite(t) && t >= 0 ? t : 0;
  }

  public getDuration(): number {
    const d = this.audio.duration;
    if (Number.isFinite(d) && d > 0) return d;
    return this.currentTrack?.durationSec ?? 0;
  }

  public isPaused(): boolean {
    return this.audio.paused || this.hasFailed();
  }

  public isEnded(): boolean {
    return this.audio.ended;
  }

  public getAudioEnergy(): number {
    if (
      this.disposed ||
      this.audio.paused ||
      this.audio.ended ||
      this.audio.muted ||
      this.audio.volume <= 0.001 ||
      !this.analyserNode ||
      !this.freqBins ||
      !this.timeBins ||
      !this.audioContext ||
      this.audioContext.state !== 'running'
    ) {
      this.smoothedEnergy *= 1 - ENERGY_SMOOTHING_RELEASE;
      if (this.smoothedEnergy < ENERGY_ZERO_SNAP) {
        this.smoothedEnergy = 0;
      }
      return this.smoothedEnergy;
    }

    this.analyserNode.getByteFrequencyData(this.freqBins);
    this.analyserNode.getByteTimeDomainData(this.timeBins);

    // Weighted vocal/acoustic band average (roughly 80Hz - 4kHz)
    let freqSum = 0;
    const endBin = Math.min(this.freqBins.length, 28);
    for (let i = 1; i < endBin; i++) {
      freqSum += this.freqBins[i];
    }
    const freqAvg = endBin > 1 ? freqSum / ((endBin - 1) * 255) : 0;

    // RMS from time-domain waveform
    let sqSum = 0;
    for (let i = 0; i < this.timeBins.length; i++) {
      const centered = (this.timeBins[i] - 128) / 128;
      sqSum += centered * centered;
    }
    const rms = Math.sqrt(sqSum / this.timeBins.length);

    const combined = Math.min(1, freqAvg * 0.65 + rms * 1.35);
    const gated = combined <= NOISE_GATE_FLOOR ? 0 : (combined - NOISE_GATE_FLOOR) / (1 - NOISE_GATE_FLOOR);
    const shaped = Math.min(1, Math.pow(gated, 0.92));

    const alpha = shaped > this.smoothedEnergy ? ENERGY_SMOOTHING_ATTACK : ENERGY_SMOOTHING_RELEASE;
    this.smoothedEnergy += (shaped - this.smoothedEnergy) * alpha;

    if (this.smoothedEnergy < ENERGY_ZERO_SNAP) {
      this.smoothedEnergy = 0;
    }
    return this.smoothedEnergy;
  }

  private clampTime(timeSec: number): number {
    const duration = this.getDuration();
    const safe = Number.isFinite(timeSec) ? timeSec : 0;
    if (duration > 0) {
      return Math.max(0, Math.min(duration, safe));
    }
    return Math.max(0, safe);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unbindEvents();

    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();

    if (this.audioContext) {
      this.audioContext.removeEventListener('statechange', this.handleAudioContextStateChange);
    }

    try {
      this.sourceNode?.disconnect();
      this.analyserNode?.disconnect();
    } catch {
      // Ignore disconnect errors during teardown
    }

    this.sourceNode = null;
    this.analyserNode = null;
    this.freqBins = null;
    this.timeBins = null;

    if (this.audioContext) {
      this.audioContext.close().catch(() => {
        // Ignore close errors
      });
      this.audioContext = null;
    }
  }
}
