import { TRACKS } from '../data/tracks';
import type {
  LyricLine,
  LyricPage,
  MarginStyle,
  PageLayoutStyle,
  TrackId,
  VoiceKind,
} from '../types';

interface PagePlan {
  lines: LyricLine[];
  layoutStyle: PageLayoutStyle;
  spacingMultiplier: number;
  voice?: VoiceKind;
  marginStyle?: MarginStyle;
  heading?: string;
  baseBurnLevel: number;
}

function computeBurnSeed(trackId: TrackId, pageIndex: number): number {
  const base = trackId === 'track1' ? 137 : 293;
  let h = base * 31 + pageIndex * 997;
  h = ((h >>> 16) ^ h) * 0x45d9f3b;
  h = ((h >>> 16) ^ h) * 0x45d9f3b;
  h = (h >>> 16) ^ h;
  return (h >>> 0) % 100000;
}

function splitAt(lines: LyricLine[], count: number): [LyricLine[], LyricLine[]] {
  return [lines.slice(0, count), lines.slice(count)];
}

function planTrack1Pages(stanzas: LyricLine[][]): PagePlan[] {
  const plans: PagePlan[] = [];
  const heading = TRACKS.track1.title;

  for (let i = 0; i < stanzas.length; i++) {
    const stanza = stanzas[i];
    if (stanza.length === 0) continue;

    // Pair S1 (4 lines) + S2 (2 lines "I told my mother I wouldn't call...") for a balanced 6-line sheet.
    if (i === 1 && stanzas[2] && stanzas[2].length === 2) {
      plans.push({
        lines: [...stanza, ...stanzas[2]],
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: 0.04,
      });
      i += 1;
      continue;
    }

    // Split 8-line choruses cleanly 4+4.
    if (stanza.length === 8) {
      const [first, second] = splitAt(stanza, 4);
      const isSecondChorus = first[0].start_s >= 115;
      plans.push({
        lines: first,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: isSecondChorus ? 0.1 : 0.05,
      });
      plans.push({
        lines: second,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: isSecondChorus ? 0.14 : 0.06,
      });
      continue;
    }

    // Split 10-line bridge cleanly 4+6 so "I kept my word enough for two" leads the burning sheet.
    if (stanza.length === 10) {
      const [first, second] = splitAt(stanza, 4);
      plans.push({
        lines: first,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: 0.2,
      });
      plans.push({
        lines: second,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: 0.32,
      });
      continue;
    }

    // Final sparse sheet ("I got one today / Why am I crying?").
    if (stanza[0].start_s >= 243) {
      plans.push({
        lines: stanza,
        layoutStyle: 'sparse-final',
        spacingMultiplier: 1.72,
        baseBurnLevel: 0.12,
      });
      continue;
    }

    // Progressive spacing from "Three times on a Tuesday" (189.06s+) onward.
    if (stanza[0].start_s >= 188) {
      const spacingMultiplier =
        stanza[0].start_s >= 225 ? 1.62 : stanza[0].start_s >= 206 ? 1.48 : 1.28;
      plans.push({
        lines: stanza,
        layoutStyle: 'spaced',
        spacingMultiplier,
        baseBurnLevel: 0.18,
      });
      continue;
    }

    plans.push({
      lines: stanza,
      layoutStyle: 'standard',
      spacingMultiplier: 1,
      heading: plans.length === 0 ? heading : undefined,
      baseBurnLevel: plans.length === 0 ? 0 : 0.08,
    });
  }

  return plans;
}

