import { CanvasTexture, LinearMipmapLinearFilter, MathUtils, Vector4 } from 'three';
import type { CueState } from '../types';

/**
 * A single cutout in the window, projected onto the desk and both faces of
 * the paper. Mip levels model different distances from the glass. We only
 * draw the silhouette once. The penumbra moves in the receiving shaders.
 */
function branches() {
  const mask = document.createElement('canvas');
  mask.width = mask.height = 512;
  const c = mask.getContext('2d')!;
  let seed = 481;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  c.fillStyle = '#000';
  c.fillRect(0, 0, 512, 512);
  c.fillStyle = c.strokeStyle = '#fff';
  c.lineCap = 'round';

  function twig(x: number, y: number, angle: number, length: number, depth: number) {
    const dx = length * Math.cos(angle);
    const dy = length * Math.sin(angle);
    const bend = (rand() - .5) * .24;
    c.lineWidth = Math.max(1, length * (.028 + .013 * depth));
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + .52 * dx - bend * dy, y + .52 * dy + bend * dx, x + dx, y + dy);
    c.stroke();

    if (depth <= 1) {
      for (let i = 1; i <= 6; i++) {
        const a = i / 6;
        const size = 7 + rand() * 14;
        c.save();
        c.translate(x + dx * a, y + dy * a);
        c.rotate(angle + (i % 2 ? -1 : 1) * (.36 + rand() * 1.21));
        c.beginPath();
        c.moveTo(0, 0);
        c.bezierCurveTo(.36 * size, -.31 * size, size * .67, -.22 * size, size, 0);
        c.bezierCurveTo(.59 * size, .11 * size, .4 * size, .42 * size, 0, 0);
        c.fill();
        c.restore();
      }
    }
    if (depth === 0) return;
    const sign = rand() < .5 ? -1 : 1;
    twig(x + dx, y + dy, angle + sign * (.08 + rand() * .48), length * .77, depth - 1);
    const fork = .48 + rand() * .48;
    twig(x + dx * fork, y + dy * fork, angle - sign * (.46 + rand() * .61), length * .67, depth - 1);
  }

  twig(-8, 45, .47, 87, 5);
  twig(227, -4, 1.65, 69, 4);
  twig(539, 486, -2.45, 109, 5);
  twig(-38, 448, -.62, 74, 5);
  twig(515, 11, 2.32, 63, 4);

  const texture = new CanvasTexture(mask);
  texture.name = 'window-foliage';
  texture.minFilter = LinearMipmapLinearFilter;
  return texture;
}

export class WindowLight {
  private readonly shade = branches();
  private readonly light = new Vector4();
  readonly uniforms = { uBranches: { value: this.shade }, uWindow: { value: this.light } };

  update(cue: CueState, opened: number, reduced: boolean, time: number) {
    const t = cue.time;
    const glide = (a: number, b: number) => MathUtils.smootherstep(t, a, b);
    const first = cue.trackId === 'track1';
    // One opening in the curtains on the two single-line addresses. The
    // window is blue at her plea and amber when he answers with her name.
    // The outgoing words last until 90.578 and 242.693. Let the curl hide
    // the narrowing beam so the final syllable on each leaf stays lit.
    const hush = first || reduced ? 0 :
      glide(90.66,91.19) * (1 - glide(92.19,93.35)) + glide(243.04,243.98) * (1 - glide(245.43,246.67));
    const path = reduced ? 0 : first
      ? -.58 + 1.03 * glide(10,52) - .97 * glide(67,92) + .87 * glide(95,129)
      : .59 - 1.26 * glide(1,35) + 1.14 * glide(39,83) - 1.29 * glide(96,144) + .66 * glide(172,212);
    const sun = first
      ? .88 - .5 * glide(115,144) - .14 * glide(180,212)
      : .75 - .44 * glide(60,88) + .41 * glide(96,121) - .42 * glide(131,148);
    this.light.set(opened * sun, opened * hush, path, time);
    return hush;
  }

  dispose() {
    this.shade.dispose();
  }
}
