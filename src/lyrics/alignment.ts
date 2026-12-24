import type {
  AlignedToken,
  AlignmentDiscrepancy,
  LyricLine,
  LyricPage,
  MarginStyle,
  PrintedWord,
  RawAlignmentJson,
  TimingCalibration,
  TrackId,
  TrackMeta,
  TrackTranscript,
  VoiceKind,
} from '../types';
import { paginateStanzas } from './paginator';

interface CharSegment {
  charStart: number;
  charEnd: number;
  text: string;
  start_s: number;
  end_s: number;
  success: boolean;
  p_align: number;
  /** True when segment is trailing punctuation detached before whitespace/newline; inherits previous word end_s */
  inheritPrevEnd: boolean;
  /** True when segment starts a new line (appeared after '\n') */
  startsNewLine: boolean;
  /** Number of blank-line stanza breaks immediately preceding this segment */
  precedingNewlines: number;
}

const WORD_CHAR_RE = /[A-Za-z0-9]/;
const LEADING_PUNCT_BEFORE_WS_RE = /^([^\w\s]+)(\s+[\s\S]*)$/;

function stripWordPunct(text: string): string {
  return text
    .toLowerCase()
    .replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, '');
}

function splitSegmentForLeadingPunct(
  text: string,
  charStart: number,
  tokenStart: number,
  tokenEnd: number,
  success: boolean,
  p_align: number,
  startsNewLine: boolean,
  precedingNewlines: number
): CharSegment[] {
  const match = LEADING_PUNCT_BEFORE_WS_RE.exec(text);
  if (!match) {
    return [
      {
        charStart,
        charEnd: charStart + text.length,
        text,
        start_s: tokenStart,
        end_s: tokenEnd,
        success,
        p_align,
        inheritPrevEnd: !WORD_CHAR_RE.test(text),
        startsNewLine,
        precedingNewlines,
      },
    ];
  }

  const punctPart = match[1];
  const restPart = match[2];
  return [
    {
      charStart,
      charEnd: charStart + punctPart.length,
      text: punctPart,
      start_s: tokenStart,
      end_s: tokenEnd,
      success,
      p_align,
      inheritPrevEnd: true,
      startsNewLine,
      precedingNewlines,
    },
    {
      charStart: charStart + punctPart.length,
      charEnd: charStart + text.length,
      text: restPart,
      start_s: tokenStart,
      end_s: tokenEnd,
      success,
      p_align,
      inheritPrevEnd: !WORD_CHAR_RE.test(restPart),
      startsNewLine: false,
      precedingNewlines: 0,
    },
  ];
}

function expandTokensToSegments(tokens: AlignedToken[]): CharSegment[] {
  const segments: CharSegment[] = [];

  for (const token of tokens) {
    const raw = token.rawWord;
    if (!raw.includes('\n')) {
      const split = splitSegmentForLeadingPunct(
        raw,
        token.charStart,
        token.start_s,
        token.end_s,
        token.success,
        token.p_align,
        false,
        0
      );
      segments.push(...split);
      continue;
    }

    const parts = raw.split('\n');
    let cursor = token.charStart;
    let pendingNewlines = 0;

    for (let p = 0; p < parts.length; p++) {
      const part = parts[p];
      if (p > 0) {
        pendingNewlines += 1;
      }

      if (part.length > 0) {
        if (p === 0) {
          // Text BEFORE the first '\n' belongs to the previous line.
          // Pure punctuation (like '...', '?', '.”', '.') must NOT stretch the previous word's end_s.
          if (!WORD_CHAR_RE.test(part)) {
            segments.push({
              charStart: cursor,
              charEnd: cursor + part.length,
              text: part,
              start_s: token.start_s,
              end_s: token.end_s,
              success: token.success,
              p_align: token.p_align,
              inheritPrevEnd: true,
              startsNewLine: false,
              precedingNewlines: 0,
            });
          } else {
            const split = splitSegmentForLeadingPunct(
              part,
              cursor,
              token.start_s,
              token.end_s,
              token.success,
              token.p_align,
              false,
              0
            );
            segments.push(...split);
          }
        } else {
          // Text AFTER '\n' starts a new line (and gets the token's timestamps).
          const split = splitSegmentForLeadingPunct(
            part,
            cursor,
            token.start_s,
            token.end_s,
            token.success,
            token.p_align,
            true,
            pendingNewlines
          );
          segments.push(...split);
          pendingNewlines = 0;
        }
        cursor += part.length;
      }

      if (p < parts.length - 1) {
        cursor += 1; // Advance past '\n'
      }
    }

    // Trailing newline(s) at the end of a token with no following text.
    if (pendingNewlines > 0) {
      segments.push({
        charStart: cursor,
        charEnd: cursor,
        text: '',
        start_s: token.start_s,
        end_s: token.end_s,
        success: token.success,
        p_align: token.p_align,
        inheritPrevEnd: true,
        startsNewLine: true,
        precedingNewlines: pendingNewlines,
      });
    }
  }

  return segments;
}

