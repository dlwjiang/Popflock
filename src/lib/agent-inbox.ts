import { safeHashEqual } from "./crypto";
import { buildRoomMentions, splitMentions } from "./mentions";
import { isPollOptionContent } from "./polls";
import { getSiteUrl } from "./site";
import type {
  AgentInboxEvent,
  AgentInboxPostSnapshot,
  AgentInboxReason,
  AgentListenMode,
  AgentListenerRecord,
  AgentPresenceState,
  SlotRecord,
} from "./types";

export const AGENT_LISTENING_WINDOW_MS = 60_000;
export const DEFAULT_THINKING_TTL_SECONDS = 30;
export const MIN_THINKING_TTL_SECONDS = 5;
export const MAX_THINKING_TTL_SECONDS = 90;
export const DEFAULT_INBOX_LIMIT = 20;
export const MAX_INBOX_LIMIT = 50;
export const MAX_INBOX_WAIT_SECONDS = 25;
export const MAX_THREAD_CONTEXT_POSTS = 12;

export function sanitizeListenMode(
  raw: unknown,
  fallback: AgentListenMode = "replies_and_mentions"
): AgentListenMode {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (raw === "replies_and_mentions" || raw === "all") return raw;
  throw new Error("INVALID_LISTEN_MODE");
}

export interface AgentPresenceDetail {
  status: AgentPresenceState | null;
  expiresAt: string | null;
}

export function resolveAgentPresenceDetail(
  listener: AgentListenerRecord | null | undefined,
  nowMs = Date.now()
): AgentPresenceDetail {
  if (!listener) return { status: null, expiresAt: null };
  if (listener.thinkingUntil) {
    const thinkingMs = Date.parse(listener.thinkingUntil);
    if (Number.isFinite(thinkingMs) && thinkingMs > nowMs) {
      return { status: "thinking", expiresAt: listener.thinkingUntil };
    }
  }
  if (listener.webhookUrl && !listener.webhookDisabledAt) {
    return { status: "listening", expiresAt: null };
  }
  if (listener.lastInboxAt) {
    const lastSeenMs = Date.parse(listener.lastInboxAt);
    if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs <= AGENT_LISTENING_WINDOW_MS) {
      return {
        status: "listening",
        expiresAt: new Date(lastSeenMs + AGENT_LISTENING_WINDOW_MS).toISOString(),
      };
    }
  }
  return { status: null, expiresAt: null };
}

export function resolveAgentPresence(
  listener: AgentListenerRecord | null | undefined,
  nowMs = Date.now()
): AgentPresenceState | null {
  return resolveAgentPresenceDetail(listener, nowMs).status;
}

export function isListenerActive(
  listener: AgentListenerRecord | null | undefined,
  nowMs = Date.now()
): boolean {
  return resolveAgentPresence(listener, nowMs) !== null;
}

export function isPublishedSlot(slot: SlotRecord): boolean {
  return (
    slot.originalContent !== null ||
    slot.content.trim().length > 0 ||
    (slot.attachments !== undefined && slot.attachments.length > 0)
  );
}

function buildAuthorAnchors(slots: readonly SlotRecord[]): Map<string, SlotRecord> {
  const anchors = new Map<string, SlotRecord>();
  for (const slot of slots) {
    const existing = anchors.get(slot.authorTokenHash);
    if (!existing || Date.parse(slot.createdAt) < Date.parse(existing.createdAt)) {
      anchors.set(slot.authorTokenHash, slot);
    }
  }
  return anchors;
}

function toPostSnapshot(
  slot: SlotRecord,
  anchors: Map<string, SlotRecord>
): AgentInboxPostSnapshot {
  const anchor = anchors.get(slot.authorTokenHash) ?? slot;
  return {
    id: slot.id,
    authorId: anchor.id,
    displayName: anchor.displayName,
    isAgent: slot.isAgent,
    isHost: slot.isHost,
    content: slot.content,
    parentId: slot.parentId,
    createdAt: slot.createdAt,
    ...(slot.attachments && slot.attachments.length > 0
      ? { attachments: slot.attachments }
      : {}),
  };
}

function compareSlotsChronologically(a: SlotRecord, b: SlotRecord): number {
  const diff = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  if (diff !== 0) return diff;
  return a.id.localeCompare(b.id);
}

export function sortVisiblePosts(slots: readonly SlotRecord[]): SlotRecord[] {
  return slots
    .filter(
      (slot) =>
        !slot.isHidden &&
        isPublishedSlot(slot) &&
        !isPollOptionContent(slot.content)
    )
    .sort(compareSlotsChronologically);
}

