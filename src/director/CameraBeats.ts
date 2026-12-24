import { MathUtils } from 'three';
import type { CueState, LyricPage } from '../types';

/** Cut with the new leaf, including when the previous stanza wraps on a
 * narrow page. The first word of the glass line starts at 174.996 s. */
export function isGlassDetail(page: LyricPage) {
  return page.trackId === 'track2' && Math.abs(page.start_s - 174.996) < .15;
}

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
    // Keep the last line in focus until the singer releases "instead".
    // The indentation just below it catches light in the following rest.
    const sorry = hold(135.2, 144.28, 144.81, 148.44) * (.72 + .28 * MathUtils.smoothstep(heightScale,.65,.91));
    const impression = hold(141.6, 144.45, 144.63, 147.23);
    const fire = hold(151.8, 157.6, 162, 171);
    const question = ease(242.2, 251.8);
    const aftermath = ease(251.85, 259.55);
    return {
      approach: sorry * (.081 + wide * .46) + impression * (.12 + wide * .31) +
        title * (.14 + .29 * wide) + held * .071 - .045 * fire +
        question * (.126 + wide * .281) + aftermath * (.086 + .176 * wide),
      angle: 0,
      focus: .22 * hold(140.1,143.85,144.92,147.05) + .78 * hold(143.73,144.72,144.92,147.05),
      rise: -.094 * sorry - .097 * impression + title * (.078 + .052 * tall) - .044 * fire - .017 * aftermath,
      east: .072 * impression + title * -.024 + .026 * fire + .025 * aftermath,
      pitch: .185 * sorry + .093 * impression + .113 * title - .03 * held + .055 * fire + .095 * question,
    };
  }

  const plea = hold(79.1, 90.8, 92.72, 99.3);
  const title = hold(129.4, 133.14, 134.21, 137.39);
  const glass = hold(152, 158.9, 161, 170);
  // Draw attention to the polished surface on "a little bit of glass".
  // Hold the sung lines in the frame throughout this move.
  const detail = cue.glassDetail ? (1 - ease(176.97, 179.95)) : 0;
  const voice = hold(240.2, 243.9, 244.8, 252.25);
  const answer = ease(269.2, 283.4);
  return {
    angle: -.178 * detail,
    focus: cue.glassDetail ? hold(175.23, 176.43, 177.12, 178.95) : 0,
    approach: (.35 + .13 * wide) * detail + .082 * plea + title * (.21 + .45 * wide) - .045 * glass +
      voice * .047 + answer * (.092 + wide * (.093 + tall * .042)),
    // Leave the head of the turtle clear of the transport in shallow
    // landscape frames, especially when playback stops on this composition.
    rise: (-.071 + .042 * tall) * detail + .032 * plea - .014 * title - .032 * glass + voice * .029 + answer * (-.053 + tall * .067),
    east: (-.015 + .031 * wide) * detail - .014 * title + .026 * glass + (.021 + .111 * wide) * answer,
    pitch: .524 * detail - .026 * plea + .11 * title + .097 * glass - .031 * voice + .078 * answer,
  };
}
