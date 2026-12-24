import { MathUtils } from 'three';
import type { CueState } from '../types';

/** Physical lens moves, independent of the listener's subtle parallax.
 *  Timed from the recording, so replay, pause, and jumping to a line agree. */
export function cameraBeat(cue: CueState, heightScale: number, widthInPages: number) {
  const ease = (from: number, to: number) => MathUtils.smootherstep(cue.time, from, to);
  const hold = (a: number, b: number, c: number, d: number) => ease(a,b) * (1 - ease(c,d));
  // Use the space beyond the board for closer framings. Short landscape
  // pages still have to clear the transport even at the tightest point.
  const wide = MathUtils.smoothstep(widthInPages, 1.21, 1.73);
  const tall = MathUtils.smoothstep(heightScale, .74, 1.36);
  if (cue.trackId === 'track1') {
    const title = hold(.55, 4.35, 5.55, 15.65);
    const held = hold(52, 58.67, 59, 65);
    const fire = hold(151.8, 157.6, 162, 171);
    const question = ease(242.2, 251.8);
    const aftermath = ease(251.85, 259.55);
    return {
      approach: title * (.14 + .29 * wide) + held * .071 - .045 * fire +
        question * (.126 + wide * .281) + aftermath * (.086 + .176 * wide),
      rise: title * (.078 + .052 * tall) - .044 * fire - .017 * aftermath,
      east: title * -.024 + .026 * fire + .025 * aftermath,
      pitch: .113 * title - .03 * held + .055 * fire + .095 * question,
    };
  }

  const plea = hold(79.1, 90.8, 92.72, 99.3);
  const title = hold(129.4, 133.14, 134.21, 137.39);
  const glass = hold(152, 158.9, 161, 170);
  const voice = hold(240.2, 243.9, 244.8, 252.25);
  const answer = ease(269.2, 283.4);
  return {
    approach: .082 * plea + title * (.21 + .45 * wide) - .045 * glass +
      voice * .047 + answer * (.092 + wide * .135),
    rise: .032 * plea - .014 * title - .032 * glass + voice * .051 + answer * .023,
    east: -.014 * title + .026 * glass + (.021 + .111 * wide) * answer,
    pitch: -.026 * plea + .11 * title + .097 * glass - .031 * voice + .078 * answer,
  };
}
