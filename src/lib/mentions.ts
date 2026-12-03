import { getAuthorColor } from "./colors";
import type {
  AgentPresenceState,
  AuthorColorId,
  PublicAuthorIdentity,
  PublicSlotView,
} from "./types";

export interface MentionCandidate {
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId: string | null;
  isAgent: boolean;
  isHost: boolean;
  isMine: boolean;
  agentStatus?: AgentPresenceState;
  lastActiveMs: number;
}

export interface MentionTrigger {
  query: string;
  start: number;
  end: number;
  matches: MentionCandidate[];
}

export interface MentionSearchOptions {
  limit?: number;
  priorityAuthorIds?: ReadonlySet<string>;
}

export interface MentionTarget {
  name: string;
  colorHex: string;
  textHex: string;
  softBg: string;
  darkTextHex: string;
  darkSoftBg: string;
}

export type MentionSegment =
  | { type: "text"; text: string }
  | { type: "mention"; text: string; target: MentionTarget };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ASCII_WORD_CHAR_RE = /^[A-Za-z0-9_-]$/;
const SINGLE_ASCII_RE = /^[A-Za-z0-9]$/;

export function mentionTargetFromColorId(
  name: string,
  colorId: AuthorColorId
): MentionTarget {
  const color = getAuthorColor(colorId);
  return {
    name,
    colorHex: color.hex,
    textHex: color.text,
    softBg: color.softBg,
    darkTextHex: color.darkText,
    darkSoftBg: color.darkSoftBg,
  };
}

export function mentionTargetFromHex(
  name: string,
  colorHex: string
): MentionTarget {
  return {
    name,
    colorHex,
    textHex: `color-mix(in srgb, ${colorHex} 88%, #18181b)`,
    softBg: `color-mix(in srgb, ${colorHex} 12%, transparent)`,
    darkTextHex: `color-mix(in srgb, ${colorHex} 76%, #ffffff)`,
    darkSoftBg: `color-mix(in srgb, ${colorHex} 22%, transparent)`,
  };
}

/**
 * Collects unique mentionable participants from a room's slots and current author identity.
 */
export function buildRoomMentions(
  slots: readonly Pick<PublicSlotView, "displayName" | "colorId" | "isHidden">[],
  me?: Pick<PublicAuthorIdentity, "displayName" | "colorId"> | null
): MentionTarget[] {
  const byKey = new Map<string, MentionTarget>();

  const register = (displayName: string, colorId: AuthorColorId) => {
    const trimmed = displayName.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (byKey.has(key)) return;
    byKey.set(key, mentionTargetFromColorId(trimmed, colorId));
  };

  if (me) {
    register(me.displayName, me.colorId);
  }
  for (const slot of slots) {
    if (slot.isHidden) continue;
    register(slot.displayName, slot.colorId);
  }

  return Array.from(byKey.values());
}

export interface MentionMatchOptions {
  /** Require an explicit leading `@` before every display name (used for agent notification delivery). */
  requireAtPrefix?: boolean;
}

/**
 * Builds a single boundary-aware regex matching any participant's name (with optional leading `@`).
 * - Longest names match first so e.g. `amber-otter-2` beats `amber-otter`.
 * - ASCII word/hyphen boundaries prevent matching inside unrelated words (e.g. `fox` inside `firefox`).
 * - Single-char ASCII names (or when `requireAtPrefix: true`) require an explicit `@` prefix.
 */
export function buildMentionRegex(
  mentions: readonly MentionTarget[],
  options?: MentionMatchOptions
): RegExp | null {
  const unique = new Map<string, string>();
  for (const target of mentions) {
    const trimmed = target.name.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!unique.has(key)) unique.set(key, trimmed);
  }
  if (unique.size === 0) return null;

  const requireAt = Boolean(options?.requireAtPrefix);
  const sortedNames = Array.from(unique.values()).sort((a, b) => b.length - a.length);
  const branches = sortedNames.map((name) => {
    const escaped = escapeRegExp(name);
    const firstChar = name[0];
    const lastChar = name[name.length - 1];
    const isSingleAscii = name.length === 1 && SINGLE_ASCII_RE.test(firstChar);
    const leadBoundary =
      requireAt || ASCII_WORD_CHAR_RE.test(firstChar)
        ? "(?<![A-Za-z0-9_@-])"
        : "(?<!@)";
    const trailBoundary = ASCII_WORD_CHAR_RE.test(lastChar)
      ? "(?![A-Za-z0-9_-])"
      : "";
    const prefix = requireAt || isSingleAscii ? "@" : "@?";
    return `${leadBoundary}${prefix}${escaped}${trailBoundary}`;
  });

  return new RegExp(`(${branches.join("|")})`, "gi");
}

interface CompiledMentions {
  regex: RegExp | null;
  lookup: Map<string, MentionTarget>;
}

