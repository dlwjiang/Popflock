/**
 * Zero-dependency Linotype baseline-rise & silhouette-neighbor text morph engine.
 * Inspired by the editorial TextMorph effect: emerging characters rise cleanly
 * out of an invisible baseline clip mask while resolving through silhouette-close
 * letter/digit/CJK neighbors, then settle into static semantic DOM at rest.
 */

export interface MorphRun {
  kind: "static" | "active";
  text: string;
  /** Normalized 0..1 resolution progress for active frontier chunks */
  localP?: number;
}

/**
 * Typographic & phonetic silhouette neighbors for each English letter:
 * vowels stay vowels, ascenders stay ascenders, descenders stay descenders,
 * keeping word silhouettes calm and legible while resolving.
 */
const EN_NEIGHBORS: Record<string, string> = {
  a: "eoau",
  b: "hdkl",
  c: "oeas",
  d: "btlh",
  e: "aoiu",
  f: "tlir",
  g: "qpyj",
  h: "bknl",
  i: "letr",
  j: "iygl",
  k: "hbtd",
  l: "tifd",
  m: "nwru",
  n: "mruv",
  o: "eacu",
  p: "qgbh",
  q: "pgob",
  r: "nsvt",
  s: "crea",
  t: "fldr",
  u: "nvoe",
  v: "uwrn",
  w: "mvun",
  x: "scvr",
  y: "vuig",
  z: "scer",
};

const COMMON_ZH =
  "思辨理知观象道言义实真明度界律势合流变静动心意物形序法境微深远近自然生机本源脉络清晰温和长久";

const CJK_CHAR_RE = /^[\u4e00-\u9fff]$/;

/**
 * Picks a deterministic silhouette-close neighbor for English letters, digits,
 * and CJK ideographs. Returns null for punctuation/whitespace/emoji so those
 * stay stable without noisy jitter.
 */
export function nearChar(target: string, seed: number): string | null {
  const lower = target.toLowerCase();
  const neighbors = EN_NEIGHBORS[lower];
  if (neighbors) {
    const picked = neighbors[((seed * 2654435761) >>> 0) % neighbors.length];
    return target !== lower ? picked.toUpperCase() : picked;
  }
  if (/^[0-9]$/.test(target)) {
    const d = target.charCodeAt(0) - 48;
    const offsets = [-2, -1, 1, 2];
    const delta = offsets[((seed * 2654435761) >>> 0) % offsets.length];
    return String((d + delta + 10) % 10);
  }
  if (CJK_CHAR_RE.test(target)) {
    const base = (target.charCodeAt(0) * 7) % COMMON_ZH.length;
    const offset = ((seed * 2654435761) >>> 0) % 4;
    const picked = COMMON_ZH[(base + offset) % COMMON_ZH.length];
    return picked === target
      ? COMMON_ZH[(base + offset + 1) % COMMON_ZH.length]
      : picked;
  }
  return null;
}

/**
 * Strips lightweight inline Markdown delimiters for clean morph preview frames
 * so asterisks/backticks/heading hashes don't flash before the final Markdown mounts.
 */