function planTrack2Pages(stanzas: LyricLine[][]): PagePlan[] {
  const plans: PagePlan[] = [];
  const heading = TRACKS.track2.title;

  for (let i = 0; i < stanzas.length; i++) {
    const stanza = stanzas[i];
    if (stanza.length === 0) continue;
    const firstStart = stanza[0].start_s;

    // Isolate "Dear anyone" (~132.68s) onto its own cover-align sheet.
    if (firstStart >= 132 && firstStart < 135.5) {
      plans.push({
        lines: stanza,
        layoutStyle: 'cover-align',
        spacingMultiplier: 1.2,
        voice: 'whisper-cover',
        marginStyle: 'centered-whisper',
        baseBurnLevel: 0.02,
      });
      continue;
    }

    // Spoken "Nicole." passage (243.95–264.74s) -> 1 clean spoken-close sheet.
    if (firstStart >= 243 && firstStart < 266) {
      plans.push({
        lines: stanza,
        layoutStyle: 'spoken-close',
        spacingMultiplier: 1.18,
        voice: 'male',
        marginStyle: 'reply',
        baseBurnLevel: 0.04,
      });
      continue;
    }

    // Final spoken lines ("And if I could have those few minutes back..." / "I love you, too.").
    if (firstStart >= 266) {
      plans.push({
        lines: stanza,
        layoutStyle: 'spoken-close',
        spacingMultiplier: 1.38,
        voice: 'male',
        marginStyle: 'reply',
        baseBurnLevel: 0,
      });
      continue;
    }

    // Split 8-line stanzas (opening verse, choruses, glass turtle reflection, love verse) cleanly 4+4.
    if (stanza.length === 8) {
      const [first, second] = splitAt(stanza, 4);
      const isQuietBefore = firstStart >= 65 && firstStart < 95;
      plans.push({
        lines: first,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        heading: plans.length === 0 ? heading : undefined,
        baseBurnLevel: isQuietBefore ? 0 : 0.04,
      });
      plans.push({
        lines: second,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: isQuietBefore ? 0 : 0.05,
      });
      continue;
    }

    // The next verse starts only 109 ms after the plea. Turn in the breath
    // before it, so "Please don't leave" can stay above the responding lines.
    if (stanza.length === 9 && stanzas[i + 1]?.length === 4) {
      const [first, second] = splitAt(stanza, 4);
      const plea = second.pop()!;
      plans.push({
        lines: first,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: 0,
      });
      plans.push({
        lines: second,
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: 0,
      });
      plans.push({
        lines: [plea, ...stanzas[++i]],
        layoutStyle: 'standard',
        spacingMultiplier: 1,
        baseBurnLevel: 0,
      });
      continue;
    }

    plans.push({
      lines: stanza,
      layoutStyle: 'standard',
      spacingMultiplier: 1,
      heading: plans.length === 0 ? heading : undefined,
      baseBurnLevel: firstStart >= 65 && firstStart < 95 ? 0 : 0.04,
    });
  }

  return plans;
}

export function paginateStanzas(
  trackId: TrackId,
  stanzas: LyricLine[][],
  durationSec: number
): LyricPage[] {
  const nonEmptyStanzas = stanzas.filter((s) => s.length > 0);
  const plans =
    trackId === 'track1' ? planTrack1Pages(nonEmptyStanzas) : planTrack2Pages(nonEmptyStanzas);

  if (plans.length === 0) {
    return [];
  }

  const pages: LyricPage[] = plans.map((plan, pageIndex) => {
    const lines = plan.lines.map((line) => {
      line.spacingMultiplier = plan.spacingMultiplier;
      return line;
    });

    const start_s = lines[0].start_s;
    const end_s = lines[lines.length - 1].end_s;
    const voice = plan.voice ?? lines[0].voice;
    const marginStyle = plan.marginStyle ?? lines[0].marginStyle;

    return {
      pageIndex,
      trackId,
      lines,
      start_s,
      end_s,
      displayStart_s: start_s,
      displayEnd_s: end_s,
      layoutStyle: plan.layoutStyle,
      voice,
      marginStyle,
      spacingMultiplier: plan.spacingMultiplier,
      heading: pageIndex === 0 ? plan.heading : undefined,
      burnSeed: computeBurnSeed(trackId, pageIndex),
      baseBurnLevel: plan.baseBurnLevel,
    };
  });

  // Assign contiguous, gap-free display windows covering [0, durationSec].
  pages[0].displayStart_s = 0;
  for (let i = 0; i < pages.length - 1; i++) {
    const curr = pages[i];
    const next = pages[i + 1];
    const mid =
      next.start_s >= curr.end_s
        ? (curr.end_s + next.start_s) / 2
        : Math.max(curr.start_s, next.start_s);
    curr.displayEnd_s = mid;
    next.displayStart_s = mid;
  }
  pages[pages.length - 1].displayEnd_s = Math.max(durationSec, pages[pages.length - 1].end_s);

  return pages;
}