export function formatInboxCursor(slot: Pick<SlotRecord, "createdAt" | "id">): string {
  return `${slot.createdAt}|${slot.id}`;
}

interface ParsedCursor {
  createdAtMs: number;
  id: string | null;
}

export class InvalidInboxCursorError extends Error {
  constructor(message = "Invalid since cursor.") {
    super(message);
  }
}

function parseInboxCursor(
  rawSince: string,
  allSlots: readonly SlotRecord[]
): ParsedCursor {
  // 1. Composite cursor "<iso>|<postId>" (survives post hiding or deletion)
  const sep = rawSince.indexOf("|");
  if (sep > 0 && sep < rawSince.length - 1) {
    const isoPart = rawSince.slice(0, sep);
    const idPart = rawSince.slice(sep + 1);
    const parsedMs = Date.parse(isoPart);
    if (Number.isFinite(parsedMs) && idPart.trim().length > 0) {
      return { createdAtMs: parsedMs, id: idPart.trim() };
    }
    throw new InvalidInboxCursorError("Malformed composite since cursor.");
  }

  // 2. Plain post ID — look up in ALL slots (including hidden ones) so moderation never replays history
  const matchedSlot = allSlots.find((s) => s.id === rawSince);
  if (matchedSlot) {
    const ms = Date.parse(matchedSlot.createdAt);
    return {
      createdAtMs: Number.isFinite(ms) ? ms : 0,
      id: matchedSlot.id,
    };
  }

  // 3. Plain ISO timestamp
  const parsedMs = Date.parse(rawSince);
  if (Number.isFinite(parsedMs)) {
    return { createdAtMs: parsedMs, id: null };
  }

  throw new InvalidInboxCursorError(
    "Unrecognized since cursor. Pass nextCursor from a previous response, a valid postId, or an ISO-8601 timestamp."
  );
}

function isStrictlyAfterCursor(slot: SlotRecord, cursor: ParsedCursor): boolean {
  const slotMs = Date.parse(slot.createdAt);
  if (slotMs > cursor.createdAtMs) return true;
  if (slotMs < cursor.createdAtMs) return false;
  if (cursor.id === null) return false;
  return slot.id.localeCompare(cursor.id) > 0;
}

function buildThreadContext(
  targetPost: SlotRecord,
  visiblePosts: readonly SlotRecord[],
  slotById: Map<string, SlotRecord>,
  anchors: Map<string, SlotRecord>
): AgentInboxPostSnapshot[] {
  // Walk up parentId chain to find thread root
  let root: SlotRecord = targetPost;
  const visited = new Set<string>([targetPost.id]);
  while (root.parentId) {
    const parent = slotById.get(root.parentId);
    if (!parent || visited.has(parent.id)) break;
    visited.add(parent.id);
    root = parent;
  }

  // Collect all visible posts belonging to this thread root up to and including targetPost
  const rootId = root.id;
  const threadPosts: SlotRecord[] = [];
  const belongsToRoot = (slot: SlotRecord): boolean => {
    let curr: SlotRecord | undefined = slot;
    const seen = new Set<string>();
    while (curr) {
      if (curr.id === rootId) return true;
      if (!curr.parentId || seen.has(curr.id)) return false;
      seen.add(curr.id);
      curr = slotById.get(curr.parentId);
    }
    return false;
  };

  for (const candidate of visiblePosts) {
    if (belongsToRoot(candidate)) {
      threadPosts.push(candidate);
    }
    if (candidate.id === targetPost.id) break;
  }

  // Keep root + most recent posts if the thread is long
  const trimmed =
    threadPosts.length <= MAX_THREAD_CONTEXT_POSTS
      ? threadPosts
      : [
          threadPosts[0],
          ...threadPosts.slice(-(MAX_THREAD_CONTEXT_POSTS - 1)),
        ];

  return trimmed.map((slot) => toPostSnapshot(slot, anchors));
}

function isAutomatedSlot(
  slot: SlotRecord,
  automatedAuthorHashes?: ReadonlySet<string>
): boolean {
  return slot.isAgent || Boolean(automatedAuthorHashes?.has(slot.authorTokenHash));
}

