import { formatTime } from './Controls';
import type { TrackId, TrackMeta, TrackTranscript } from '../types.ts';

export interface TranscriptDrawerCallbacks {
  onSelectTrack: (trackId: TrackId) => void;
  onSeekLine: (trackId: TrackId, timeSec: number) => void;
  onClose: () => void;
}

export interface TranscriptDrawerOptions {
  tracks: TrackMeta[];
  transcripts: Record<TrackId, TrackTranscript>;
  callbacks: TranscriptDrawerCallbacks;
}

const USER_SCROLL_COOLDOWN_MS = 3000;

export class TranscriptDrawer {
  private readonly tracks: TrackMeta[];
  private transcripts: Record<TrackId, TrackTranscript>;
  private readonly callbacks: TranscriptDrawerCallbacks;

  private readonly dialogEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabButtons: Map<TrackId, HTMLButtonElement> = new Map();
  private readonly closeBtn: HTMLButtonElement;
  private readonly lineButtons: Map<number, HTMLButtonElement> = new Map();

  private open = false;
  private activeTrackId: TrackId = 'track1';
  private playingTrackId: TrackId = 'track1';
  private activeLineIndex: number | null = null;
  private lastUserScrollAt = 0;
  private reducedMotion = false;
  private disposed = false;
  private returnFocus: HTMLElement | null = null;

  constructor(container: HTMLElement, options: TranscriptDrawerOptions) {
    this.tracks = options.tracks;
    this.transcripts = options.transcripts;
    this.callbacks = options.callbacks;

    this.dialogEl = document.createElement('aside');
    this.dialogEl.className = 'transcript-drawer';
    this.dialogEl.id = 'journal-transcript';
    this.dialogEl.setAttribute('role', 'dialog');
    this.dialogEl.setAttribute('aria-modal', 'false');
    this.dialogEl.setAttribute('aria-label', 'Transcript');
    this.dialogEl.setAttribute('aria-hidden', 'true');
    if ('inert' in this.dialogEl) {
      (this.dialogEl as HTMLElement & { inert: boolean }).inert = true;
    }

    const tabsHtml = this.tracks
      .map(
        (t) => `
        <button
          type="button"
          class="transcript-tab"
          role="tab"
          id="lyrics-${t.id}"
          aria-controls="journal-lyrics"
          aria-selected="false"
          data-transcript-track="${t.id}"
        >
          <span class="transcript-tab-num">${t.romanNumeral}.</span>
          <span class="transcript-tab-title">${t.title}</span>
        </button>
      `
      )
      .join('');

    this.dialogEl.innerHTML = `
      <div class="transcript-sheet-edge" aria-hidden="true"></div>
      <header class="transcript-header">
        <div class="transcript-heading-block">
          <span class="transcript-eyebrow" aria-hidden="true">Lyrics · Select a line to seek</span>
          <div class="transcript-tabs" role="tablist" aria-label="Choose song transcript">
            ${tabsHtml}
          </div>
        </div>
        <button
          type="button"
          class="transcript-close-btn"
          data-action="close-transcript"
          aria-label="Close transcript"
          title="Close transcript (Esc)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          </svg>
        </button>
      </header>
      <div class="transcript-body" id="journal-lyrics" role="tabpanel" tabindex="0"></div>
    `;

    this.bodyEl = this.dialogEl.querySelector('.transcript-body') as HTMLElement;
    this.closeBtn = this.dialogEl.querySelector('[data-action="close-transcript"]') as HTMLButtonElement;
    this.dialogEl.querySelectorAll<HTMLButtonElement>('[data-transcript-track]').forEach((btn) => {
      this.tabButtons.set(btn.dataset.transcriptTrack as TrackId, btn);
    });

    container.appendChild(this.dialogEl);
    this.renderTrack(this.activeTrackId);
    this.bindEvents();
  }

