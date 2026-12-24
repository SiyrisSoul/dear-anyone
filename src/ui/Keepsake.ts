import '../styles/keepsake.css';
import type { JournalScene } from '../scene/JournalScene';
import type { StudyView } from '../scene/KeepsakeStudy';

const lens = (plus: boolean) => `<svg viewBox="0 0 24 24" aria-hidden="true">
  <circle cx="10" cy="10" r="6.75"/><path d="m15 15 6 6M7 10h6${plus ? 'M10 7v6' : ''}"/></svg>`;

export class Keepsake {
  private readonly card = document.createElement('button');
  private readonly turtle = document.createElement('button');
  private readonly dialog = document.createElement('dialog');
  private readonly viewport: HTMLElement;
  private readonly zoom: HTMLButtonElement;
  private readonly play: HTMLButtonElement;
  private readonly close: HTMLButtonElement;
  private view?: StudyView;
  private paused?: boolean;
  private available = false;
  private opener?: HTMLButtonElement;

  constructor(
    root: HTMLElement,
    private readonly redraw: () => void,
    togglePlaying: () => void,
  ) {
    this.card.className = 'keepsake-target keepsake-card';
    this.card.innerHTML = lens(true);
    this.turtle.className = 'keepsake-target keepsake-turtle';
    this.turtle.tabIndex = -1;
    for (const button of [this.card, this.turtle]) {
      button.hidden = true;
      button.type = 'button';
      button.title = button === this.card ? 'Read the keepsake card' : 'Look closer at Teeny Turtle';
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-haspopup', 'dialog');
      button.addEventListener('click', () => this.open(button === this.turtle));
    }
    this.dialog.className = 'keepsake-inspection';
    this.dialog.setAttribute('aria-label', 'Teeny Turtle');
    this.dialog.setAttribute('aria-describedby', 'card-message');
    this.dialog.innerHTML = `
      <div class="keepsake-viewport"></div>
      <div class="keepsake-note" id="card-message">
        <em>You’re turtley awesome</em>
        All day, every day<br>Teeny Turtle is always here,<br>whenever you need a little cheer.
      </div>
      <div class="keepsake-actions">
        <button class="keepsake-play" type="button"></button>
        <button class="keepsake-zoom" type="button"></button>
        <button class="keepsake-close" type="button" aria-label="Back to the journal" title="Back to the journal" autofocus>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 5 14 14M5 19 19 5"/></svg>
        </button>
      </div>`;
    this.viewport = this.dialog.querySelector('.keepsake-viewport')!;
    this.play = this.dialog.querySelector('.keepsake-play')!;
    this.zoom = this.dialog.querySelector('.keepsake-zoom')!;
    this.close = this.dialog.querySelector('.keepsake-close')!;
    this.close.addEventListener('click', () => this.dismiss());
    this.play.addEventListener('click', togglePlaying);
    this.zoom.addEventListener('click', () => this.setLens(!this.view?.macro));
    this.dialog.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key.toLowerCase() === 'k' || (e.code === 'Space' && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        if (!e.repeat) togglePlaying();
      }
    });
    this.dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.dismiss();
    });
    this.dialog.addEventListener('click', e => {
      if (e.target === this.dialog) this.dismiss();
    });
    this.viewport.addEventListener('pointermove', (e) => {
      if (!this.view) return;
      const { rect } = this.view;
      this.view.x = Math.min(1, Math.max(-1, (e.clientX - rect.x) / rect.width * 2 - 1));
      this.view.y = Math.min(1, Math.max(-1, (e.clientY - rect.y) / rect.height * 2 - 1));
    });
    this.viewport.addEventListener('pointerleave', () => {
      if (this.view) this.view.x = this.view.y = 0;
    });
    root.append(this.card, this.turtle, this.dialog);
  }

  private open(macro: boolean) {
    if (!this.available || this.view) return;
    this.opener = macro ? this.turtle : this.card;
    this.opener.focus({ preventScroll: true });
    this.dialog.showModal();
    this.view = { x: 0, y: 0, macro, rect: this.viewport.getBoundingClientRect() };
    this.setLens(macro);
  }

  private setLens(macro: boolean) {
    if (!this.view) return;
    this.view.macro = macro;
    this.zoom.title = macro ? 'See the entire card' : 'Look closer at Teeny Turtle';
    this.zoom.setAttribute('aria-label', this.zoom.title);
    this.zoom.innerHTML = lens(!macro);
    this.redraw();
  }

  private dismiss() {
    this.view = undefined;
    this.dialog.close();
    this.opener?.focus({ preventScroll: true });
    this.redraw();
  }

  dismissIfOpen() {
    if (this.view) {
      this.view = undefined;
      this.dialog.close();
    }
  }

  resize() {
    if (this.view) this.view.rect = this.viewport.getBoundingClientRect();
  }

  update(available: boolean, paused: boolean) {
    if (this.available !== available) {
      this.available = available;
      this.card.hidden = this.turtle.hidden = !available;
      if (!available) this.dismissIfOpen();
    }
    if (this.view && paused !== this.paused) {
      this.paused = paused;
      this.play.title = paused ? 'Play' : 'Pause';
      this.play.setAttribute('aria-label', this.play.title);
      this.play.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none">
        <path d="${paused ? 'M6 3v18l14-9Z' : 'M5 4h5v16H5zM14 4h5v16h-5z'}"/></svg>`;
    }
    return this.view;
  }

  position(scene: JournalScene) {
    if (!this.available || this.view) return;
    for (const button of [this.card, this.turtle]) {
      const { x, y, width, height } = scene.projectKeepsake(button === this.card);
      button.style.width = Math.round(width) + 'px';
      button.style.height = Math.round(height) + 'px';
      button.style.transform = `translate(${Math.round(x - width / 2)}px,${Math.round(y - height / 2)}px)`;
    }
  }
}