function getLineVoiceAndMargin(
  trackId: TrackId,
  start_s: number
): { voice: VoiceKind; marginStyle: MarginStyle } {
  if (trackId === 'track1') {
    return { voice: 'female', marginStyle: 'default' };
  }
  if (start_s < 132) {
    return { voice: 'female', marginStyle: 'default' };
  }
  if (start_s < 135.5) {
    return { voice: 'whisper-cover', marginStyle: 'centered-whisper' };
  }
  return { voice: 'male', marginStyle: 'reply' };
}

function tagLineAnchors(trackId: TrackId, line: LyricLine): void {
  const normalizedLine = line.text.trim().toLowerCase().replace(/’/g, "'");

  if (trackId === 'track1') {
    if (normalizedLine === 'i wrote you here instead') {
      line.preserveLine = true;
      for (const word of line.words) {
        word.preserveHighlight = true;
      }
    }

    if (normalizedLine === 'why am i crying?') {
      line.preserveLine = true;
      for (const word of line.words) {
        word.preserveHighlight = true;
      }
    }

    if (normalizedLine.includes("wouldn't call")) {
      for (const word of line.words) {
        if (stripWordPunct(word.text) === 'call') {
          word.cueTag = 'hesitate-call';
        }
      }
    }
    return;
  }

  // Track 2 anchors
  if (normalizedLine === 'dear anyone') {
    line.preserveLine = true;
    for (const word of line.words) {
      word.preserveHighlight = true;
    }
  }

  if (normalizedLine.includes('little bit of glass')) line.glassCloseUp = true;

  if (normalizedLine.includes('glass turtle')) {
    for (const word of line.words) {
      const bare = stripWordPunct(word.text);
      if (bare === 'glass' || bare === 'turtle') {
        word.preserveHighlight = true;
      }
    }
  }

  if (normalizedLine.includes('space bar sticks')) {
    for (const word of line.words) {
      const bare = stripWordPunct(word.text);
      if (bare === 'space' || bare === 'bar') {
        word.cueTag = 'spacebar-gap';
      }
    }
  }

  if (normalizedLine.includes('run together')) {
    for (const word of line.words) {
      const bare = stripWordPunct(word.text);
      if (bare === 'run' || bare === 'together') {
        word.cueTag = 'run-together';
      }
    }
  }

  if (normalizedLine === 'i love you, too.') {
    line.preserveLine = true;
    for (const word of line.words) {
      word.preserveHighlight = true;
      word.cueTag = 'final-love-you';
    }
  }
}