  private bindEvents(): void {
    this.dialogEl.addEventListener('click', this.handleClick);
    this.dialogEl.addEventListener('keydown', this.handleKeyDown);
    this.bodyEl.addEventListener('pointerdown', this.handleUserScroll, { passive: true });
    this.bodyEl.addEventListener('wheel', this.handleUserScroll, { passive: true });
    this.bodyEl.addEventListener('touchmove', this.handleUserScroll, { passive: true });
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = (event.target as HTMLElement | null)?.closest('button');
    if (!target) return;

    if (target.dataset.action === 'close-transcript') {
      this.callbacks.onClose();
      return;
    }

    const tabTrack = target.dataset.transcriptTrack as TrackId | undefined;
    if (tabTrack) {
      this.setDisplayedTrack(tabTrack);
      this.callbacks.onSelectTrack(tabTrack);
      return;
    }

    const lineStartStr = target.dataset.lineStart;
    if (lineStartStr !== undefined) {
      const startSec = Number(lineStartStr);
      if (Number.isFinite(startSec)) {
        this.callbacks.onSeekLine(this.activeTrackId, startSec);
      }
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement;
    if (target.closest('.transcript-body')) this.handleUserScroll();
    if (!target.closest('[role="tab"]')) return;
    const ids = [...this.tabButtons.keys()];
    let index = ids.indexOf(this.activeTrackId);
    if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = ids.length - 1;
    else if (event.key === 'ArrowLeft') index = (index - 1 + ids.length) % ids.length;
    else if (event.key === 'ArrowRight') index = (index + 1) % ids.length;
    else return;
    event.preventDefault();
    this.tabButtons.get(ids[index])?.focus();
    this.setDisplayedTrack(ids[index]);
    this.callbacks.onSelectTrack(ids[index]);
  };

  private readonly handleUserScroll = (): void => {
    this.lastUserScrollAt = Date.now();
  };

  private renderTrack(trackId: TrackId): void {
    this.activeTrackId = trackId;
    this.activeLineIndex = null;
    this.lineButtons.clear();

    this.tabButtons.forEach((btn, id) => {
      const active = id === trackId;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    });

    this.bodyEl.setAttribute('aria-labelledby', 'lyrics-' + trackId);
    const transcript = this.transcripts[trackId];
    const frag = document.createDocumentFragment();

    if (!transcript) {
      this.bodyEl.replaceChildren();
      return;
    }

    for (const stanza of transcript.stanzas) {
      const nonBlank = stanza.filter((l) => !l.isBlank && l.text.trim().length > 0);
      if (nonBlank.length === 0) continue;

      const stanzaEl = document.createElement('div');
      stanzaEl.className = 'transcript-stanza';

      const firstMargin = nonBlank[0].marginStyle;
      if (firstMargin === 'reply') {
        stanzaEl.classList.add('transcript-stanza--reply');
      } else if (firstMargin === 'centered-whisper') {
        stanzaEl.classList.add('transcript-stanza--whisper');
      }

      for (const line of nonBlank) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'transcript-line';
        if (line.marginStyle === 'reply') {
          btn.classList.add('transcript-line--reply');
        } else if (line.marginStyle === 'centered-whisper') {
          btn.classList.add('transcript-line--whisper');
        }
        btn.dataset.lineIndex = String(line.lineIndex);
        btn.dataset.lineStart = String(line.start_s);
        btn.dataset.time = formatTime(line.start_s);
        btn.textContent = line.text;

        this.lineButtons.set(line.lineIndex, btn);
        stanzaEl.appendChild(btn);
      }

      frag.appendChild(stanzaEl);
    }

    this.bodyEl.replaceChildren(frag);
    this.bodyEl.scrollTop = 0;
  }

  public setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    if (open) this.returnFocus = document.activeElement as HTMLElement | null;
    else if (this.dialogEl.contains(document.activeElement)) {
      const trigger = this.returnFocus?.closest('button:not([inert] *)') as HTMLElement | null;
      (trigger || document.querySelector<HTMLElement>('[aria-controls="journal-transcript"]:not([inert] *)'))?.focus({ preventScroll: true });
    }

