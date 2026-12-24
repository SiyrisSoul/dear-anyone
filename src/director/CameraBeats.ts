import { MathUtils } from 'three';
import type { CueState, LyricPage } from '../types';

/** Cut with the new leaf, including when the previous stanza wraps on a
 * narrow page or the listener has adjusted the lyric timing. */
export function isGlassDetail(page: LyricPage) {
  return page.trackId === 'track2' && page.lines[0]?.glassCloseUp === true;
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
    // Slide along the list of things she's giving back. Settle down by
    // the phone-call hesitation, then rise for the remembered conversation.
    const things = hold(27.8, 41.1, 43, 54.7);
    const held = hold(48.9, 58.67, 60.3, 67.9);
    const couch = hold(67, 78.1, 80.8, 94.4);
    const aside = hold(94.5, 102.2, 103.2, 110.6);
    const height = MathUtils.smoothstep(heightScale, .66, .95);
    // Keep the last line in focus until the singer releases "instead".
    // The indentation just below it catches light in the following rest.
    const sorry = hold(135.2, 144.28, 144.81, 148.44) * (.72 + .28 * MathUtils.smoothstep(heightScale,.65,.91));
    const impression = hold(141.6, 144.45, 144.63, 147.23);
    const fire = hold(151.8, 157.6, 162, 171);
    const question = ease(242.2, 251.8);
    const aftermath = ease(251.85, 259.55);
    return {
      approach: sorry * (.081 + wide * .46) + impression * (.12 + wide * .31) +
        title * (.14 + .29 * wide) + things * (.046 + .076 * wide)
        + held * (.083 + .168 * wide) + couch * (.047 + .122 * wide * height)
        + aside * (.095 + .073 * wide) - .045 * fire +
        question * (.126 + wide * .281) + aftermath * (.086 + .176 * wide),
      angle: -.19 * things + .131 * held + .078 * couch - .154 * aside,
      focus: .22 * hold(140.1,143.85,144.92,147.05) + .78 * hold(143.73,144.72,144.92,147.05),
      rise: .058 * things - (.06 + .047 * wide) * held + .032 * aside
        - .094 * sorry - .097 * impression + title * (.078 + .052 * tall) - .044 * fire - .017 * aftermath,
      east: -.023 * things - .029 * held + .043 * couch - .025 * aside
        + .072 * impression + title * -.024 + .026 * fire + .025 * aftermath,
      pitch: .163 * things + .082 * held + .258 * couch + .095 * aside
        + .185 * sorry + .093 * impression + .113 * title + .055 * fire + .095 * question,
    };
  }

  // Look across the paper during the stuck spacebar. Then, just once in
  // the first chorus, get nearly level with the ink for "Where do I fit in?"
  const message = hold(10.4, 22.73, 25.2, 33.8);
  const chorus = hold(32.3, 39.6, 42.55, 52.9);
  const place = hold(48.2, 55.64, 57.06, 65.35);
  const plea = hold(79.1, 90.8, 92.52, 99.3);
  const vow = hold(100.2, 109.1, 111.4, 123.45);
  const title = hold(129.4, 133.14, 134.21, 137.39);
  const glass = hold(152, 158.9, 161, 170);
  // Draw attention to the polished surface on "a little bit of glass".
  // Hold the sung lines in the frame throughout this move.
  const glassEase = (from: number, to: number) => MathUtils.smootherstep(cue.pageTime, from, to);
  const detail = cue.glassDetail ? 1 - glassEase(1.974, 4.954) : 0;
  const voice = hold(239.1, 243.9, 245.59, 252.25);
  const echo = plea + voice;
  const answer = ease(269.2, 283.4);
  return {
    angle: .116 * message - .172 * chorus + .096 * place - .094 * echo + .124 * vow - .178 * detail,
    focus: cue.glassDetail ? glassEase(.234, 1.434) * (1 - glassEase(2.124, 3.954)) : 0,
    approach: message * (.072 + .169 * wide) + chorus * .036 + place * (.071 + .145 * wide) +
      vow * (.065 + wide * .086) + (.35 + .13 * wide) * detail + (.087 + wide * .147) * plea
      + title * (.21 + .45 * wide) - .045 * glass + voice * .048 + answer * (.092 + wide * (.093 + tall * .042)),
    // Leave the head of the turtle clear of the transport in shallow
    // landscape frames, especially when playback stops on this composition.
    rise: -.037 * message + .036 * place - .024 * vow + (-.071 + .042 * tall) * detail
      + (.058 - .043 * tall) * plea - .014 * title - .032 * glass + voice * (.014 + tall * .029)
      + answer * (-.053 + tall * .067),
    east: -.032 * message + .011 * chorus - .035 * place + .023 * vow - .028 * echo
      + (-.015 + .031 * wide) * detail - .014 * title + .026 * glass + (.021 + .111 * wide) * answer,
    pitch: .151 * message + .124 * chorus + .306 * place + .108 * echo + .183 * vow
      + .524 * detail + .11 * title + .097 * glass + .078 * answer,
  };
}