const mentionCache = new WeakMap<readonly MentionTarget[], CompiledMentions>();
const strictMentionCache = new WeakMap<readonly MentionTarget[], CompiledMentions>();

function getCompiledMentions(
  mentions: readonly MentionTarget[],
  options?: MentionMatchOptions
): CompiledMentions {
  const cache = options?.requireAtPrefix ? strictMentionCache : mentionCache;
  const cached = cache.get(mentions);
  if (cached) return cached;

  const lookup = new Map<string, MentionTarget>();
  for (const target of mentions) {
    const key = target.name.trim().toLowerCase();
    if (key && !lookup.has(key)) lookup.set(key, target);
  }

  const compiled: CompiledMentions = {
    regex: buildMentionRegex(mentions, options),
    lookup,
  };
  cache.set(mentions, compiled);
  return compiled;
}

/**
 * Splits a plain text string into plain runs and matched participant mentions.
 */
export function splitMentions(
  text: string,
  mentions: readonly MentionTarget[] | undefined,
  options?: MentionMatchOptions
): MentionSegment[] {
  if (!text || !mentions || mentions.length === 0) {
    return text ? [{ type: "text", text }] : [];
  }

  const { regex, lookup } = getCompiledMentions(mentions, options);
  if (!regex) return [{ type: "text", text }];

  regex.lastIndex = 0;
  const segments: MentionSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const matched = match[0];
    if (!matched) {
      regex.lastIndex++;
      continue;
    }
    const normalized = (matched.startsWith("@") ? matched.slice(1) : matched).toLowerCase();
    const target = lookup.get(normalized);
    if (!target) continue;

    if (match.index > lastIndex) {
      segments.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }
    segments.push({ type: "mention", text: matched, target });
    lastIndex = match.index + matched.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", text: text.slice(lastIndex) });
  }

  return segments;
}

/**
 * Ranks mentionable participants for the composer `@` autocomplete strip.
 * Prioritizes: exact/prefix name matches -> thread participants (`priorityAuthorIds`)
 * -> actively listening/thinking bots -> most recently active members.
 * Excludes `isMine` unless the user explicitly types a non-empty matching query.
 */
export function searchMentionCandidates(
  query: string,
  candidates: readonly MentionCandidate[],
  options?: MentionSearchOptions
): MentionCandidate[] {
  const limit = options?.limit ?? 6;
  const priorityIds = options?.priorityAuthorIds;
  const normalized = query.trim().toLowerCase();

  const seenNames = new Set<string>();
  const scored: Array<{ candidate: MentionCandidate; matchTier: number; priorityRank: number }> = [];

  for (const candidate of candidates) {
    const trimmed = candidate.displayName.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (seenNames.has(lower)) continue;

    if (candidate.isMine && normalized.length === 0) continue;

    let matchTier = 0;
    if (normalized.length === 0) {
      matchTier = 1;
    } else if (lower === normalized) {
      matchTier = 3;
    } else if (lower.startsWith(normalized)) {
      matchTier = 2;
    } else if (lower.includes(normalized)) {
      matchTier = 1;
    } else {
      continue;
    }

    seenNames.add(lower);

    let priorityRank = 0;
    if (!candidate.isMine) priorityRank += 100;
    if (priorityIds?.has(candidate.authorId)) priorityRank += 30;
    if (candidate.isAgent && candidate.agentStatus) priorityRank += 15;
    else if (candidate.isAgent) priorityRank += 5;

    scored.push({ candidate, matchTier, priorityRank });
  }

  scored.sort((a, b) => {
    if (b.matchTier !== a.matchTier) return b.matchTier - a.matchTier;
    if (b.priorityRank !== a.priorityRank) return b.priorityRank - a.priorityRank;
    return b.candidate.lastActiveMs - a.candidate.lastActiveMs;
  });

  return scored.slice(0, limit).map((item) => item.candidate);
}

/**
 * Detects an active `@query` mention token immediately before the caret (e.g. `@` or `@fo`),
 * ignoring email addresses (`a@b.com`) or mid-word `@` signs.
 */
export function findMentionTrigger(
  text: string,
  caretIndex: number,
  candidates: readonly MentionCandidate[],
  options?: MentionSearchOptions
): MentionTrigger | null {
  if (caretIndex <= 0 || caretIndex > text.length || candidates.length === 0) return null;
  const beforeCaret = text.slice(0, caretIndex);
  const match = /(?:^|[\s([{"'“‘（【])(@([^\s@]{0,32}))$/.exec(beforeCaret);
  if (!match) return null;

  const fullToken = match[1];
  const query = match[2];
  const matches = searchMentionCandidates(query, candidates, options);
  if (matches.length === 0) return null;

  return {
    query,
    start: caretIndex - fullToken.length,
    end: caretIndex,
    matches,
  };
}
