import { describe, expect, it } from "vitest";
import {
  buildBadgedFaviconDataUrl,
  collectMissedPersonalNotifications,
  collectPersonalNotifications,
  countNewRoomPosts,
  formatRoomDocumentTitle,
  MAX_PERSONAL_NOTIFICATIONS,
  mergePersonalNotifications,
  type PersonalNotification,
} from "@/lib/notifications";
import {
  applyTypingBroadcast,
  formatTypingSummary,
  isTypingBroadcastPayload,
  pruneExpiredTypingPeers,
  TYPING_PEER_TTL_MS,
  type TypingBroadcastPayload,
  type TypingPeer,
} from "@/lib/typing";
import { encodePollOption } from "@/lib/polls";
import type { PublicCacheView, PublicSlotView } from "@/lib/types";

function makeSlot(overrides: Partial<PublicSlotView> & { id: string }): PublicSlotView {
  const content = overrides.content ?? "hello";
  return {
    id: overrides.id,
    authorId: overrides.authorId ?? overrides.id,
    parentId: overrides.parentId ?? null,
    displayName: overrides.displayName ?? "fox",
    colorId: overrides.colorId ?? "emerald",
    avatarId: overrides.avatarId ?? null,
    content,
    originalContent: overrides.originalContent ?? null,
    editedAt: overrides.editedAt ?? null,
    contentLength: overrides.contentLength ?? content.length,
    isPublished: overrides.isPublished ?? true,
    isMasked: overrides.isMasked ?? false,
    isHidden: overrides.isHidden ?? false,
    isHost: overrides.isHost ?? false,
    isAgent: overrides.isAgent ?? false,
    isMine: overrides.isMine ?? false,
    voteCount: overrides.voteCount ?? 0,
    voters: overrides.voters ?? [],
    votedByMe: overrides.votedByMe ?? false,
    createdAt: overrides.createdAt ?? "2026-04-01T10:00:00.000Z",
    updatedAt: overrides.updatedAt ?? "2026-04-01T10:00:00.000Z",
  };
}

function makeView(slots: PublicSlotView[], slug = "demo-room"): PublicCacheView {
  return {
    slug,
    prompt: "Test room",
    expiresAt: "2026-04-02T10:00:00.000Z",
    isFrozen: false,
    isBlind: false,
    votingEnabled: true,
    maxVotesPerAuthor: 5,
    myVotesUsed: 0,
    hasPin: false,
    hasOwner: false,
    isHost: false,
    mySlotId: "me-anchor",
    me: {
      slotId: "me-anchor",
      displayName: "otter",
      colorId: "terracotta",
      avatarId: null,
      isHost: false,
      isAgent: false,
    },
    participantCount: 2,
    hiddenCount: 0,
    slots,
    pinnedAiSummary: null,
    aiRecaps: [],
    aiConfigured: false,
    storageMode: "local",
    createdAt: "2026-04-01T09:00:00.000Z",
    updatedAt: "2026-04-01T10:00:00.000Z",
  };
}

