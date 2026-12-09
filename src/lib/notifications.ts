import { buildMentionRegex } from "./mentions";
import { decodePollOption, isPollOptionContent } from "./polls";
import { formatSlugShort } from "./words";
import type {
  AuthorColorId,
  PublicAuthorIdentity,
  PublicCacheView,
  PublicSlotView,
} from "./types";

export type PersonalNotificationKind = "reply" | "mention" | "vote";

export interface PersonalNotification {
  id: string;
  kind: PersonalNotificationKind;
  postId: string;
  rootId: string;
  actorAuthorId: string;
  actorName: string;
  actorColorId: AuthorColorId;
  actorAvatarId: string | null;
  actorIsAgent: boolean;
  snippet: string;
  createdAt: string;
  read: boolean;
}

export const MAX_PERSONAL_NOTIFICATIONS = 40;

function cleanSnippet(raw: string, maxLen = 90): string {
  const decoded = isPollOptionContent(raw) ? decodePollOption(raw) : raw;
  const compact = decoded.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLen) return compact;
  return `${compact.slice(0, maxLen - 1).trimEnd()}…`;
}

function buildRootMap(slots: readonly PublicSlotView[]): Map<string, string> {
  const byId = new Map<string, PublicSlotView>();
  for (const slot of slots) {
    byId.set(slot.id, slot);
  }
  const rootById = new Map<string, string>();
  for (const start of slots) {
    const visited = new Set<string>();
    let curr: PublicSlotView | undefined = start;
    while (curr && curr.parentId && !visited.has(curr.id)) {
      visited.add(curr.id);
      const parent = byId.get(curr.parentId);
      if (!parent) break;
      curr = parent;
    }
    rootById.set(start.id, curr?.id ?? start.id);
  }
  return rootById;
}

function slotMentionsMe(
  slot: PublicSlotView,
  myMentionRegex: RegExp | null
): boolean {
  if (!myMentionRegex || slot.isMasked || !slot.content) return false;
  myMentionRegex.lastIndex = 0;
  return myMentionRegex.test(slot.content);
}

function buildMyMentionRegex(
  me: Pick<PublicAuthorIdentity, "displayName" | "colorId"> | null
): RegExp | null {
  const name = me?.displayName?.trim();
  if (!name) return null;
  return buildMentionRegex(
    [
      {
        name,
        colorHex: "",
        textHex: "",
        softBg: "",
        darkTextHex: "",
        darkSoftBg: "",
      },
    ],
    { requireAtPrefix: true }
  );
}

/**
 * Compares two room snapshots and extracts newly arrived personal notifications
 * (replies to my posts, `@mentions` of my name, and new likes/votes on my posts/polls).
 */
