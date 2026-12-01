import type { PinnedAiSummary } from "./types";

export const MAX_PUBLIC_AI_RECAPS = 12;

export function getRecapKey(recap: Pick<PinnedAiSummary, "id" | "generatedAt" | "mode">): string {
  return recap.id?.trim() || `${recap.generatedAt}:${recap.mode}`;
}

export function stripRecapHistory(recap: PinnedAiSummary): PinnedAiSummary {
  const { history: _history, ...clean } = recap;
  void _history;
  return clean;
}

/**
 * Unpacks the stored `pinnedAiSummary` JSONB value into a flat newest-first array
 * of public AI recaps (backward-compatible with legacy single-object rows).
 */
export function unpackAiRecaps(summary: PinnedAiSummary | null | undefined): PinnedAiSummary[] {
  if (!summary) return [];
  const head = stripRecapHistory(summary);
  const older = Array.isArray(summary.history)
    ? summary.history.map(stripRecapHistory)
    : [];
  const seen = new Set<string>([getRecapKey(head)]);
  const list: PinnedAiSummary[] = [head];
  for (const item of older) {
    const key = getRecapKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(item);
    if (list.length >= MAX_PUBLIC_AI_RECAPS) break;
  }
  return list;
}

/**
 * Packs a flat newest-first array of public AI recaps back into a single JSONB-compatible
 * `PinnedAiSummary` object (with `history` omitted when there is only 1 recap).
 */
export function packAiRecaps(recaps: readonly PinnedAiSummary[]): PinnedAiSummary | null {
  if (recaps.length === 0) return null;
  const deduped: PinnedAiSummary[] = [];
  const seen = new Set<string>();
  for (const item of recaps) {
    const clean = stripRecapHistory(item);
    const key = getRecapKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(clean);
    if (deduped.length >= MAX_PUBLIC_AI_RECAPS) break;
  }
  if (deduped.length === 0) return null;
  const [head, ...rest] = deduped;
  return rest.length > 0 ? { ...head, history: rest } : head;
}
