import { describe, expect, it } from "vitest";
import {
  buildFlockPulseItems,
  computeFlockThreadMetrics,
  diffFlockActivity,
  rankFlockThreads,
  resolveFlockPaceParams,
  type FlockThreadInput,
} from "@/lib/flock-mode";
import type { PublicSlotView, PublicVoter } from "@/lib/types";

const BASE_MS = Date.parse("2026-12-07T12:00:00.000Z");

function isoAgo(minutesAgo: number): string {
  return new Date(BASE_MS - minutesAgo * 60_000).toISOString();
}

function makeSlot(overrides: Partial<PublicSlotView> & { id: string }): PublicSlotView {
  return {
    id: overrides.id,
    authorId: overrides.authorId ?? `author-${overrides.id}`,
    displayName: overrides.displayName ?? `User ${overrides.id}`,
    colorId: overrides.colorId ?? "terracotta",
    avatarId: overrides.avatarId ?? "otter",
    content: overrides.content ?? `Post ${overrides.id}`,
    originalContent: null,
    parentId: overrides.parentId ?? null,
    editedAt: overrides.editedAt ?? null,
    isPublished: true,
    contentLength: (overrides.content ?? `Post ${overrides.id}`).length,
    isMasked: false,
    isMine: false,
    isHost: false,
    isAgent: overrides.isAgent ?? false,
    isHidden: false,
    voteCount: overrides.voteCount ?? 0,
    votedByMe: overrides.votedByMe ?? false,
    voters: overrides.voters ?? [],
    recentVoteAts: overrides.recentVoteAts,
    createdAt: overrides.createdAt ?? isoAgo(5),
    updatedAt: overrides.updatedAt ?? overrides.createdAt ?? isoAgo(5),
  };
}

function makeVoter(idx: number, minsAgo: number): PublicVoter {
  return {
    authorId: `voter-${idx}`,
    displayName: `Voter ${idx}`,
    colorId: "cobalt",
    avatarId: "fox",
    isAgent: false,
    votedAt: isoAgo(minsAgo),
  };
}