export function collectPersonalNotifications(
  prev: PublicCacheView | null,
  next: PublicCacheView
): PersonalNotification[] {
  if (!prev || prev.slug !== next.slug || !next.me) return [];

  const prevById = new Map(prev.slots.map((s) => [s.id, s]));
  const nextById = new Map(next.slots.map((s) => [s.id, s]));
  const rootById = buildRootMap(next.slots);
  const myMentionRegex = buildMyMentionRegex(next.me);
  const myAuthorId = next.me.slotId;
  const collected: PersonalNotification[] = [];

  for (const slot of next.slots) {
    if (!slot.isPublished || slot.isHidden) continue;

    const prevSlot = prevById.get(slot.id);
    const isBrandNewSlot = !prevSlot || !prevSlot.isPublished;

    // 1. Replies to my posts & @mentions of my name
    if (isBrandNewSlot && !slot.isMine && !isPollOptionContent(slot.content)) {
      const parent = slot.parentId ? nextById.get(slot.parentId) : undefined;
      const isDirectReplyToMe = Boolean(parent && parent.isMine);
      const isMentionOfMe = !isDirectReplyToMe && slotMentionsMe(slot, myMentionRegex);

      if (isDirectReplyToMe || isMentionOfMe) {
        const kind: PersonalNotificationKind = isDirectReplyToMe ? "reply" : "mention";
        const snippet = slot.isMasked
          ? ""
          : cleanSnippet(slot.content) ||
            (slot.attachments?.length ? `[${slot.attachments.length} image]` : "");
        collected.push({
          id: `${kind}:${slot.id}`,
          kind,
          postId: slot.id,
          rootId: rootById.get(slot.id) ?? slot.id,
          actorAuthorId: slot.authorId ?? slot.id,
          actorName: slot.displayName,
          actorColorId: slot.colorId,
          actorAvatarId: slot.avatarId ?? null,
          actorIsAgent: slot.isAgent,
          snippet,
          createdAt: slot.createdAt,
          read: false,
        });
      }
    }

    // 2. New likes or poll votes on my posts/poll options
    if (slot.isMine && prevSlot && slot.voteCount > prevSlot.voteCount) {
      const prevVoterIds = new Set((prevSlot.voters ?? []).map((v) => v.authorId));
      const newVoters = (slot.voters ?? []).filter(
        (voter) => voter.authorId !== myAuthorId && !prevVoterIds.has(voter.authorId)
      );

      for (const voter of newVoters) {
        const targetPostId = isPollOptionContent(slot.content) && slot.parentId
          ? slot.parentId
          : slot.id;
        collected.push({
          id: `vote:${slot.id}:${voter.authorId}`,
          kind: "vote",
          postId: targetPostId,
          rootId: rootById.get(targetPostId) ?? targetPostId,
          actorAuthorId: voter.authorId,
          actorName: voter.displayName,
          actorColorId: voter.colorId,
          actorAvatarId: voter.avatarId ?? null,
          actorIsAgent: voter.isAgent,
          snippet: cleanSnippet(slot.content),
          createdAt: next.updatedAt || new Date().toISOString(),
          read: false,
        });
      }
    }
  }

  return collected.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/**
 * Extracts missed replies and `@mentions` created after `sinceIso` on initial room load,
 * so returning visitors immediately see what happened while they were away.
 */
export function collectMissedPersonalNotifications(
  view: PublicCacheView,
  sinceIso: string | null
): PersonalNotification[] {
  if (!view.me || !sinceIso) return [];
  const cutoffMs = Date.parse(sinceIso);
  if (!Number.isFinite(cutoffMs)) return [];

  const byId = new Map(view.slots.map((s) => [s.id, s]));
  const rootById = buildRootMap(view.slots);
  const myMentionRegex = buildMyMentionRegex(view.me);
  const missed: PersonalNotification[] = [];

  for (const slot of view.slots) {
    if (!slot.isPublished || slot.isHidden || slot.isMine) continue;
    if (isPollOptionContent(slot.content)) continue;
    const createdMs = Date.parse(slot.createdAt);
    if (!Number.isFinite(createdMs) || createdMs <= cutoffMs) continue;

    const parent = slot.parentId ? byId.get(slot.parentId) : undefined;
    const isDirectReplyToMe = Boolean(parent && parent.isMine);
    const isMentionOfMe = !isDirectReplyToMe && slotMentionsMe(slot, myMentionRegex);

    if (!isDirectReplyToMe && !isMentionOfMe) continue;

    const kind: PersonalNotificationKind = isDirectReplyToMe ? "reply" : "mention";
    missed.push({
      id: `${kind}:${slot.id}`,
      kind,
      postId: slot.id,
      rootId: rootById.get(slot.id) ?? slot.id,
      actorAuthorId: slot.authorId ?? slot.id,
      actorName: slot.displayName,
      actorColorId: slot.colorId,
      actorAvatarId: slot.avatarId ?? null,
      actorIsAgent: slot.isAgent,
      snippet: slot.isMasked ? "" : cleanSnippet(slot.content),
      createdAt: slot.createdAt,
      read: false,
    });
  }

  return missed
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_PERSONAL_NOTIFICATIONS);
}

/**
 * Merges incoming notifications ahead of existing ones, deduplicating by `id`.
 */
export function mergePersonalNotifications(
  existing: readonly PersonalNotification[],
  incoming: readonly PersonalNotification[]
): PersonalNotification[] {
  if (incoming.length === 0) return [...existing];
  const seen = new Set<string>();
  const merged: PersonalNotification[] = [];

  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }
  for (const item of existing) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }

  return merged.slice(0, MAX_PERSONAL_NOTIFICATIONS);
}

/**
 * Counts how many brand-new non-mine posts appeared between two snapshots.
 */
export function countNewRoomPosts(
  prev: PublicCacheView | null,
  next: PublicCacheView
): number {
  if (!prev || prev.slug !== next.slug) return 0;
  const prevPublishedIds = new Set(
    prev.slots.filter((s) => s.isPublished).map((s) => s.id)
  );
  let count = 0;
  for (const slot of next.slots) {
    if (!slot.isPublished || slot.isHidden || slot.isMine) continue;
    if (isPollOptionContent(slot.content)) continue;
    if (!prevPublishedIds.has(slot.id)) count += 1;
  }
  return count;
}

/**
 * Formats the browser tab title with subtle ambient/personal unread signals.
 */
export function formatRoomDocumentTitle(params: {
  slug: string;
  personalUnreadCount: number;
  ambientUnreadCount: number;
  isHidden: boolean;
}): string {
  const base = `/${formatSlugShort(params.slug)} | Popflock`;
  if (!params.isHidden) return base;
  if (params.personalUnreadCount > 0) {
    return `(${params.personalUnreadCount}) ${base}`;
  }
  if (params.ambientUnreadCount > 0) {
    return `• ${base}`;
  }
  return base;
}

/**
 * Builds an inline SVG data URI favicon with a crisp unread badge dot so background tabs
 * signal replies or activity without changing the resting icon when caught up.
 */
export function buildBadgedFaviconDataUrl(dotColor: string): string {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
    '<rect width="32" height="32" rx="8" fill="#18181b"/>',
    '<path d="M9.5 19.5c2.2-5.4 6.1-8.8 11.4-9.5-1.1 3.7-1.1 7.1.3 10.2-3.7-1.2-7.5-1.4-11.7-.7z" fill="#faf9f6"/>',
    `<circle cx="25" cy="7" r="6" fill="${dotColor}" stroke="#faf9f6" stroke-width="2"/>`,
    "</svg>",
  ].join("");
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
