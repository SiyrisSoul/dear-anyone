import '@fontsource/la-belle-aurore/latin-400.css';
import '@fontsource/reenie-beanie/latin-400.css';
import '../styles/initial.css';
import type { LyricLine, TrackId, VoiceKind } from '../types';
import { hash2D } from './PaperGrain';

export const FALLBACK_HAND = "'Segoe Print', 'Bradley Hand', Georgia, serif";

// Canvas needs the Unicode-specific face before the first sheet is cached.
// The ordinary script remains available if embedded fonts are disabled.
if (typeof document !== 'undefined' && document.fonts) {
  void document.fonts.load("400 48px 'Journal Initial'", 'I').catch(() => {});
}

export const hands = {
  female: { font: 'La Belle Aurore', backup: 'Caveat', size: 1.015, color: '#17202a' },
  male: { font: 'Reenie Beanie', backup: 'Kalam', size: 1.15, color: '#0d2844' },
  'whisper-cover': { font: 'Marck Script', backup: 'Caveat', size: 1, color: '#22202c' },
};

export function penFamily(voice: VoiceKind, useInitial = voice === 'female'): string {
  const {font, backup} = hands[voice];
  const initial = useInitial ? "'Journal Initial', " : '';
  return initial + "'" + font + "', '" + backup + "', " + FALLBACK_HAND;
}

// The pen follows the dramatic beats in each stanza. Values are pressure,
// unsteadiness, and how much breathing room the hand gives the next word.
type Gesture = readonly [pressure: number, unsteady: number, space: number];
const gestures: Record<string, Gesture> = {
  fond:       [.48, .24, .51],
  withdrawn:  [.27, .41, .61],
  uncertain:  [.40, .86, .70],
  reaching:   [.61, .58, .37],
  accusing:   [.74, .53, .29],
  furious:    [.91, .93, .14],
  exhausted:  [.24, .69, .62],
  still:      [.32, .19, .84],
  answering:  [.63, .42, .41],
  tender:     [.49, .31, .72],
};
const arc: Record<TrackId, Gesture[]> = {
  track1: [
    gestures.fond, gestures.withdrawn, gestures.uncertain, gestures.reaching,
    gestures.accusing, gestures.withdrawn, gestures.accusing, gestures.furious,
    gestures.exhausted, gestures.fond, gestures.still, gestures.uncertain,
  ],
  track2: [
    gestures.withdrawn, gestures.exhausted, gestures.reaching, gestures.uncertain,
    gestures.exhausted, gestures.reaching, gestures.still, gestures.answering,
    gestures.fond, gestures.answering, gestures.uncertain, gestures.fond,
    gestures.tender, gestures.still,
  ],
};

/** All distances in em, angles in radians. One plan for the paper and the transcript. */
export interface PenWord {
  text: string;
  seed: number;
  offset: number;
  tilt: number;
  skew: number;
  stretch: number;
  scaleY: number;
  pressure: number;
  gap: number;
  unsteady: number;
}

const unit = (n: number) => Math.min(1, Math.max(0, n));

export function handwriting(line: LyricLine) {
  const { voice, words, lineIndex } = line;
  const reply = voice === 'male';
  const reprise = voice === 'whisper-cover';
  const hand = hands[voice];
  const track = line.trackId ?? (reply || reprise ? 'track2' : 'track1');
  const stanza = arc[track][line.stanzaIndex];
  // His anxious reply relaxes as he finds the words. Let the last admission
  // come out slowly and firmly. Never change a mark once it is on the paper.
  const [force, tremor, air] = words[0]?.cueTag === 'final-love-you' ? gestures.tender
    : reply && /^(My |Every time|It burns)/.test(line.text) ? gestures.fond
    : stanza ?? gestures.fond;
  const seed = (lineIndex + 1) * 3181 + (track === 'track2' ? 737 : 107);
  const signed = (i: number, axis: number) => 2 * hash2D(i, axis, seed) - 1;
  const span = Math.max(.4, line.end_s - line.start_s);
  const pace = unit((line.text.length / span - 6) / 13);
  const pitch = /\?$/.test(line.text) ? -.055 : signed(0, 17) * .044;
  const handTilt = signed(0, 15) * (reply ? .065 : .035);
  const lean = (reply ? -.17 : .065) + handTilt - .085 * (pace + force - 1);
  const unrest = (reply ? .78 : .45) * (.38 + .75 * tremor);
  let baseline = signed(0, 14) * .025;
  let wrist = 0;

  const strokes: PenWord[] = words.map((word, i) => {
    const dur = Math.max(.06, word.end_s - word.start_s);
    const held = unit((dur - .12) / .90);
    const rush = unit((word.text.length / dur - 10) / 28);
    const breath = i ? unit((word.start_s - words[i - 1].end_s) / .45) : 0;
    const pause = word.cueTag === 'hesitate-call' || word.cueTag === 'spacebar-gap';
    const tight = word.cueTag === 'run-together';
    const emphasis = Number(word.preserveHighlight || pause || /^(angry|hell|fucking|scared|Nicole|bright)/i.test(word.text));
    const t = i / Math.max(1, words.length - 1);

    // Carries some momentum from the previous word. A breath lifts the nib
    // and resets the hand. Long vowels and kept words pick up more ink.
    wrist = (.54 - .5 * breath) * wrist + signed(i, 1) * unrest;
    baseline = baseline * .46 + wrist * .039;
    const pressure = unit(force + .18 * held - .09 * rush + .16 * emphasis
      + .09 * signed(i, 2) - .07 * t);
    const tilt = wrist * .021 + signed(i, 3) * unrest * .014 + pitch * .08;
    const spacing = (reply ? .182 : .206) + air * .135 + breath * .10 + signed(i, 4) * .032;
    const loosen = signed(i, 5) * unrest * .084 + .061 * held - .044 * rush;
    return {
      text: word.text, seed: seed + 89 * i,
      offset: reprise ? 0 : baseline + pitch * (t - .5),
      tilt: reprise ? 0 : tilt,
      skew: reprise ? 0 : lean + wrist * .07,
      stretch: reprise ? 1 : (reply ? 1 : .826) * (1 + loosen) * (tight ? .92 : 1),
      scaleY: reprise ? 1 : (reply ? 1.16 : .974) *
        (.95 + pressure * .079 + emphasis * .035 + signed(i, 6) * unrest * .08),
      pressure,
      gap: i === 0 ? 0 : reprise ? .25 : tight ? .065 : spacing,
      unsteady: unrest,
    };
  });
  return {
    family: penFamily(voice), weight: 400, size: hand.size, color: hand.color,
    indent: reprise ? 0 : signed(0, 8) * (.21 + .33 * unrest),
    words: strokes,
  };
}