describe("personal notifications detection & formatting", () => {
  it("detects replies to my posts, @mentions of my name, and votes without double-counting reply+mention", () => {
    const myRoot = makeSlot({
      id: "root-1",
      authorId: "me-anchor",
      displayName: "otter",
      isMine: true,
      content: "Should we ship tonight?",
      voteCount: 0,
      voters: [],
    });
    const otherRoot = makeSlot({
      id: "root-2",
      authorId: "fox-1",
      displayName: "fox",
      content: "Separate topic",
    });

    const prev = makeView([myRoot, otherRoot]);

    const replyWithMention = makeSlot({
      id: "reply-1",
      parentId: "root-1",
      authorId: "fox-1",
      displayName: "fox",
      content: "@otter yes let's ship!",
      createdAt: "2026-04-01T10:01:00.000Z",
      updatedAt: "2026-04-01T10:01:00.000Z",
    });
    const standaloneMention = makeSlot({
      id: "post-3",
      parentId: null,
      authorId: "bot-1",
      displayName: "scout-bot",
      isAgent: true,
      content: "Looping in @otter for review",
      createdAt: "2026-04-01T10:02:00.000Z",
      updatedAt: "2026-04-01T10:02:00.000Z",
    });
    const mySelfReply = makeSlot({
      id: "reply-self",
      parentId: "root-1",
      authorId: "me-anchor",
      displayName: "otter",
      isMine: true,
      content: "@otter self note",
      createdAt: "2026-04-01T10:03:00.000Z",
      updatedAt: "2026-04-01T10:03:00.000Z",
    });
    const hiddenMention = makeSlot({
      id: "post-hidden",
      authorId: "fox-1",
      displayName: "fox",
      isHidden: true,
      content: "@otter hidden",
    });
    const pollOption = makeSlot({
      id: "poll-opt-1",
      parentId: "root-1",
      authorId: "fox-1",
      displayName: "fox",
      content: encodePollOption("Option A"),
    });
    const myRootWithVote = makeSlot({
      ...myRoot,
      voteCount: 1,
      voters: [{ authorId: "fox-1", displayName: "fox", colorId: "emerald", isAgent: false }],
    });

    const next = makeView([
      myRootWithVote,
      otherRoot,
      replyWithMention,
      standaloneMention,
      mySelfReply,
      hiddenMention,
      pollOption,
    ]);

    const events = collectPersonalNotifications(prev, next);
    expect(events.map((e) => `${e.kind}:${e.postId}:${e.actorName}`)).toEqual([
      "mention:post-3:scout-bot",
      "reply:reply-1:fox",
      "vote:root-1:fox",
    ]);
    expect(events.find((e) => e.postId === "reply-1")?.rootId).toBe("root-1");
    expect(events.find((e) => e.postId === "post-3")?.actorIsAgent).toBe(true);
  });

  it("collects missed notifications since last visit cutoff and ignores older posts", () => {
    const myRoot = makeSlot({
      id: "root-1",
      authorId: "me-anchor",
      displayName: "otter",
      isMine: true,
      createdAt: "2026-04-01T09:30:00.000Z",
    });
    const oldReply = makeSlot({
      id: "reply-old",
      parentId: "root-1",
      authorId: "fox-1",
      displayName: "fox",
      content: "Old reply",
      createdAt: "2026-04-01T09:40:00.000Z",
      updatedAt: "2026-04-01T09:40:00.000Z",
    });
    const newReply = makeSlot({
      id: "reply-new",
      parentId: "root-1",
      authorId: "fox-1",
      displayName: "fox",
      content: "Missed while away!",
      createdAt: "2026-04-01T10:15:00.000Z",
      updatedAt: "2026-04-01T10:15:00.000Z",
    });
    const view = makeView([myRoot, oldReply, newReply]);

    expect(collectMissedPersonalNotifications(view, null)).toEqual([]);
    const missed = collectMissedPersonalNotifications(view, "2026-04-01T10:00:00.000Z");
    expect(missed).toHaveLength(1);
    expect(missed[0].postId).toBe("reply-new");
    expect(missed[0].kind).toBe("reply");
  });

  it("merges notifications without duplicates and caps at MAX_PERSONAL_NOTIFICATIONS", () => {
    const makeItem = (i: number): PersonalNotification => ({
      id: `n-${i}`,
      kind: "reply",
      postId: `p-${i}`,
      rootId: "r-1",
      actorAuthorId: "fox",
      actorName: "fox",
      actorColorId: "emerald",
      actorAvatarId: null,
      actorIsAgent: false,
      snippet: `msg ${i}`,
      createdAt: "2026-04-01T10:00:00.000Z",
      read: false,
    });

    const existing = Array.from({ length: MAX_PERSONAL_NOTIFICATIONS }, (_, i) => makeItem(i));
    const incoming = [makeItem(999), makeItem(0)];
    const merged = mergePersonalNotifications(existing, incoming);

    expect(merged).toHaveLength(MAX_PERSONAL_NOTIFICATIONS);
    expect(merged[0].id).toBe("n-999");
    expect(merged.filter((item) => item.id === "n-0")).toHaveLength(1);
  });

  it("counts new non-mine posts and formats background tab title and badged favicon", () => {
    const prev = makeView([makeSlot({ id: "p-1", isMine: true })]);
    const next = makeView([
      makeSlot({ id: "p-1", isMine: true }),
      makeSlot({ id: "p-2", isMine: false }),
      makeSlot({ id: "p-3", isMine: true }),
      makeSlot({ id: "p-4", isHidden: true }),
      makeSlot({ id: "p-5", content: encodePollOption("Choice 1") }),
    ]);

    expect(countNewRoomPosts(prev, next)).toBe(1);

    expect(
      formatRoomDocumentTitle({
        slug: "tea",
        personalUnreadCount: 2,
        ambientUnreadCount: 5,
        isHidden: false,
      })
    ).toBe("/tea | Popflock");

    expect(
      formatRoomDocumentTitle({
        slug: "tea",
        personalUnreadCount: 2,
        ambientUnreadCount: 5,
        isHidden: true,
      })
    ).toBe("(2) /tea | Popflock");

    expect(
      formatRoomDocumentTitle({
        slug: "tea",
        personalUnreadCount: 0,
        ambientUnreadCount: 3,
        isHidden: true,
      })
    ).toBe("• /tea | Popflock");

    const dataUrl = buildBadgedFaviconDataUrl("#0284c7");
    expect(dataUrl.startsWith("data:image/svg+xml,")).toBe(true);
    expect(decodeURIComponent(dataUrl)).toContain("#0284c7");
  });
});

