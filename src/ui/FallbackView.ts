import { formatTime } from './Controls';
import { markLyric, writeLyric } from './LyricInk.ts';
import type { TrackId, TrackMeta, TrackTranscript } from '../types.ts';

export interface FallbackViewOptions {
  tracks: TrackMeta[];
  firstTrack: TrackId;
  cue: number;
  transcripts: Record<TrackId, TrackTranscript>;
}

export class FallbackView {
  private readonly rootEl: HTMLElement;
  private readonly audioEl: HTMLAudioElement;
  private readonly statusEl: HTMLElement;
  private readonly lyricsEl: HTMLElement;
  private readonly motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly tracks: TrackMeta[];
  private readonly transcripts: Record<TrackId, TrackTranscript>;
  private readonly trackButtons: Map<TrackId, HTMLButtonElement> = new Map();
  private readonly lineButtons: Map<number, HTMLButtonElement> = new Map();

  private activeTrackId: TrackId;
  private activeLineIndex: number | null = null;
  private disposed = false;

  constructor(container: HTMLElement, options: FallbackViewOptions) {
    this.tracks = options.tracks;
    this.transcripts = options.transcripts;
    this.activeTrackId = options.firstTrack;

    this.rootEl = document.createElement('main');
    this.rootEl.className = 'fallback-view';
    this.rootEl.innerHTML = `
      <header class="fallback-header">
        <figure class="fallback-cover-frame">
          <img
            src="/media/Dear-Anyone.jpg"
            alt="Dear Anyone — handwritten journal cover"
            class="fallback-cover-img"
          />
        </figure>
        <div class="fallback-meta">
          <h1 class="fallback-title">Dear Anyone</h1>
          <p class="fallback-note">
            Select a line to play from there, or
            <a href="/static.html" class="fallback-static-link">read both songs</a>.
          </p>
          <div class="fallback-tracks" role="group" aria-label="Songs">
            ${this.tracks
              .map(
                (t) => `
              <button type="button" class="fallback-track-btn" data-fallback-track="${t.id}">
                <span>${t.romanNumeral}.</span> ${t.title}
              </button>
            `
              )
              .join('')}
          </div>
        </div>
      </header>
      <div class="fallback-player">
        <audio class="fallback-audio" controls preload="metadata"></audio>
        <button class="fallback-print" type="button" aria-label="Print lettering"
          aria-pressed="false" title="Switch to print lettering">Aa</button>
        <div class="fallback-status" role="status"></div>
      </div>
      <section class="fallback-lyrics" aria-label="Lyrics"></section>
    `;

    this.audioEl = this.rootEl.querySelector('.fallback-audio') as HTMLAudioElement;
    this.statusEl = this.rootEl.querySelector('.fallback-status') as HTMLElement;
    this.lyricsEl = this.rootEl.querySelector('.fallback-lyrics') as HTMLElement;
    this.rootEl.querySelectorAll<HTMLButtonElement>('[data-fallback-track]').forEach((btn) => {
      this.trackButtons.set(btn.dataset.fallbackTrack as TrackId, btn);
    });

    container.replaceChildren(this.rootEl);
    this.selectTrack(this.activeTrackId, false);
    this.bindEvents();
    if (options.cue) this.audioEl.currentTime = options.cue;
  }

  private bindEvents(): void {
    this.rootEl.addEventListener('click', this.handleClick);
    this.audioEl.addEventListener('timeupdate', this.handleTimeUpdate);
    this.audioEl.addEventListener('playing', this.clearStatus);
    this.audioEl.addEventListener('error', this.showError);
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = (event.target as HTMLElement | null)?.closest('button');
    if (!target) return;

    if (target.classList.contains('fallback-print')) {
      const rect = this.rootEl.getBoundingClientRect();
      const center = document.elementFromPoint(rect.width / 2, rect.height / 2);
      const line = center?.closest('.fallback-line');
      const print = this.rootEl.classList.toggle('is-typeset');
      target.setAttribute('aria-pressed', String(print));
      target.title = print ? 'Switch to handwriting' : 'Switch to print lettering';
      line?.scrollIntoView({ block: 'center' });
      return;
    }

    const trackId = target.dataset.fallbackTrack as TrackId | undefined;
    if (trackId) {
      this.selectTrack(trackId, true);
      return;
    }

    const startStr = target.dataset.lineStart;
    if (startStr !== undefined) {
      const startSec = Number(startStr);
      if (Number.isFinite(startSec)) {
        this.audioEl.currentTime = startSec;
        this.play();
      }
    }
  };