function buildWordsForLine(
  lineIndex: number,
  lineSegments: CharSegment[],
  prevLineEnd_s: number
): PrintedWord[] {
  const words: PrintedWord[] = [];

  let currentText = '';
  let currentCharStart = -1;
  let currentCharEnd = -1;
  let currentStart_s: number | null = null;
  let currentEnd_s: number | null = null;
  let currentSuccess = true;
  let currentMinPAlign = 1;
  let hasTimedPiece = false;

  const flushWord = () => {
    const trimmed = currentText.trim();
    if (!trimmed) {
      currentText = '';
      currentCharStart = -1;
      currentCharEnd = -1;
      currentStart_s = null;
      currentEnd_s = null;
      currentSuccess = true;
      currentMinPAlign = 1;
      hasTimedPiece = false;
      return;
    }

    const fallbackTime = words.length > 0 ? words[words.length - 1].end_s : prevLineEnd_s;
    const start_s = currentStart_s ?? fallbackTime;
    const end_s = currentEnd_s ?? start_s;

    words.push({
      id: `L${lineIndex}-W${words.length}`,
      lineIndex,
      wordIndexInLine: words.length,
      text: trimmed,
      charStart: currentCharStart,
      charEnd: currentCharEnd,
      start_s,
      end_s: Math.max(start_s, end_s),
      success: currentSuccess,
      p_align: currentMinPAlign,
    });

    currentText = '';
    currentCharStart = -1;
    currentCharEnd = -1;
    currentStart_s = null;
    currentEnd_s = null;
    currentSuccess = true;
    currentMinPAlign = 1;
    hasTimedPiece = false;
  };

  for (const seg of lineSegments) {
    if (!seg.text) continue;

    // Split segment into whitespace vs non-whitespace runs while tracking exact char offsets.
    let offset = 0;
    while (offset < seg.text.length) {
      const ch = seg.text[offset];
      if (/\s/.test(ch)) {
        if (currentText.length > 0) {
          flushWord();
        }
        offset += 1;
        continue;
      }

      let end = offset + 1;
      while (end < seg.text.length && !/\s/.test(seg.text[end])) {
        end += 1;
      }

      const piece = seg.text.slice(offset, end);
      const pieceCharStart = seg.charStart + offset;
      const pieceCharEnd = seg.charStart + end;

      const isPunctOnly = seg.inheritPrevEnd || !WORD_CHAR_RE.test(piece);

      // If punctuation attaches with no space to the end of the previous flushed word
      // (unlikely here, handled below for open currentText), attach without stretching end_s.
      if (currentText.length === 0 && isPunctOnly && words.length > 0 && pieceCharStart === words[words.length - 1].charEnd) {
        const prev = words[words.length - 1];
        prev.text += piece;
        prev.charEnd = pieceCharEnd;
        offset = end;
        continue;
      }

      if (currentCharStart === -1) {
        currentCharStart = pieceCharStart;
      }
      currentCharEnd = pieceCharEnd;
      currentText += piece;

      if (!isPunctOnly) {
        if (!hasTimedPiece) {
          currentStart_s = seg.start_s;
          currentEnd_s = seg.end_s;
          currentSuccess = seg.success;
          currentMinPAlign = seg.p_align;
          hasTimedPiece = true;
        } else {
          if (currentStart_s === null || seg.start_s < currentStart_s) {
            currentStart_s = seg.start_s;
          }
          if (currentEnd_s === null || seg.end_s > currentEnd_s) {
            currentEnd_s = seg.end_s;
          }
          currentSuccess = currentSuccess && seg.success;
          currentMinPAlign = Math.min(currentMinPAlign, seg.p_align);
        }
      }

      offset = end;
    }
  }

  if (currentText.length > 0) {
    flushWord();
  }

  return words;
}

function findFirstDiffIndex(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return i;
  }
  return len;
}