describe("ephemeral typing indicators", () => {
  const samplePayload: TypingBroadcastPayload = {
    authorId: "fox-1",
    displayName: "fox",
    colorId: "emerald",
    avatarId: null,
    parentId: "root-1",
    rootId: "root-1",
    isTyping: true,
    sentAt: 10_000,
  };

  it("validates payloads, ignores self broadcasts, expires stale peers, and clears on stop", () => {
    expect(isTypingBroadcastPayload(samplePayload)).toBe(true);
    expect(isTypingBroadcastPayload({ authorId: "", isTyping: true })).toBe(false);

    const selfIgnored = applyTypingBroadcast(new Map(), samplePayload, "fox-1", 10_000);
    expect(selfIgnored.size).toBe(0);

    const active = applyTypingBroadcast(new Map(), samplePayload, "me-1", 10_000);
    expect(active.size).toBe(1);
    expect(active.get("fox-1")?.expiresAt).toBe(10_000 + TYPING_PEER_TTL_MS);

    const stopped = applyTypingBroadcast(
      active,
      { ...samplePayload, isTyping: false },
      "me-1",
      11_000
    );
    expect(stopped.size).toBe(0);

    const pruned = pruneExpiredTypingPeers(active, 10_000 + TYPING_PEER_TTL_MS + 1);
    expect(pruned.size).toBe(0);
  });

  it("formats concise bilingual typing summaries for 1, 2, and 3+ typers", () => {
    const mkPeer = (authorId: string, displayName: string): TypingPeer => ({
      authorId,
      displayName,
      colorId: "emerald",
      avatarId: null,
      parentId: null,
      rootId: null,
      expiresAt: 99_999,
    });

    expect(formatTypingSummary([], "post", false)).toBeNull();
    expect(formatTypingSummary([mkPeer("1", "fox")], "post", false)).toBe("fox is typing…");
    expect(formatTypingSummary([mkPeer("1", "fox")], "reply", false)).toBe("fox is replying…");
    expect(formatTypingSummary([mkPeer("1", "fox")], "reply", true)).toBe("fox 正在回复…");

    expect(
      formatTypingSummary([mkPeer("1", "fox"), mkPeer("2", "otter")], "post", false)
    ).toBe("fox and otter are typing…");
    expect(
      formatTypingSummary([mkPeer("1", "fox"), mkPeer("2", "otter")], "reply", true)
    ).toBe("fox 和 otter 正在回复…");

    expect(
      formatTypingSummary(
        [mkPeer("1", "fox"), mkPeer("2", "otter"), mkPeer("3", "heron")],
        "reply",
        false
      )
    ).toBe("fox and 2 others are replying…");
  });
});
