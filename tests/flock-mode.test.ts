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
    isMine: overrides.isMine ?? false,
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

  it("emits poll bursts instead of like bursts when poll options receive votes", () => {
    const root = makeSlot({ id: "root-1", createdAt: isoAgo(10), voteCount: 0 });
    const pollOpt = makeSlot({
      id: "poll-1",
      parentId: "root-1",
      createdAt: isoAgo(10),
      content: "[[poll-option]] Option A",
      voteCount: 0,
    });
    const nextPollOpt = makeSlot({
      ...pollOpt,
      voteCount: 1,
      voters: [makeVoter(1, 0)],
    });

    const bursts = diffFlockActivity([root, pollOpt], [root, nextPollOpt]);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].kind).toBe("poll");
    expect(bursts[0].threadRootId).toBe("root-1");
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

  it("enforces deterministic transitive hysteresis with stronger 18% Hero inertia", () => {
    // 3 threads whose energies step cleanly: A < B < C
    // When ordered [A, B, C], B is ~10% above A (beats 8% normal margin, NOT 18% hero margin)
    const tA: FlockThreadInput = {
      root: makeSlot({ id: "a", createdAt: isoAgo(12) }),
      pollOptions: [],
      replies: [],
    };
    const tB: FlockThreadInput = {
      root: makeSlot({ id: "b", createdAt: isoAgo(9) }),
      pollOptions: [],
      replies: [],
    };
    const tC: FlockThreadInput = {
      root: makeSlot({
        id: "c",
        createdAt: isoAgo(1),
        voteCount: 4,
        voters: [makeVoter(1, 0.5), makeVoter(2, 0.5), makeVoter(3, 0.5), makeVoter(4, 0.5)],
        recentVoteAts: [isoAgo(0.5), isoAgo(0.5), isoAgo(0.5), isoAgo(0.5)],
      }),
      pollOptions: [],
      replies: [],
    };

    // B alone is ~12% higher than A -> Hero A stays #1 under 18% hero hysteresis
    const holdHero = rankFlockThreads([tA, tB], BASE_MS, "normal", ["a", "b"], 0.08, 0.18);
    expect(holdHero.ranked.map((r) => r.thread.root.id)).toEqual(["a", "b"]);

    // Order is independent of input array permutation (no TimSort comparator-cycle sensitivity)
    const perm1 = rankFlockThreads([tA, tB, tC], BASE_MS, "normal", ["a", "b", "c"], 0.08, 0.18);
    const perm2 = rankFlockThreads([tC, tB, tA], BASE_MS, "normal", ["a", "b", "c"], 0.08, 0.18);
    expect(perm1.ranked.map((r) => r.thread.root.id)).toEqual(
      perm2.ranked.map((r) => r.thread.root.id)
    );
    // Strong challenger C easily beats 18% Hero margin and takes #1
    expect(perm1.ranked[0].thread.root.id).toBe("c");
  });

  it("handles large overflow vote counts in O(1) without over-counting across slots", () => {
    const params = resolveFlockPaceParams([], "normal", BASE_MS);
    const viralThread: FlockThreadInput = {
      root: makeSlot({
        id: "viral",
        createdAt: isoAgo(30),
        voteCount: 4000,
        voters: [makeVoter(1, 5), makeVoter(2, 6)],
        recentVoteAts: [isoAgo(5), isoAgo(6)],
      }),
      pollOptions: [],
      replies: [
        makeSlot({
          id: "vr1",
          parentId: "viral",
          authorId: "u-r1",
          createdAt: isoAgo(20),
          voteCount: 1000,
          voters: [makeVoter(3, 10)],
          recentVoteAts: [isoAgo(10)],
        }),
      ],
    };

    const metrics = computeFlockThreadMetrics(viralThread, BASE_MS, params);
    expect(metrics.totalLikes).toBe(5000);
    // Max single-slot overflow is 3998; total overflow is 4997 -> 65% = 3248 < 3998, so max-slot wins cleanly
    expect(metrics.uniqueAuthorsCount).toBeGreaterThanOrEqual(4000);
    expect(metrics.uniqueAuthorsCount).toBeLessThan(4100);
    expect(Number.isFinite(metrics.energy)).toBe(true);
  });

  it("adds a gentle typing heat boost without forging lastActivityMs or idleAgeMin", () => {
    const params = resolveFlockPaceParams([], "normal", BASE_MS);
    const idleThread: FlockThreadInput = {
      root: makeSlot({ id: "idle-post", createdAt: isoAgo(40) }),
      pollOptions: [],
      replies: [],
      liveTypingCount: 0,
    };
    const typingThread: FlockThreadInput = {
      ...idleThread,
      liveTypingCount: 2,
    };

    const baseM = computeFlockThreadMetrics(idleThread, BASE_MS, params);
    const typingM = computeFlockThreadMetrics(typingThread, BASE_MS, params);

    expect(typingM.lastActivityMs).toBe(baseM.lastActivityMs);
    expect(typingM.idleAgeMin).toBeCloseTo(baseM.idleAgeMin, 6);
    expect(typingM.heat).toBeGreaterThan(baseM.heat);
    // Boost is capped at 1.2 * breadth (for 1 author, breadth ≈ 1.152 -> delta <= 1.45)
    expect(typingM.heat - baseM.heat).toBeLessThan(1.5);
  });

  it("samples poll option vote timestamps when computing auto-pace", () => {
    const pollActiveThread: FlockThreadInput = {
      root: makeSlot({ id: "poll-root", createdAt: isoAgo(120) }),
      pollOptions: [
        makeSlot({
          id: "po-1",
          parentId: "poll-root",
          content: "[[poll-option]] Yes",
          createdAt: isoAgo(120),
          voteCount: 6,
          recentVoteAts: [isoAgo(0.5), isoAgo(1.0), isoAgo(1.5), isoAgo(2.0), isoAgo(2.5), isoAgo(3.0)],
        }),
      ],
      replies: [],
    };
    const params = resolveFlockPaceParams([pollActiveThread], "auto", BASE_MS);
    // 0.5m median gap -> 3.2 * 0.5 = 1.6 -> clamped to 6m (fast live pace, not 18m default)
    expect(params.tauFastMin).toBe(6);
  });

  it("coalesces rapid like bursts in the Live Pulse rail so replies stay visible", () => {
    const manyVoters = Array.from({ length: 12 }, (_, i) => makeVoter(i + 1, 0.1 * (i + 1)));
    const thread: FlockThreadInput = {
      root: makeSlot({
        id: "burst-root",
        createdAt: isoAgo(15),
        voteCount: 12,
        voters: manyVoters,
        recentVoteAts: manyVoters.map((v) => v.votedAt!),
      }),
      pollOptions: [],
      replies: [
        makeSlot({
          id: "r-keep",
          parentId: "burst-root",
          authorId: "commenter",
          createdAt: isoAgo(4),
          content: "Important reply",
        }),
      ],
    };

    const { ranked, params } = rankFlockThreads([thread], BASE_MS, "normal");
    const pulse = buildFlockPulseItems(ranked, BASE_MS, 5, params);

    const likeItems = pulse.filter((item) => item.kind === "like");
    expect(likeItems).toHaveLength(1);
    expect(likeItems[0].actorCount).toBe(12);
    expect(pulse.some((item) => item.kind === "reply" && item.slotId === "r-keep")).toBe(true);
  });

  it("marks reply likes with targetIsRoot=false and suppresses optimistic-to-server duplicate bursts", () => {
    const root = makeSlot({ id: "root-1", createdAt: isoAgo(10), voteCount: 1 });
    const reply = makeSlot({
      id: "reply-1",
      parentId: "root-1",
      createdAt: isoAgo(5),
      voteCount: 0,
    });
    const nextReply = makeSlot({
      ...reply,
      voteCount: 1,
      voters: [makeVoter(7, 0)],
    });

    const likeBursts = diffFlockActivity([root, reply], [root, nextReply]);
    expect(likeBursts).toHaveLength(1);
    expect(likeBursts[0].kind).toBe("like");
    expect(likeBursts[0].targetIsRoot).toBe(false);
    expect(likeBursts[0].slotId).toBe("reply-1");

    // Optimistic local post replaced by confirmed server slot should NOT emit a second burst
    const optimisticReply = makeSlot({
      id: "pending:1",
      parentId: "root-1",
      content: "Hello flock!",
      isMine: true,
      createdAt: isoAgo(0),
    });
    const confirmedReply = makeSlot({
      id: "srv-reply-99",
      parentId: "root-1",
      content: "Hello flock!",
      isMine: true,
      createdAt: isoAgo(0),
    });
    const reconcileBursts = diffFlockActivity(
      [root, optimisticReply],
      [root, confirmedReply]
    );
    expect(reconcileBursts).toHaveLength(0);
  });
});
