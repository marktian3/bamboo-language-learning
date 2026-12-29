export interface SentenceSpan {
  index: number;
  text: string;
  start: number;
  end: number;
  paragraphIdx: number;
}

const SENTENCE_END_REGEX = /([。！？!?；]|……|\.{3,})([」』”’）》)\]]*)/g;

/**
 * Splits text into sentences, handling Chinese punctuation, trailing quotes/brackets,
 * and paragraph breaks. Preserves accurate character offsets.
 */
export function splitSentences(text: string): SentenceSpan[] {
  const sentences: SentenceSpan[] = [];
  if (!text) return sentences;

  // First split by paragraphs (lines) to maintain paragraphIdx
  const lines = text.split('\n');
  let currentOffset = 0;
  let sentenceIdx = 0;

  for (let pIdx = 0; pIdx < lines.length; pIdx++) {
    const line = lines[pIdx];
    if (line.length === 0) {
      currentOffset += 1; // newline char
      continue;
    }

    let lineStart = 0;
    SENTENCE_END_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = SENTENCE_END_REGEX.exec(line)) !== null) {
      const matchEnd = match.index + match[0].length;
      const sentenceText = line.slice(lineStart, matchEnd);

      if (sentenceText.trim().length > 0) {
        sentences.push({
          index: sentenceIdx++,
          text: sentenceText,
          start: currentOffset + lineStart,
          end: currentOffset + matchEnd,
          paragraphIdx: pIdx,
        });
      }
      lineStart = matchEnd;
    }

    // Remainder of line if not terminated by punctuation
    if (lineStart < line.length) {
      const remainingText = line.slice(lineStart);
      if (remainingText.trim().length > 0) {
        sentences.push({
          index: sentenceIdx++,
          text: remainingText,
          start: currentOffset + lineStart,
          end: currentOffset + line.length,
          paragraphIdx: pIdx,
        });
      }
    }

    currentOffset += line.length + 1; // +1 for the newline char
  }

  return sentences;
}

/**
 * Finds the sentence span containing the given character offset.
 */
export function findSentenceForSpan(
  text: string,
  start: number,
  end: number,
  precomputed?: SentenceSpan[]
): SentenceSpan | null {
  const sentences = precomputed ?? splitSentences(text);
  if (sentences.length === 0) return null;

  for (const s of sentences) {
    if (start >= s.start && start < s.end) {
      return s;
    }
  }

  // Fallback: match by overlap if start landed on whitespace/newline
  for (const s of sentences) {
    if (end > s.start && start <= s.end) {
      return s;
    }
  }

  return sentences[sentences.length - 1];
}

/**
 * Returns the full, unbroken sentence containing [start, end).
 */
export function getSentenceContext(
  text: string,
  start: number,
  end: number,
  precomputed?: SentenceSpan[]
): string {
  const sentence = findSentenceForSpan(text, start, end, precomputed);
  if (sentence) {
    return sentence.text.trim();
  }
  return text.slice(Math.max(0, start), Math.min(text.length, end)).trim();
}

/**
 * Extracts a clean display snippet for a marked word strictly within its own sentence.
 * Never bleeds across sentence boundaries (。！？).
 */
export function getRevealSnippet(
  text: string,
  start: number,
  end: number,
  maxRadius = 26,
  precomputed?: SentenceSpan[]
): {
  prefix: string;
  suffix: string;
  hasLeadingEllipsis: boolean;
  hasTrailingEllipsis: boolean;
} {
  const sentence = findSentenceForSpan(text, start, end, precomputed);
  const boundStart = sentence ? sentence.start : 0;
  const boundEnd = sentence ? sentence.end : text.length;

  let rawPrefix = text.slice(boundStart, Math.max(boundStart, start)).replace(/^\s+/, '');
  let rawSuffix = text.slice(Math.min(boundEnd, end), boundEnd).replace(/\s+$/, '');

  let hasLeadingEllipsis = false;
  let hasTrailingEllipsis = false;

  if (rawPrefix.length > maxRadius) {
    const window = rawPrefix.slice(-maxRadius);
    const clauseBreak = window.search(/[，、；：,;:]/);
    if (clauseBreak !== -1 && clauseBreak < window.length - 2) {
      rawPrefix = window.slice(clauseBreak + 1).replace(/^\s+/, '');
    } else {
      rawPrefix = window;
    }
    hasLeadingEllipsis = true;
  }

  if (rawSuffix.length > maxRadius) {
    const window = rawSuffix.slice(0, maxRadius);
    const lastClause = Math.max(
      window.lastIndexOf('，'),
      window.lastIndexOf('、'),
      window.lastIndexOf('；'),
      window.lastIndexOf('：'),
      window.lastIndexOf(',')
    );
    if (lastClause > 2) {
      rawSuffix = window.slice(0, lastClause + 1);
    } else {
      rawSuffix = window;
    }
    hasTrailingEllipsis = true;
  }

  return {
    prefix: rawPrefix,
    suffix: rawSuffix,
    hasLeadingEllipsis,
    hasTrailingEllipsis,
  };
}