export function stripMarkdownForMorph(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[^\*])\*([^*\n]+)\*/g, "$1$2")
    .replace(/`([^`\n]+)`/g, "$1");
}

/**
 * Splits text into grapheme-safe characters (respecting surrogate pairs, ZWJ
 * sequences, variation selectors, skin tones, and flag emoji).
 */
const graphemeSegmenter =
  typeof Intl !== "undefined" && "Segmenter" in Intl
    ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
    : null;

export function toChars(text: string): string[] {
  if (!text) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (seg) => seg.segment);
  }
  return Array.from(text);
}

/**
 * Builds one animation frame of static + active baseline-rise frontier runs
 * transitioning from `prevChars` to `nextChars` at normalized `progress` (0..1).
 */
export function buildMorphFrameRuns(
  prevChars: readonly string[],
  nextChars: readonly string[],
  progress: number,
  tickBucket: number
): MorphRun[] {
  const clampedP = Math.max(0, Math.min(1, progress));
  const lenEase = 1 - Math.pow(1 - clampedP, 2.1);
  const curLen = Math.max(
    0,
    Math.round(prevChars.length + (nextChars.length - prevChars.length) * lenEase)
  );
  const nextLen = nextChars.length;
  const runs: MorphRun[] = [];

  const pushStatic = (ch: string) => {
    const last = runs[runs.length - 1];
    if (last && last.kind === "static") {
      last.text += ch;
    } else {
      runs.push({ kind: "static", text: ch });
    }
  };

  let activeBuf = "";
  let activePSum = 0;
  let activeCount = 0;

  const flushActive = () => {
    if (!activeBuf) return;
    const avgP = activeCount > 0 ? activePSum / activeCount : 1;
    runs.push({
      kind: "active",
      text: activeBuf,
      localP: Math.round(avgP * 20) / 20,
    });
    activeBuf = "";
    activePSum = 0;
    activeCount = 0;
  };

  for (let i = 0; i < curLen; i++) {
    if (i < nextLen) {
      const target = nextChars[i];
      if (/^\s+$/.test(target)) {
        flushActive();
        pushStatic(target);
        continue;
      }

      const frac = nextLen > 1 ? i / (nextLen - 1) : 1;
      const lockAt = 0.18 + frac * 0.82;

      if (clampedP >= lockAt) {
        flushActive();
        pushStatic(target);
      } else {
        const localP = Math.max(0, Math.min(1, clampedP / Math.max(0.05, lockAt)));
        const seed =
          1 - localP < 0.25 ? i * 3 + (tickBucket % 2) : i * 13 + tickBucket * 5;
        const close = localP > 0.65 ? target : nearChar(target, seed);

        activeBuf += close ?? target;
        activePSum += localP;
        activeCount += 1;

        // Keep CJK chunks tight (2 chars) so each character rises smoothly without blocky jumps
        if (CJK_CHAR_RE.test(target) && activeCount >= 2) {
          flushActive();
        }
      }
    } else {
      const prev = prevChars[i];
      if (!prev) break;
      if (/^\s+$/.test(prev)) {
        flushActive();
        pushStatic(prev);
        continue;
      }
      const distFromEdge = curLen - 1 - i;
      if (distFromEdge < 26) {
        const edgeFrac = distFromEdge / 26;
        const close = nearChar(prev, i * 17 + tickBucket * 5);
        activeBuf += close ?? prev;
        activePSum += edgeFrac * 0.6;
        activeCount += 1;
        if (CJK_CHAR_RE.test(prev) && activeCount >= 2) {
          flushActive();
        }
      } else {
        flushActive();
        pushStatic(prev);
      }
    }
  }

  flushActive();
  return runs;
}

/**
 * Splits a flat run list into paragraph groups on newline characters so multi-line
 * posts keep clean vertical spacing while streaming in.
 */
export function splitMorphParagraphs(runs: readonly MorphRun[]): MorphRun[][] {
  const paragraphs: MorphRun[][] = [[]];
  for (const run of runs) {
    if (!run.text.includes("\n")) {
      paragraphs[paragraphs.length - 1].push(run);
      continue;
    }
    const parts = run.text.split(/\n+/);
    parts.forEach((part, idx) => {
      if (idx > 0) paragraphs.push([]);
      if (part.length > 0) {
        paragraphs[paragraphs.length - 1].push({ ...run, text: part });
      }
    });
  }
  const nonEmpty = paragraphs.filter((p) => p.length > 0);
  return nonEmpty.length > 0 ? nonEmpty : [[]];
}

/**
 * Computes a natural morph duration (ms) scaled to text length, bounded so short
 * messages feel snappy and long posts never drag.
 */
export function computeMorphDuration(prevLen: number, nextLen: number): number {
  const maxLen = Math.max(prevLen, nextLen);
  const deltaLen = Math.abs(nextLen - prevLen);
  return Math.min(1300, Math.max(580, Math.round(480 + deltaLen * 1.35 + maxLen * 0.3)));
}