  private readonly clearStatus = (): void => {
    this.statusEl.textContent = '';
  };

  private readonly showError = (): void => {
    this.statusEl.textContent = 'Unable to load this song. Try the other recording or the static edition.';
  };

  private play(): void {
    this.audioEl.play().catch((error: DOMException) => {
      if (this.disposed || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') this.statusEl.textContent = 'Use the play button to start listening.';
      else this.showError();
    });
  }

  private readonly handleTimeUpdate = (): void => {
    if (this.disposed) return;
    const transcript = this.transcripts[this.activeTrackId];
    if (!transcript) return;
    const timeSec = this.audioEl.currentTime || 0;

    let match;
    for (const line of transcript.lines) {
      if (line.isBlank || line.text.trim().length === 0) continue;
      if (line.start_s > timeSec) break;
      match = timeSec <= line.end_s + 0.18 ? line : undefined;
    }

    const matched = match?.lineIndex ?? null;
    if (match) {
      const btn = this.lineButtons.get(match.lineIndex);
      if (btn) markLyric(btn, match, timeSec, this.motion.matches);
    }
    if (matched === this.activeLineIndex) return;
    if (this.activeLineIndex !== null) {
      const prev = this.lineButtons.get(this.activeLineIndex);
      prev?.classList.remove('is-active');
      prev?.removeAttribute('aria-current');
    }
    this.activeLineIndex = matched;
    if (matched !== null) {
      const next = this.lineButtons.get(matched);
      next?.classList.add('is-active');
      next?.setAttribute('aria-current', 'true');
    }
  };

  private selectTrack(trackId: TrackId, autoPlay: boolean): void {
    const track = this.tracks.find((t) => t.id === trackId);
    if (!track) return;

    this.activeTrackId = trackId;
    this.activeLineIndex = null;
    this.clearStatus();
    this.trackButtons.forEach((btn, id) => {
      const active = id === trackId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.audioEl.setAttribute('aria-label', track.title);
    this.audioEl.src = track.audioUrl;
    this.audioEl.load();
    this.renderLyrics(trackId);

    if (autoPlay) {
      this.play();
    }
  }

  private renderLyrics(trackId: TrackId): void {
    const transcript = this.transcripts[trackId];
    this.lineButtons.clear();
    if (!transcript) {
      this.lyricsEl.replaceChildren();
      return;
    }

    const frag = document.createDocumentFragment();
    for (const stanza of transcript.stanzas) {
      const nonBlank = stanza.filter((l) => !l.isBlank && l.text.trim().length > 0);
      if (nonBlank.length === 0) continue;

      const stanzaEl = document.createElement('div');
      stanzaEl.className = 'fallback-stanza';
      if (nonBlank[0].marginStyle === 'reply') {
        stanzaEl.classList.add('fallback-stanza--reply');
      } else if (nonBlank[0].marginStyle === 'centered-whisper') {
        stanzaEl.classList.add('fallback-stanza--whisper');
      }

      for (const line of nonBlank) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fallback-line';
        btn.dataset.lineStart = String(line.start_s);
        btn.dataset.time = formatTime(line.start_s);
        writeLyric(btn, line);
        btn.setAttribute('aria-label', `${line.text}. Play from ${formatTime(line.start_s)}`);
        this.lineButtons.set(line.lineIndex, btn);
        stanzaEl.appendChild(btn);
      }
      frag.appendChild(stanzaEl);
    }

    this.lyricsEl.replaceChildren(frag);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rootEl.removeEventListener('click', this.handleClick);
    this.audioEl.removeEventListener('timeupdate', this.handleTimeUpdate);
    this.audioEl.removeEventListener('playing', this.clearStatus);
    this.audioEl.removeEventListener('error', this.showError);
    this.audioEl.pause();
    this.rootEl.remove();
  }
}