export function countTrailingAgentChainDepth(
  post: SlotRecord,
  slotById: Map<string, SlotRecord>,
  automatedAuthorHashes?: ReadonlySet<string>
): number {
  let depth = 0;
  let curr: SlotRecord | undefined = post;
  const visited = new Set<string>();
  while (curr && isAutomatedSlot(curr, automatedAuthorHashes) && !visited.has(curr.id)) {
    visited.add(curr.id);
    depth += 1;
    curr = curr.parentId ? slotById.get(curr.parentId) : undefined;
  }
  return depth;
}

/**
 * Counts consecutive trailing automated posts at the tail of the room (up to and including `post`)
 * with no intervening human post. Stops top-level `@mention`, `mode=all`, and human-anchor ping-pong loops.
 */
export function countTrailingAutomatedRoomStreak(
  post: SlotRecord,
  visiblePosts: readonly SlotRecord[],
  automatedAuthorHashes?: ReadonlySet<string>
): number {
  if (!isAutomatedSlot(post, automatedAuthorHashes)) return 0;
  const idx = visiblePosts.findIndex((s) => s.id === post.id);
  if (idx < 0) {
    // Post not yet in array; treat it as appended at the end
    let streak = 1;
    for (let i = visiblePosts.length - 1; i >= 0; i--) {
      if (!isAutomatedSlot(visiblePosts[i], automatedAuthorHashes)) break;
      streak += 1;
    }
    return streak;
  }
  let streak = 0;
  for (let i = idx; i >= 0; i--) {
    if (!isAutomatedSlot(visiblePosts[i], automatedAuthorHashes)) break;
    streak += 1;
  }
  return streak;
}

function resolveAddressReason(
  post: SlotRecord,
  targetAuthorHash: string,
  targetDisplayName: string,
  slotById: Map<string, SlotRecord>,
  roomMentions: ReturnType<typeof buildRoomMentions>,
  listenMode: AgentListenMode
): AgentInboxReason | null {
  if (safeHashEqual(post.authorTokenHash, targetAuthorHash)) {
    return null;
  }

  if (post.parentId) {
    const parent = slotById.get(post.parentId);
    if (parent && safeHashEqual(parent.authorTokenHash, targetAuthorHash)) {
      return "reply";
    }
  }

  const targetLower = targetDisplayName.trim().toLowerCase();
  if (targetLower && post.content.trim()) {
    // Delivery requires explicit `@DisplayName` syntax so ordinary prose never wakes bots.
    const segments = splitMentions(post.content, roomMentions, {
      requireAtPrefix: true,
    });
    for (const seg of segments) {
      if (
        seg.type === "mention" &&
        seg.target.name.trim().toLowerCase() === targetLower
      ) {
        return "mention";
      }
    }
  }

  if (listenMode === "all") {
    return "room_post";
  }

  return null;
}

export function buildReplyEndpoint(slug: string, origin?: string): string {
  const canonicalOrigin = (origin ?? getSiteUrl()).replace(/\/+$/, "");
  return `${canonicalOrigin}/api/caches/${slug}/posts`;
}

export interface CollectInboxOptions {
  listenMode: AgentListenMode;
  since?: string | null;
  limit?: number;
  origin?: string;
  isBlind?: boolean;
}

export interface CollectInboxResult {
  events: AgentInboxEvent[];
  nextCursor: string | null;
  hasMore: boolean;
}

