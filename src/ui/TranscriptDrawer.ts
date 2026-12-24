import { formatTime } from './Controls';
import { markLyric, writeLyric } from './LyricInk.ts';
import type { TrackId, TrackMeta, TrackTranscript } from '../types.ts';

function seekLabel(text: string, time: string) {
  return text + (/[.?!…”]$/.test(text) ? ' ' : '. ') + 'Seek to ' + time;
}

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

export class TranscriptDrawer {
  private readonly tracks: TrackMeta[];
  private transcripts: Record<TrackId, TrackTranscript>;
  private readonly callbacks: TranscriptDrawerCallbacks;

  private readonly dialogEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabButtons: Map<TrackId, HTMLButtonElement> = new Map();
  private readonly closeBtn: HTMLButtonElement;
  private readonly followBtn: HTMLButtonElement;
  private readonly printBtn: HTMLButtonElement;
  private readonly lineButtons: Map<number, HTMLButtonElement> = new Map();

  private open = false;
  private activeTrackId: TrackId = 'track1';
  private playingTrackId: TrackId = 'track1';
  private activeLineIndex: number | null = null;
  private following = true;
  private lastTime = 0;
  private tabStop: HTMLButtonElement | null = null;
  private reducedMotion = false;
  private disposed = false;
  private returnFocus: HTMLElement | null = null;
  private deskInset = 0;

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
          aria-label="Track ${t.romanNumeral}, ${t.title}" data-short="Track ${t.romanNumeral}"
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
          <span class="transcript-eyebrow">Lyrics</span>
          <button type="button" class="transcript-follow" data-action="follow-lyrics" hidden
            title="Return to the current line" aria-label="Follow the current lyric">Follow</button>
          <div class="transcript-tabs" role="tablist" aria-label="Choose song transcript">
            ${tabsHtml}
          </div>
        </div>
        <button type="button" class="transcript-print" data-action="toggle-print"
          aria-label="Print lettering" aria-pressed="false" title="Switch to print lettering">Aa</button>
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
      <span class="sr-only" id="lyric-keys">Use the up and down arrows to move between lines. Select a line to seek.</span>
      <div class="transcript-body" id="journal-lyrics" role="tabpanel" aria-describedby="lyric-keys"></div>
    `;

    this.bodyEl = this.dialogEl.querySelector('.transcript-body') as HTMLElement;
    this.followBtn = this.dialogEl.querySelector('.transcript-follow') as HTMLButtonElement;
    this.closeBtn = this.dialogEl.querySelector('[data-action="close-transcript"]') as HTMLButtonElement;
    this.printBtn = this.dialogEl.querySelector('.transcript-print') as HTMLButtonElement;
    this.dialogEl.querySelectorAll<HTMLButtonElement>('[data-transcript-track]').forEach((btn) => {
      this.tabButtons.set(btn.dataset.transcriptTrack as TrackId, btn);
    });

    container.appendChild(this.dialogEl);
    // Defer layout of hundreds of handwritten words until the reader needs it.
    this.bindEvents();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.measureSheet);
    this.dialogEl.addEventListener('click', this.handleClick);
    this.dialogEl.addEventListener('keydown', this.handleKeyDown);
    this.bodyEl.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    this.bodyEl.addEventListener('wheel', this.handleUserScroll, { passive: true });
    this.bodyEl.addEventListener('touchmove', this.handleUserScroll, { passive: true });
  }

  private readonly handleClick = (event: MouseEvent): void => {
    const target = (event.target as HTMLElement | null)?.closest('button');
    if (!target) return;

    if (target === this.printBtn) {
      // Keep the reader's place across the two very different line heights.
      const rect = this.bodyEl.getBoundingClientRect();
      const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const current = this.following ? this.getCurrentButton() : undefined;
      const anchor = current ?? center?.closest('.transcript-line');
      const print = this.dialogEl.classList.toggle('is-typeset');
      this.printBtn.setAttribute('aria-pressed', String(print));
      this.printBtn.title = print ? 'Switch to handwriting' : 'Switch to print lettering';
      anchor?.scrollIntoView({ block: 'center' });
      return;
    }

    if (target.dataset.action === 'follow-lyrics') {
      this.setFollowing(true);
      const current = this.getCurrentButton() ?? this.nearestLine();
      if (current) this.setTabStop(current);
      current?.scrollIntoView({ block: 'center' });
      (current ?? this.closeBtn).focus({ preventScroll: true });
      return;
    }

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
        this.setFollowing(true);
        this.setTabStop(target);
        this.callbacks.onSeekLine(this.activeTrackId, startSec);
      }
    }
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement;
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
    if (target.classList.contains('transcript-line')) {
      const lines = [...this.lineButtons.values()];
      const current = lines.findIndex(btn => btn === target);
      let next: number;
      if (event.key === 'ArrowDown') next = current + 1;
      else if (event.key === 'ArrowUp') next = current - 1;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = lines.length - 1;
      else return;
      event.preventDefault();
      const btn = lines[next];
      if (btn) {
        this.setFollowing(false);
        this.setTabStop(btn);
        btn.focus();
      }
      return;
    }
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

  private readonly handlePointerDown = (event: PointerEvent): void => {
    // Scrollbar drag. A plain click on a lyric should keep following.
    if (event.target === this.bodyEl) this.handleUserScroll();
  };

  private readonly handleUserScroll = (): void => {
    if (this.activeTrackId === this.playingTrackId) this.setFollowing(false);
  };

  private setFollowing(enabled: boolean): void {
    this.following = enabled;
    this.followBtn.hidden = enabled || this.activeTrackId !== this.playingTrackId;
  }

  private getCurrentButton(): HTMLButtonElement | undefined {
    return this.activeLineIndex === null ? undefined : this.lineButtons.get(this.activeLineIndex);
  }

  private nearestLine(): HTMLButtonElement | undefined {
    // During a musical rest keep the preceding line in view. The lack of
    // an active highlight is intentional, especially after the final word.
    let last: HTMLButtonElement | undefined;
    for (const btn of this.lineButtons.values()) {
      if (Number(btn.dataset.lineStart) > this.lastTime) return last ?? btn;
      last = btn;
    }
    return last;
  }

  // One tab stop per song keeps playback controls reachable from a long transcript.
  private setTabStop(button: HTMLButtonElement): void {
    if (this.tabStop === button) return;
    if (this.tabStop) this.tabStop.tabIndex = -1;
    button.tabIndex = 0;
    this.tabStop = button;
  }

  private renderTrack(trackId: TrackId): void {
    this.activeTrackId = trackId;
    this.activeLineIndex = null;
    this.lineButtons.clear();
    this.tabStop = null;
    this.setFollowing(true);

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
        writeLyric(btn, line);
        btn.tabIndex = -1;
        btn.setAttribute('aria-label', seekLabel(line.text, btn.dataset.time));
        if (!this.tabStop) this.setTabStop(btn);

        this.lineButtons.set(line.lineIndex, btn);
        stanzaEl.appendChild(btn);
      }

      frag.appendChild(stanzaEl);
    }

    this.bodyEl.replaceChildren(frag);
    this.bodyEl.scrollTop = 0;
    this.updateTime(this.lastTime);
  }

  public setOpen(open: boolean): void {
    if (this.open === open) return;
    this.open = open;
    if (open) {
      this.returnFocus = document.activeElement as HTMLElement | null;
    } else if (this.dialogEl.contains(document.activeElement) || document.activeElement === document.body) {
      const trigger = this.returnFocus;
      const fallback = document.querySelector<HTMLElement>('[aria-controls="journal-transcript"]:not([inert] *)');
      if (trigger?.isConnected && !trigger.closest('[inert], [hidden]') && trigger.tabIndex >= 0) {
        trigger.focus({ preventScroll: true });
      } else {
        fallback?.focus({ preventScroll: true });
      }
      this.returnFocus = null;
    }

    this.dialogEl.classList.toggle('is-open', open);
    this.dialogEl.setAttribute('aria-hidden', String(!open));
    if ('inert' in this.dialogEl) {
      (this.dialogEl as HTMLElement & { inert: boolean }).inert = !open;
    }

    if (open) {
      if (this.activeTrackId !== this.playingTrackId || !this.lineButtons.size) {
        this.renderTrack(this.playingTrackId);
      } else {
        this.updateTime(this.lastTime);
      }
      this.setFollowing(true);
      const active = this.getCurrentButton() ?? this.nearestLine();
      if (active) this.setTabStop(active);
      this.closeBtn.focus({ preventScroll: true });
      this.measureSheet();
    }
  }

  private readonly measureSheet = (): void => {
    if (!this.open) return;
    const width = this.dialogEl.parentElement?.clientWidth ?? window.innerWidth;
    this.deskInset = width >= 1150 ? width - this.dialogEl.offsetLeft : 0;
    this.scrollToActiveLine(true);
  };

  /** Includes the safe margin on the right, measured before any slide animation. */
  public getDeskInset(): number {
    return this.open ? this.deskInset : 0;
  }

  public isOpen(): boolean {
    return this.open;
  }

  public setDisplayedTrack(trackId: TrackId): void {
    if (this.open && this.activeTrackId !== trackId) this.renderTrack(trackId);
  }

  public setTranscripts(transcripts: Record<TrackId, TrackTranscript>): void {
    this.transcripts = transcripts;
    // Timing calibration never changes the words. Preserve focus and the user's scroll.
    for (const line of transcripts[this.activeTrackId].lines) {
      const btn = this.lineButtons.get(line.lineIndex);
      if (!btn || Number(btn.dataset.lineStart) === line.start_s) continue;
      btn.dataset.lineStart = String(line.start_s);
      btn.dataset.time = formatTime(line.start_s);
      btn.setAttribute('aria-label', seekLabel(line.text, btn.dataset.time));
    }
    this.updateTime(this.lastTime);
  }

  public setPlayingTrack(trackId: TrackId): void {
    if (trackId !== this.playingTrackId) {
      this.lastTime = 0;
      this.setFollowing(true);
    }
    this.playingTrackId = trackId;
    this.setDisplayedTrack(trackId);
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public updateTime(timeSec: number): void {
    if (this.disposed) return;
    const jumped = Math.abs(timeSec - this.lastTime) > 1;
    this.lastTime = timeSec;
    if (!this.open) return;
    const transcript = this.transcripts[this.playingTrackId];
    if (!transcript || this.activeTrackId !== this.playingTrackId) return;

    // Select the newest line even where the previous syllable overlaps its entrance.
    let match;
    for (const line of transcript.lines) {
      if (line.isBlank || !line.text.trim()) continue;
      if (line.start_s > timeSec) break;
      match = timeSec - line.end_s < 4.5 ? line : undefined;
    }

    const matchedLine = match?.lineIndex ?? null;
    if (match) {
      const btn = this.lineButtons.get(match.lineIndex);
      if (btn) markLyric(btn, match, timeSec, this.reducedMotion);
    }
    if (matchedLine === this.activeLineIndex) {
      if (jumped && !match) this.scrollToActiveLine(true);
      return;
    }

    if (this.activeLineIndex !== null) {
      const prevBtn = this.lineButtons.get(this.activeLineIndex);
      if (prevBtn) {
        prevBtn.classList.remove('is-active');
        prevBtn.removeAttribute('aria-current');
      }
    }

    this.activeLineIndex = matchedLine;
    if (!match && jumped) this.scrollToActiveLine(true);

    if (matchedLine !== null) {
      const nextBtn = this.lineButtons.get(matchedLine);
      if (nextBtn) {
        nextBtn.classList.add('is-active');
        nextBtn.setAttribute('aria-current', 'true');
        if (this.following) {
          this.setTabStop(nextBtn);
          this.scrollToActiveLine(false);
        }
      }
    }
  }

  private scrollToActiveLine(force: boolean): void {
    if (!this.open || !this.following || this.activeTrackId !== this.playingTrackId) return;
    const btn = this.getCurrentButton() ?? this.nearestLine();
    if (!btn) return;
    this.setTabStop(btn);
    btn.scrollIntoView({
      block: 'center',
      behavior: force || this.reducedMotion ? 'auto' : 'smooth',
    });
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('resize', this.measureSheet);
    this.dialogEl.removeEventListener('click', this.handleClick);
    this.dialogEl.removeEventListener('keydown', this.handleKeyDown);
    this.bodyEl.removeEventListener('pointerdown', this.handlePointerDown);
    this.bodyEl.removeEventListener('wheel', this.handleUserScroll);
    this.bodyEl.removeEventListener('touchmove', this.handleUserScroll);
    this.dialogEl.remove();
  }
}
