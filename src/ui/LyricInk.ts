import { computeWordSweepProgress } from '../canvas/Highlighter.ts';
import { handwriting } from '../canvas/handwriting.ts';
import type { LyricLine } from '../types.ts';

const n = (value: number) => value.toFixed(3);

// Use real text so the lines stay searchable, zoomable, and accessible. Each
// word reserves its own horizontal stretch before it wraps. The remaining
// movements of the hand happen around the pen's baseline, after typesetting.
export function writeLyric(button: HTMLButtonElement, line: LyricLine): void {
  const plan = handwriting(line);
  button.dataset.voice = line.voice;
  button.classList.add('ink-line');
  button.style.setProperty('--pen-family', plan.family);
  button.style.setProperty('--pen-weight', String(plan.weight));
  button.style.setProperty('--pen-ink', plan.color);
  button.style.setProperty('--indent', (plan.indent * plan.size).toFixed(3));
  if (!plan.words.length) {
    button.textContent = line.text;
    button.style.fontSize = 'var(--em)';
    return;
  }

  for (const [i, word] of plan.words.entries()) {
    const el = document.createElement('span');
    el.className = 'ink-word';
    el.textContent = word.text;
    if (line.words[i].cueTag === 'spacebar-gap') el.classList.add('dry-skip');
    const { stretch, scaleY, tilt, skew, gap, offset, pressure } = word;
    el.style.setProperty('--width', n(plan.size * stretch));
    el.style.setProperty('--pen-gap', n(gap / stretch) + 'em');
    el.style.setProperty('--nib', n(.003 + pressure * .017) + 'em');
    el.style.setProperty('--wrist',
      `translateY(${n(offset / stretch)}em) rotate(${n(tilt)}rad) skewX(${n(skew)}rad) scaleY(${n(scaleY / stretch)})`);
    if (i) button.append(' ');
    button.append(el);
  }
}

// The same timed words still line up when one long lyric wraps to two lines.
// In reduced motion the active line is marked once, without a moving stroke.
export function markLyric(button: HTMLButtonElement, line: LyricLine, time: number, reduced: boolean): void {
  for (const [i, word] of line.words.entries()) {
    const el = button.children[i] as HTMLElement | undefined;
    if (!el) continue;
    const value = reduced ? '1' : computeWordSweepProgress(word, time, true).progress.toFixed(2);
    if (el.style.getPropertyValue('--marked') !== value) el.style.setProperty('--marked', value);
  }
}