    this.dialogEl.classList.toggle('is-open', open);
    this.dialogEl.setAttribute('aria-hidden', String(!open));
    if ('inert' in this.dialogEl) {
      (this.dialogEl as HTMLElement & { inert: boolean }).inert = !open;
    }

    if (open) {
      if (this.activeTrackId !== this.playingTrackId) {
        this.renderTrack(this.playingTrackId);
      }
      this.closeBtn.focus({ preventScroll: true });
      this.scrollToActiveLine(true);
    }
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setDisplayedTrack(trackId: TrackId): void {
    if (this.activeTrackId === trackId) return;
    this.renderTrack(trackId);
  }

  public setTranscripts(transcripts: Record<TrackId, TrackTranscript>): void {
    this.transcripts = transcripts;
    const scroll = this.bodyEl.scrollTop;
    this.renderTrack(this.activeTrackId);
    this.bodyEl.scrollTop = scroll;
  }

  public setPlayingTrack(trackId: TrackId): void {
    this.playingTrackId = trackId;
    if (this.activeTrackId !== trackId) {
      this.renderTrack(trackId);
    }
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public updateTime(timeSec: number): void {
    if (this.disposed) return;
    const transcript = this.transcripts[this.playingTrackId];
    if (!transcript || this.activeTrackId !== this.playingTrackId) return;

    let matchedLine: number | null = null;
    for (const line of transcript.lines) {
      if (line.isBlank || line.text.trim().length === 0) continue;
      if (timeSec >= line.start_s && timeSec <= line.end_s + 0.18) {
        matchedLine = line.lineIndex;
        break;
      }
    }

    // If between lines, hold the most recently sung line lightly until the next starts
    if (matchedLine === null) {
      let lastStarted: number | null = null;
      for (const line of transcript.lines) {
        if (line.isBlank || line.text.trim().length === 0) continue;
        if (line.start_s <= timeSec) {
          lastStarted = line.lineIndex;
        } else {
          break;
        }
      }
      if (lastStarted !== null) {
        const lastLine = transcript.lines[lastStarted];
        if (lastLine && timeSec - lastLine.end_s < 4.5) {
          matchedLine = lastStarted;
        }
      }
    }

    if (matchedLine === this.activeLineIndex) return;

    if (this.activeLineIndex !== null) {
      const prevBtn = this.lineButtons.get(this.activeLineIndex);
      if (prevBtn) {
        prevBtn.classList.remove('is-active');
        prevBtn.removeAttribute('aria-current');
      }
    }

    this.activeLineIndex = matchedLine;

    if (matchedLine !== null) {
      const nextBtn = this.lineButtons.get(matchedLine);
      if (nextBtn) {
        nextBtn.classList.add('is-active');
        nextBtn.setAttribute('aria-current', 'true');
        this.scrollToActiveLine(false);
      }
    }
  }

  private scrollToActiveLine(force: boolean): void {
    if (!this.open || this.activeLineIndex === null) return;
    if (!force && Date.now() - this.lastUserScrollAt < USER_SCROLL_COOLDOWN_MS) return;
    const btn = this.lineButtons.get(this.activeLineIndex);
    if (!btn) return;
    btn.scrollIntoView({
      block: 'center',
      behavior: force || this.reducedMotion ? 'auto' : 'smooth',
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.dialogEl.removeEventListener('click', this.handleClick);
    this.dialogEl.removeEventListener('keydown', this.handleKeyDown);
    this.bodyEl.removeEventListener('pointerdown', this.handleUserScroll);
    this.bodyEl.removeEventListener('wheel', this.handleUserScroll);
    this.bodyEl.removeEventListener('touchmove', this.handleUserScroll);
    this.dialogEl.remove();
  }
}
