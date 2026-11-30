export interface RedlineSegment {
  type: "equal" | "del" | "ins";
  text: string;
}

const EMOJI_GRAPHEME_RE = /\p{Extended_Pictographic}/u;
const redlineSegmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

/**
 * Tokenizes text for crisp bilingual redline diffs:
 * - Preserves newlines and runs of spaces
 * - Treats Latin/alphanumeric words as whole tokens
 * - Treats CJK characters and emoji graphemes individually so Chinese/Japanese/Korean
 *   and emoji edits highlight only the exact changed character or emoji.
 */
export function tokenizeForRedline(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n");
  if (!normalized) return [];
  const regex =
    /\n|[^\S\n]+|[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]|[A-Za-z0-9_'-]+|[^\sA-Za-z0-9_'\-\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]+/g;
  const raw = normalized.match(regex) ?? [];
  if (!redlineSegmenter) return raw;

  const tokens: string[] = [];
  for (const chunk of raw) {
    if (chunk.length > 1 && EMOJI_GRAPHEME_RE.test(chunk)) {
      for (const { segment } of redlineSegmenter.segment(chunk)) {
        tokens.push(segment);
      }
    } else {
      tokens.push(chunk);
    }
  }
  return tokens;
}

function coalesceSegments(raw: RedlineSegment[]): RedlineSegment[] {
  const out: RedlineSegment[] = [];
  for (const seg of raw) {
    if (!seg.text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.type === seg.type) {
      prev.text += seg.text;
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}

function diffTokenArrays(a: string[], b: string[]): RedlineSegment[] {
  // Trim common prefix & suffix first for fast O(N) common edits
  let start = 0;
  const minLen = Math.min(a.length, b.length);
  while (start < minLen && a[start] === b[start]) start++;

  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const prefix: RedlineSegment[] =
    start > 0 ? [{ type: "equal", text: a.slice(0, start).join("") }] : [];
  const suffix: RedlineSegment[] =
    endA < a.length - 1 ? [{ type: "equal", text: a.slice(endA + 1).join("") }] : [];

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);

  if (midA.length === 0 && midB.length === 0) {
    return coalesceSegments([...prefix, ...suffix]);
  }
  if (midA.length === 0) {
    return coalesceSegments([...prefix, { type: "ins", text: midB.join("") }, ...suffix]);
  }
  if (midB.length === 0) {
    return coalesceSegments([...prefix, { type: "del", text: midA.join("") }, ...suffix]);
  }

  // Guard against huge O(N*M) matrices on giant pasted documents:
  // fall back to line-level LCS on only the unmatched middle region.
  const n = midA.length;
  const m = midB.length;
  if (n * m > 360_000) {
    const midTextA = midA.join("");
    const midTextB = midB.join("");
    const linesA = midTextA.split(/(\n)/);
    const linesB = midTextB.split(/(\n)/);
    if (linesA.length * linesB.length <= 360_000 && (linesA.length > 1 || linesB.length > 1)) {
      return coalesceSegments([...prefix, ...diffTokenArrays(linesA, linesB), ...suffix]);
    }
    return coalesceSegments([
      ...prefix,
      { type: "del", text: midTextA },
      { type: "ins", text: midTextB },
      ...suffix,
    ]);
  }

  // Standard LCS dynamic programming table (flat Int32Array for speed & low GC)
  const stride = m + 1;
  const dp = new Int32Array((n + 1) * stride);
  for (let i = n - 1; i >= 0; i--) {
    const rowOffset = i * stride;
    const nextRowOffset = (i + 1) * stride;
    for (let j = m - 1; j >= 0; j--) {
      if (midA[i] === midB[j]) {
        dp[rowOffset + j] = dp[nextRowOffset + j + 1] + 1;
      } else {
        const down = dp[nextRowOffset + j];
        const right = dp[rowOffset + j + 1];
        dp[rowOffset + j] = down >= right ? down : right;
      }
    }
  }

  // Backtrack, preferring deletions before insertions so replacements read naturally: ~~old~~ new
  const middle: RedlineSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      middle.push({ type: "equal", text: midA[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
      middle.push({ type: "del", text: midA[i] });
      i++;
    } else {
      middle.push({ type: "ins", text: midB[j] });
      j++;
    }
  }
  while (i < n) {
    middle.push({ type: "del", text: midA[i++] });
  }
  while (j < m) {
    middle.push({ type: "ins", text: midB[j++] });
  }

  return coalesceSegments([...prefix, ...middle, ...suffix]);
}

/**
 * Computes an automatic redline diff from the immutable `original` post
 * to the edited `current` text:
 * - "equal": unchanged original words
 * - "del": deleted words (rendered as strikethrough)
 * - "ins": added/replacement words (rendered in red)
 */
export function computeRedlineDiff(original: string, current: string): RedlineSegment[] {
  const normOrig = original.replace(/\r\n/g, "\n");
  const normCurr = current.replace(/\r\n/g, "\n");
  if (normOrig === normCurr) {
    return normCurr ? [{ type: "equal", text: normCurr }] : [];
  }

  const a = tokenizeForRedline(normOrig);
  const b = tokenizeForRedline(normCurr);
  return diffTokenArrays(a, b);
}

export function hasRedlineEdits(
  originalContent: string | null | undefined,
  content: string
): boolean {
  if (originalContent === null || originalContent === undefined) return false;
  return originalContent.replace(/\r\n/g, "\n") !== content.replace(/\r\n/g, "\n");
}

function wrapNonWhitespace(text: string, open: string, close: string): string {
  return text
    .split("\n")
    .map((part) => {
      const match = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!match || !match[2]) return part;
      return `${match[1]}${open}${match[2]}${close}${match[3]}`;
    })
    .join("\n");
}

/**
 * Formats a redlined post into readable Markdown for exports & AI Organize:
 * deletions become ~~strikethrough~~ and additions become {+added+}.
 */
export function formatRedlineForMarkdown(original: string, current: string): string {
  if (!hasRedlineEdits(original, current)) return current;
  const segments = computeRedlineDiff(original, current);
  return segments
    .map((seg) => {
      if (seg.type === "equal") return seg.text;
      if (seg.type === "del") {
        return wrapNonWhitespace(seg.text, "~~", "~~");
      }
      return wrapNonWhitespace(seg.text, "{+", "+}");
    })
    .join("");
}