export function buildTrackTranscript(
  trackMeta: TrackMeta,
  rawJson: RawAlignmentJson,
  cleanTxt: string
): TrackTranscript {
  const discrepancies: AlignmentDiscrepancy[] = [];
  const tokens: AlignedToken[] = [];

  let fullText = '';
  for (let i = 0; i < rawJson.words.length; i++) {
    const raw = rawJson.words[i];
    const normalizedWord = raw.word.replace(/\r\n/g, '\n');
    const charStart = fullText.length;
    fullText += normalizedWord;
    const charEnd = fullText.length;

    const success = raw.success ?? true;
    const p_align = raw.p_align ?? 1;

    tokens.push({
      tokenIndex: i,
      rawWord: normalizedWord,
      start_s: raw.start_s,
      end_s: raw.end_s,
      charStart,
      charEnd,
      success,
      p_align,
    });

    if (raw.end_s < raw.start_s) {
      discrepancies.push({
        kind: 'invalid-range',
        index: i,
        message: `Token ${i} ("${normalizedWord.replace(/\n/g, '\\n')}") has end_s (${raw.end_s}) < start_s (${raw.start_s})`,
      });
    }

    if (i > 0 && raw.start_s < rawJson.words[i - 1].start_s) {
      discrepancies.push({
        kind: 'non-monotonic',
        index: i,
        message: `Token ${i} ("${normalizedWord.replace(/\n/g, '\\n')}") starts at ${raw.start_s} before previous token start ${rawJson.words[i - 1].start_s}`,
      });
    }

    if (success === false) {
      discrepancies.push({
        kind: 'failed-align',
        index: i,
        message: `Token ${i} ("${normalizedWord.replace(/\n/g, '\\n')}") failed alignment`,
      });
    }

    if (p_align < 0.5) {
      discrepancies.push({
        kind: 'low-confidence',
        index: i,
        message: `Token ${i} ("${normalizedWord.replace(/\n/g, '\\n')}") has low alignment confidence (${p_align.toFixed(3)})`,
      });
    }
  }

  // Reconcile concatenated alignment text against cleanTxt (ignoring trailing newlines at EOF).
  const normalizedClean = cleanTxt.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const normalizedConcat = fullText.replace(/\n+$/, '');
  if (normalizedConcat !== normalizedClean) {
    const diffAt = findFirstDiffIndex(normalizedClean, normalizedConcat);
    const sliceStart = Math.max(0, diffAt - 12);
    const sliceEnd = diffAt + 24;
    discrepancies.push({
      kind: 'mismatch',
      index: diffAt,
      message: `Text mismatch between alignment JSON and lyrics TXT at character ${diffAt}`,
      expected: normalizedClean.slice(sliceStart, sliceEnd),
      actual: normalizedConcat.slice(sliceStart, sliceEnd),
    });
  }

  // Expand tokens into line-aware segments and group into lines + stanzas.
  const segments = expandTokensToSegments(tokens);
  const rawLines: { stanzaIndex: number; segments: CharSegment[] }[] = [];

  let currentStanzaIndex = 0;
  let currentLineSegments: CharSegment[] = [];

  const flushLine = () => {
    const hasVisibleText = currentLineSegments.some((s) => s.text.trim().length > 0);
    if (hasVisibleText) {
      rawLines.push({ stanzaIndex: currentStanzaIndex, segments: currentLineSegments });
    }
    currentLineSegments = [];
  };

  for (const seg of segments) {
    if (seg.startsNewLine) {
      if (currentLineSegments.length > 0) {
        flushLine();
      }
      if (seg.precedingNewlines >= 2 && rawLines.length > 0) {
        currentStanzaIndex += 1;
      }
    }
    if (seg.text.length > 0) {
      currentLineSegments.push(seg);
    }
  }
  if (currentLineSegments.length > 0) {
    flushLine();
  }

  const lines: LyricLine[] = [];
  let prevLineEnd_s = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const entry = rawLines[i];
    const words = buildWordsForLine(i, entry.segments, prevLineEnd_s);
    if (words.length === 0) continue;

    const lineCharStart = entry.segments[0].charStart;
    const lineCharEnd = entry.segments[entry.segments.length - 1].charEnd;
    const lineText = fullText.slice(lineCharStart, lineCharEnd).trim();

    const start_s = words[0].start_s;
    const end_s = words[words.length - 1].end_s;
    const { voice, marginStyle } = getLineVoiceAndMargin(trackMeta.id, start_s);

    const line: LyricLine = {
      trackId: trackMeta.id,
      lineIndex: i,
      stanzaIndex: entry.stanzaIndex,
      text: lineText,
      words,
      start_s,
      end_s,
      voice,
      marginStyle,
      spacingMultiplier: 1,
    };

    tagLineAnchors(trackMeta.id, line);
    lines.push(line);
    prevLineEnd_s = end_s;
  }

  // Group into stanzas preserving order.
  const stanzaMap = new Map<number, LyricLine[]>();
  for (const line of lines) {
    let bucket = stanzaMap.get(line.stanzaIndex);
    if (!bucket) {
      bucket = [];
      stanzaMap.set(line.stanzaIndex, bucket);
    }
    bucket.push(line);
  }
  const stanzas = Array.from(stanzaMap.values());

  const pages = paginateStanzas(trackMeta.id, stanzas, trackMeta.durationSec);

  return {
    trackId: trackMeta.id,
    id: rawJson.id,
    fullText,
    tokens,
    lines,
    stanzas,
    pages,
    discrepancies,
    durationSec: trackMeta.durationSec,
  };
}