describe("Flock Mode dual-timescale decay, staying power & revival", () => {
  it("stretches staying-power half-life for super popular posts so they outlast quiet newer posts", () => {
    const params = resolveFlockPaceParams([], "normal", BASE_MS);

    // 90-minute-old super popular post (20 likes + 3 replies, last activity 40m ago)
    const popularVoters = Array.from({ length: 8 }, (_, i) => makeVoter(i, 40 + i * 5));
    const popularVoteAts = Array.from({ length: 20 }, (_, i) => isoAgo(40 + i * 2));
    const popularOld: FlockThreadInput = {
      root: makeSlot({
        id: "popular-old",
        createdAt: isoAgo(90),
        voteCount: 20,
        voters: popularVoters,
        recentVoteAts: popularVoteAts,
      }),
      pollOptions: [],
      replies: [
        makeSlot({ id: "pr1", parentId: "popular-old", authorId: "u-a", createdAt: isoAgo(70) }),
        makeSlot({ id: "pr2", parentId: "popular-old", authorId: "u-b", createdAt: isoAgo(55) }),
        makeSlot({ id: "pr3", parentId: "popular-old", authorId: "u-c", createdAt: isoAgo(40) }),
      ],
    };

    // Quiet 55-minute-old post with 1 like
    const quietOld: FlockThreadInput = {
      root: makeSlot({
        id: "quiet-old",
        createdAt: isoAgo(55),
        voteCount: 1,
        voters: [makeVoter(99, 50)],
        recentVoteAts: [isoAgo(50)],
      }),
      pollOptions: [],
      replies: [],
    };

    const popM = computeFlockThreadMetrics(popularOld, BASE_MS, params);
    const quietM = computeFlockThreadMetrics(quietOld, BASE_MS, params);

    expect(popM.tauStayMin).toBeGreaterThan(quietM.tauStayMin * 1.8);
    expect(popM.stayingPower).toBeGreaterThan(quietM.stayingPower * 2);
    expect(popM.energy).toBeGreaterThan(quietM.energy);
    expect(quietM.state).toBe("ember");
    expect(popM.state).not.toBe("ember");
  });

  it("revives an old settled post immediately when fresh replies & likes arrive", () => {
    const params = resolveFlockPaceParams([], "normal", BASE_MS);

    const revivedThread: FlockThreadInput = {
      root: makeSlot({
        id: "old-revived",
        createdAt: isoAgo(110),
        voteCount: 4,
        voters: [makeVoter(1, 1), makeVoter(2, 2), makeVoter(3, 100)],
        recentVoteAts: [isoAgo(1), isoAgo(2), isoAgo(100), isoAgo(102)],
      }),
      pollOptions: [],
      replies: [
        makeSlot({ id: "rr1", parentId: "old-revived", authorId: "u-1", createdAt: isoAgo(95) }),
        makeSlot({ id: "rr2", parentId: "old-revived", authorId: "u-2", createdAt: isoAgo(2) }),
        makeSlot({ id: "rr3", parentId: "old-revived", authorId: "u-3", createdAt: isoAgo(1) }),
      ],
    };

    const metrics = computeFlockThreadMetrics(revivedThread, BASE_MS, params);
    expect(metrics.isRevived).toBe(true);
    expect(metrics.state).toBe("revived");
    expect(metrics.heat).toBeGreaterThan(4);
  });

  it("applies diminishing returns to solo self-reply spam compared to diverse community replies", () => {
    const params = resolveFlockPaceParams([], "normal", BASE_MS);

    const spamThread: FlockThreadInput = {
      root: makeSlot({ id: "spam", authorId: "spammer", createdAt: isoAgo(5) }),
      pollOptions: [],
      replies: [
        makeSlot({ id: "s1", parentId: "spam", authorId: "spammer", createdAt: isoAgo(3) }),
        makeSlot({ id: "s2", parentId: "spam", authorId: "spammer", createdAt: isoAgo(2) }),
        makeSlot({ id: "s3", parentId: "spam", authorId: "spammer", createdAt: isoAgo(1) }),
      ],
    };

    const communityThread: FlockThreadInput = {
      root: makeSlot({ id: "comm", authorId: "host", createdAt: isoAgo(5) }),
      pollOptions: [],
      replies: [
        makeSlot({ id: "c1", parentId: "comm", authorId: "alice", createdAt: isoAgo(3) }),
        makeSlot({ id: "c2", parentId: "comm", authorId: "bob", createdAt: isoAgo(2) }),
        makeSlot({ id: "c3", parentId: "comm", authorId: "cara", createdAt: isoAgo(1) }),
      ],
    };

    const spamM = computeFlockThreadMetrics(spamThread, BASE_MS, params);
    const commM = computeFlockThreadMetrics(communityThread, BASE_MS, params);

    expect(commM.energy).toBeGreaterThan(spamM.energy * 2);
  });

  it("auto-scales decay pace to room activity tempo and respects hysteresis", () => {
    const rapidThreads: FlockThreadInput[] = Array.from({ length: 6 }, (_, i) => ({
      root: makeSlot({ id: `fast-${i}`, createdAt: isoAgo((6 - i) * 1.5) }),
      pollOptions: [],
      replies: [],
    }));
    const slowThreads: FlockThreadInput[] = Array.from({ length: 6 }, (_, i) => ({
      root: makeSlot({ id: `slow-${i}`, createdAt: isoAgo((6 - i) * 40) }),
      pollOptions: [],
      replies: [],
    }));

    const rapidParams = resolveFlockPaceParams(rapidThreads, "auto", BASE_MS);
    const slowParams = resolveFlockPaceParams(slowThreads, "auto", BASE_MS);
    expect(rapidParams.tauFastMin).toBeLessThan(slowParams.tauFastMin);

    // Hysteresis preserves prior order when two threads are nearly tied
    const tA: FlockThreadInput = {
      root: makeSlot({ id: "a", createdAt: isoAgo(5.2) }),
      pollOptions: [],
      replies: [],
    };
    const tB: FlockThreadInput = {
      root: makeSlot({ id: "b", createdAt: isoAgo(5.0) }),
      pollOptions: [],
      replies: [],
    };
    const { ranked } = rankFlockThreads([tA, tB], BASE_MS, "normal", ["a", "b"], 0.1);
    expect(ranked.map((r) => r.thread.root.id)).toEqual(["a", "b"]);
  });

  it("diffs live likes and comments onto the correct root thread for visual effects", () => {
    const root = makeSlot({ id: "root-1", createdAt: isoAgo(10), voteCount: 2 });
    const existingReply = makeSlot({
      id: "reply-1",
      parentId: "root-1",
      createdAt: isoAgo(5),
      voteCount: 0,
    });

    const nextRoot = makeSlot({
      ...root,
      voteCount: 4,
      voters: [makeVoter(1, 0), makeVoter(2, 0)],
    });
    const newReply = makeSlot({
      id: "reply-2",
      parentId: "reply-1",
      authorId: "bot-1",
      displayName: "compass-bot",
      isAgent: true,
      colorId: "teal",
      createdAt: isoAgo(0),
      content: "Verified!",
    });

    const bursts = diffFlockActivity([root, existingReply], [nextRoot, existingReply, newReply]);
    expect(bursts).toHaveLength(2);

    const likeBurst = bursts.find((b) => b.kind === "like");
    const commentBurst = bursts.find((b) => b.kind === "comment");
    expect(likeBurst?.threadRootId).toBe("root-1");
    expect(likeBurst?.count).toBe(2);
    expect(commentBurst?.threadRootId).toBe("root-1");
    expect(commentBurst?.isAgent).toBe(true);
  });

  it("builds a newest-first Live Pulse stream including likes, replies, and posts", () => {
    const thread: FlockThreadInput = {
      root: makeSlot({
        id: "r1",
        createdAt: isoAgo(20),
        voteCount: 1,
        voters: [makeVoter(1, 1)],
        recentVoteAts: [isoAgo(1)],
      }),
      pollOptions: [],
      replies: [
        makeSlot({ id: "c1", parentId: "r1", authorId: "u2", createdAt: isoAgo(3), content: "Great point" }),
      ],
    };
    const { ranked } = rankFlockThreads([thread], BASE_MS, "normal");
    const pulse = buildFlockPulseItems(ranked, BASE_MS);
    expect(pulse[0].kind).toBe("like");
    expect(pulse[1].kind).toBe("reply");
    expect(pulse[2].kind).toBe("post");
  });
});