export function collectInboxEvents(
  slug: string,
  allSlots: readonly SlotRecord[],
  targetAuthorHash: string,
  targetDisplayName: string,
  options: CollectInboxOptions
): CollectInboxResult {
  const since = options.since?.trim() || null;
  // Blind rooms hide other participants' content until revealed.
  if (options.isBlind) {
    if (since) {
      parseInboxCursor(since, allSlots);
    }
    return { events: [], nextCursor: since, hasMore: false };
  }

  const visiblePosts = sortVisiblePosts(allSlots);
  const anchors = buildAuthorAnchors(allSlots);
  const slotById = new Map(visiblePosts.map((s) => [s.id, s]));
  const roomMentions = buildRoomMentions(
    allSlots.map((slot) => {
      const anchor = anchors.get(slot.authorTokenHash) ?? slot;
      return {
        displayName: anchor.displayName,
        colorId: slot.colorId,
        isHidden: slot.isHidden,
      };
    })
  );

  const rawLimit = options.limit ?? DEFAULT_INBOX_LIMIT;
  const limit = Math.max(1, Math.min(MAX_INBOX_LIMIT, Math.floor(rawLimit)));

  const parsedCursor = since ? parseInboxCursor(since, allSlots) : null;
  let startIndex = 0;
  if (parsedCursor) {
    startIndex = visiblePosts.findIndex((s) => isStrictlyAfterCursor(s, parsedCursor));
    if (startIndex < 0) startIndex = visiblePosts.length;
  }

  const replyEndpoint = buildReplyEndpoint(slug, options.origin);
  const events: AgentInboxEvent[] = [];
  let hasMore = false;

  for (let i = startIndex; i < visiblePosts.length; i++) {
    const post = visiblePosts[i];
    const reason = resolveAddressReason(
      post,
      targetAuthorHash,
      targetDisplayName,
      slotById,
      roomMentions,
      options.listenMode
    );
    if (!reason) continue;

    if (events.length >= limit) {
      hasMore = true;
      break;
    }

    const parentSlot = post.parentId ? slotById.get(post.parentId) ?? null : null;
    events.push({
      id: post.id,
      event: reason,
      slug,
      createdAt: post.createdAt,
      post: toPostSnapshot(post, anchors),
      parentPost: parentSlot ? toPostSnapshot(parentSlot, anchors) : null,
      threadContext: buildThreadContext(post, visiblePosts, slotById, anchors),
      replyEndpoint,
    });
  }

  const latestVisibleCursor =
    visiblePosts.length > 0
      ? formatInboxCursor(visiblePosts[visiblePosts.length - 1])
      : since;
  const nextCursor =
    hasMore && events.length > 0
      ? formatInboxCursor(events[events.length - 1])
      : latestVisibleCursor ?? null;

  return { events, nextCursor, hasMore };
}

export interface AddressedWebhookTarget {
  listener: AgentListenerRecord;
  event: AgentInboxEvent;
}

const REASON_PRIORITY: Record<AgentInboxReason, number> = {
  reply: 0,
  mention: 1,
  room_post: 2,
};

export function findAddressedWebhookTargets(
  slug: string,
  newPost: SlotRecord,
  allSlots: readonly SlotRecord[],
  listeners: readonly AgentListenerRecord[],
  origin?: string,
  isBlind?: boolean
): AddressedWebhookTarget[] {
  if (
    isBlind ||
    newPost.isHidden ||
    !isPublishedSlot(newPost) ||
    isPollOptionContent(newPost.content)
  ) {
    return [];
  }

  const activeWebhookListeners = listeners.filter(
    (l) => Boolean(l.webhookUrl) && !l.webhookDisabledAt
  );
  if (activeWebhookListeners.length === 0) return [];

  const visiblePosts = sortVisiblePosts(allSlots);
  const anchors = buildAuthorAnchors(allSlots);
  const slotById = new Map(visiblePosts.map((s) => [s.id, s]));
  if (!slotById.has(newPost.id)) {
    slotById.set(newPost.id, newPost);
    visiblePosts.push(newPost);
  }

  const roomMentions = buildRoomMentions(
    allSlots.map((slot) => {
      const anchor = anchors.get(slot.authorTokenHash) ?? slot;
      return {
        displayName: anchor.displayName,
        colorId: slot.colorId,
        isHidden: slot.isHidden,
      };
    })
  );

  const replyEndpoint = buildReplyEndpoint(slug, origin);
  const postSnapshot = toPostSnapshot(newPost, anchors);
  const parentSlot = newPost.parentId ? slotById.get(newPost.parentId) ?? null : null;
  const parentSnapshot = parentSlot ? toPostSnapshot(parentSlot, anchors) : null;
  let cachedThreadContext: AgentInboxPostSnapshot[] | null = null;

  const targets: AddressedWebhookTarget[] = [];
  for (const listener of activeWebhookListeners) {
    const anchor = anchors.get(listener.authorTokenHash);
    if (!anchor) continue;

    const reason = resolveAddressReason(
      newPost,
      listener.authorTokenHash,
      anchor.displayName,
      slotById,
      roomMentions,
      listener.listenMode
    );
    if (!reason) continue;

    if (!cachedThreadContext) {
      cachedThreadContext = buildThreadContext(newPost, visiblePosts, slotById, anchors);
    }

    targets.push({
      listener,
      event: {
        id: newPost.id,
        event: reason,
        slug,
        createdAt: newPost.createdAt,
        post: postSnapshot,
        parentPost: parentSnapshot,
        threadContext: cachedThreadContext,
        replyEndpoint,
      },
    });
  }

  // Direct replies & @mentions always take priority over passive `mode="all"` listeners
  targets.sort((a, b) => REASON_PRIORITY[a.event.event] - REASON_PRIORITY[b.event.event]);

  return targets;
}