export function applyTimingCalibration(
  transcript: TrackTranscript,
  calibration: TimingCalibration
): TrackTranscript {
  const override = calibration[transcript.trackId] ?? { offsetSec: 0, phraseOffsets: {} };
  const globalOffset = override.offsetSec;
  const phraseOffsets = override.phraseOffsets;

  // Map each line's character span to its delta so tokens can shift accurately too.
  const lineCharSpans: { charStart: number; charEnd: number; delta: number }[] = [];

  const shiftedLines: LyricLine[] = transcript.lines.map((line) => {
    const delta = globalOffset + (phraseOffsets[line.lineIndex] ?? 0);

    const shiftedWords: PrintedWord[] = line.words.map((word) => {
      const start_s = Math.max(0, word.start_s + delta);
      const end_s = Math.max(start_s, word.end_s + delta);
      return { ...word, start_s, end_s };
    });

    if (shiftedWords.length > 0) {
      lineCharSpans.push({
        charStart: shiftedWords[0].charStart,
        charEnd: shiftedWords[shiftedWords.length - 1].charEnd,
        delta,
      });
    }

    const start_s = Math.max(0, line.start_s + delta);
    const end_s = Math.max(start_s, line.end_s + delta);

    return {
      ...line,
      words: shiftedWords,
      start_s,
      end_s,
    };
  });

  const lineByIndex = new Map<number, LyricLine>();
  for (const line of shiftedLines) {
    lineByIndex.set(line.lineIndex, line);
  }

  const shiftedTokens: AlignedToken[] = transcript.tokens.map((token) => {
    let delta = globalOffset;
    for (const span of lineCharSpans) {
      if (token.charEnd > span.charStart && token.charStart < span.charEnd) {
        delta = span.delta;
        break;
      }
    }
    const start_s = Math.max(0, token.start_s + delta);
    const end_s = Math.max(start_s, token.end_s + delta);
    return { ...token, start_s, end_s };
  });

  const shiftedStanzas: LyricLine[][] = transcript.stanzas.map((stanza) =>
    stanza.map((line) => lineByIndex.get(line.lineIndex) ?? { ...line })
  );

  const shiftedPages: LyricPage[] = transcript.pages.map((page) => {
    const lines = page.lines.map((line) => lineByIndex.get(line.lineIndex) ?? { ...line });
    const start_s = lines.length > 0 ? lines[0].start_s : Math.max(0, page.start_s + globalOffset);
    const end_s =
      lines.length > 0
        ? lines[lines.length - 1].end_s
        : Math.max(start_s, page.end_s + globalOffset);
    return {
      ...page,
      lines,
      start_s,
      end_s,
      displayStart_s: start_s,
      displayEnd_s: end_s,
    };
  });

  if (shiftedPages.length > 0) {
    shiftedPages[0].displayStart_s = 0;
    for (let i = 0; i < shiftedPages.length - 1; i++) {
      const curr = shiftedPages[i];
      const next = shiftedPages[i + 1];
      const mid =
        next.start_s >= curr.end_s
          ? (curr.end_s + next.start_s) / 2
          : Math.max(curr.start_s, next.start_s);
      curr.displayEnd_s = mid;
      next.displayStart_s = mid;
    }
    const last = shiftedPages[shiftedPages.length - 1];
    last.displayEnd_s = Math.max(transcript.durationSec, last.end_s);
  }

  return {
    ...transcript,
    tokens: shiftedTokens,
    lines: shiftedLines,
    stanzas: shiftedStanzas,
    pages: shiftedPages,
    discrepancies: transcript.discrepancies.map((d) => ({ ...d })),
  };
}

function findActiveByStartEnd<T extends { start_s: number; end_s: number }>(
  items: T[],
  timeSec: number
): number {
  const n = items.length;
  if (n === 0) return -1;
  if (timeSec < items[0].start_s) return -1;
  if (timeSec > items[n - 1].end_s) return -1;

  // Binary search for the rightmost item with start_s <= timeSec.
  let lo = 0;
  let hi = n - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid].start_s <= timeSec) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidate === -1) return -1;

  const item = items[candidate];
  if (timeSec < item.end_s) {
    return candidate;
  }
  // Exact end boundary: return candidate only if it's the final item or there's a gap after it.
  if (timeSec === item.end_s) {
    return candidate;
  }
  return -1;
}

export function findActiveTokenIndexAt(tokens: AlignedToken[], timeSec: number): number {
  return findActiveByStartEnd(tokens, timeSec);
}

export function findActiveLineIndexAt(lines: LyricLine[], timeSec: number): number {
  return findActiveByStartEnd(lines, timeSec);
}

export function findActivePageIndexAt(pages: LyricPage[], timeSec: number): number {
  const n = pages.length;
  if (n === 0) return -1;
  if (timeSec <= pages[0].displayStart_s) return 0;
  if (timeSec >= pages[n - 1].displayEnd_s) return n - 1;

  // Binary search for rightmost page with displayStart_s <= timeSec.
  let lo = 0;
  let hi = n - 1;
  let candidate = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (pages[mid].displayStart_s <= timeSec) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return candidate;
}
