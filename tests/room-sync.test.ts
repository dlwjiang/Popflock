import { describe, expect, it } from "vitest";
import {
  resetRateLimitsForTests,
  withPinAttemptGuard,
} from "@/lib/http";
import { encodePollOption } from "@/lib/polls";
import {
  classifySyncHttpStatus,
  computeBackoffDelayMs,
  createInitialRoomSyncState,
  parseRetryAfterMs,
  pruneDemoSlots,
  pruneOptimisticMaps,
  reduceRoomSync,
  shouldBufferIncomingSnapshot,
} from "@/lib/room-sync";
import { ApiError } from "@/lib/store";
import type { PublicSlotView } from "@/lib/types";

function makeSlot(overrides: Partial<PublicSlotView> & { id: string }): PublicSlotView {
  return {
    authorId: "author-1",
    displayName: "Alex",
    colorId: "slate",
    avatarId: null,
    content: "Hello",
    originalContent: null,
    parentId: null,
    editedAt: null,
    isPublished: true,
    contentLength: 5,
    isMasked: false,
    isMine: false,
    isHost: false,
    isAgent: false,
    isHidden: false,
    voteCount: 0,
    votedByMe: false,
    voters: [],
    recentVoteAts: [],
    createdAt: "2026-12-08T10:00:00.000Z",
    updatedAt: "2026-12-08T10:00:00.000Z",
    ...overrides,
  };
}

describe("room-sync functional state machine", () => {
  it("coalesces bursts into at most 1 in-flight fetch + 1 trailing follow-up", () => {
    let state = createInitialRoomSyncState(false);

    const first = reduceRoomSync(state, { type: "REQUEST_SYNC", nowMs: 1000 });
    expect(first.effect).toEqual({ type: "fetch" });
    expect(first.state.inFlight).toBe(true);
    state = first.state;

    // 100 rapid pushes during an in-flight GET must emit zero overlapping fetches
    for (let i = 0; i < 100; i++) {
      const next = reduceRoomSync(state, { type: "REQUEST_SYNC", nowMs: 1000 + i });
      expect(next.effect).toEqual({ type: "none" });
      expect(next.state.inFlight).toBe(true);
      expect(next.state.pendingRefresh).toBe(true);
      state = next.state;
    }

    // Settling the first fetch triggers exactly one coalesced follow-up
    const afterFirst = reduceRoomSync(state, { type: "FETCH_SUCCEEDED", nowMs: 1200 });
    expect(afterFirst.effect).toEqual({ type: "fetch" });
    expect(afterFirst.state.inFlight).toBe(true);
    expect(afterFirst.state.pendingRefresh).toBe(false);
    state = afterFirst.state;

    // Settling the follow-up returns to idle
    const afterSecond = reduceRoomSync(state, { type: "FETCH_SUCCEEDED", nowMs: 1350 });
    expect(afterSecond.effect).toEqual({ type: "none" });
    expect(afterSecond.state.inFlight).toBe(false);
    expect(afterSecond.state.health).toBe("live");
  });

  it("backs off with jitter on transient failures, honors Retry-After, and recovers cleanly", () => {
    const fixedMidRandom = () => 0.5; // jitter factor = 1.0
    let state = createInitialRoomSyncState(false);

    state = reduceRoomSync(state, { type: "REQUEST_SYNC", nowMs: 10_000 }, fixedMidRandom).state;

    const fail1 = reduceRoomSync(
      state,
      { type: "FETCH_FAILED_TRANSIENT", nowMs: 10_100 },
      fixedMidRandom
    );
    expect(fail1.state.health).toBe("reconnecting");
    expect(fail1.state.consecutiveFailures).toBe(1);
    expect(fail1.effect).toEqual({ type: "schedule_retry", delayMs: 1_500 });
    state = fail1.state;

    // Requests arriving before backoff expires schedule/wait instead of hammering server
    const premature = reduceRoomSync(
      state,
      { type: "REQUEST_SYNC", nowMs: 10_500 },
      fixedMidRandom
    );
    expect(premature.effect.type).toBe("schedule_retry");

    // 429 with Retry-After overrides shorter exponential backoff
    const retry1 = reduceRoomSync(
      state,
      { type: "RETRY_TIMER_FIRED", nowMs: 12_000 },
      fixedMidRandom
    );
    expect(retry1.effect).toEqual({ type: "fetch" });
    const fail2 = reduceRoomSync(
      retry1.state,
      { type: "FETCH_FAILED_TRANSIENT", nowMs: 12_100, retryAfterMs: 45_000 },
      fixedMidRandom
    );
    expect(fail2.effect).toEqual({ type: "schedule_retry", delayMs: 45_000 });

    // Recovery resets failure count and restores live health
    const retry2 = reduceRoomSync(
      fail2.state,
      { type: "RETRY_TIMER_FIRED", nowMs: 58_000 },
      fixedMidRandom
    );
    const recovered = reduceRoomSync(retry2.state, {
      type: "FETCH_SUCCEEDED",
      nowMs: 58_100,
    });
    expect(recovered.state.health).toBe("live");
    expect(recovered.state.consecutiveFailures).toBe(0);
    expect(recovered.state.nextAllowedAtMs).toBe(0);
  });

  it("coalesces hidden-tab pushes into a single catch-up fetch on visibility restore", () => {
    let state = createInitialRoomSyncState(true);

    const push1 = reduceRoomSync(state, { type: "REQUEST_SYNC", nowMs: 1000 });
    expect(push1.effect).toEqual({ type: "none" });
    expect(push1.state.dirtyWhileHidden).toBe(true);
    state = push1.state;

    const push2 = reduceRoomSync(state, { type: "REQUEST_SYNC", nowMs: 2000 });
    expect(push2.effect).toEqual({ type: "none" });
    state = push2.state;

    const woke = reduceRoomSync(state, {
      type: "VISIBILITY_CHANGED",
      hidden: false,
      nowMs: 60_000,
    });
    expect(woke.effect).toEqual({ type: "fetch" });
    expect(woke.state.dirtyWhileHidden).toBe(false);
    expect(woke.state.inFlight).toBe(true);
  });

  it("classifies HTTP statuses and parses Retry-After cleanly", () => {
    expect(classifySyncHttpStatus(200)).toBe("ok");
    expect(classifySyncHttpStatus(404)).toBe("not_found");
    expect(classifySyncHttpStatus(401)).toBe("pin_required");
    expect(classifySyncHttpStatus(429)).toBe("transient");
    expect(classifySyncHttpStatus(503)).toBe("transient");
    expect(classifySyncHttpStatus(0)).toBe("transient");

    expect(parseRetryAfterMs("12")).toBe(12_000);
    expect(parseRetryAfterMs("0")).toBeNull();
    expect(parseRetryAfterMs("invalid")).toBeNull();
    expect(computeBackoffDelayMs(10, null, () => 0.5)).toBe(30_000);
  });
});

describe("snapshot buffering & bounded demo window policies", () => {
  it("never buffers incoming snapshots in Flock Mode even when scrolled past 240px", () => {
    expect(
      shouldBufferIncomingSnapshot({
        bumpMutation: false,
        hasCurrentView: true,
        hasFocusedPost: false,
        flockMode: true,
        scrollY: 1200,
      })
    ).toBe(false);

    expect(
      shouldBufferIncomingSnapshot({
        bumpMutation: false,
        hasCurrentView: true,
        hasFocusedPost: false,
        flockMode: false,
        scrollY: 600,
      })
    ).toBe(true);
  });

  it("caps demo roots and replies per root while keeping poll options and dropping orphans", () => {
    const baseMs = Date.parse("2026-12-08T10:00:00.000Z");
    const slots: PublicSlotView[] = [];

    // 5 roots with ascending activity timestamps
    for (let r = 0; r < 5; r++) {
      const ts = new Date(baseMs + r * 60_000).toISOString();
      slots.push(makeSlot({ id: `root-${r}`, createdAt: ts, updatedAt: ts }));
      // Add 2 poll options + 4 replies to each root
      slots.push(
        makeSlot({
          id: `poll-${r}-a`,
          parentId: `root-${r}`,
          content: encodePollOption("Yes"),
          createdAt: ts,
          updatedAt: ts,
        })
      );
      for (let c = 0; c < 4; c++) {
        const repTs = new Date(baseMs + r * 60_000 + (c + 1) * 1_000).toISOString();
        slots.push(
          makeSlot({
            id: `rep-${r}-${c}`,
            parentId: `root-${r}`,
            content: `Reply ${c}`,
            createdAt: repTs,
            updatedAt: repTs,
          })
        );
      }
    }

    const pruned = pruneDemoSlots(slots, { maxRoots: 2, maxRepliesPerRoot: 2 });
    const keptRoots = pruned.filter((s) => !s.parentId).map((s) => s.id);
    expect(keptRoots).toEqual(["root-3", "root-4"]);

    // Poll options for kept roots stay; evicted roots' poll options and replies are dropped
    expect(pruned.some((s) => s.id === "poll-3-a")).toBe(true);
    expect(pruned.some((s) => s.id === "poll-4-a")).toBe(true);
    expect(pruned.some((s) => s.id === "poll-0-a")).toBe(false);
    expect(pruned.some((s) => s.parentId === "root-0")).toBe(false);

    // Only newest 2 replies survive per kept root
    const root4Replies = pruned
      .filter((s) => s.parentId === "root-4" && !s.id.startsWith("poll-"))
      .map((s) => s.id);
    expect(root4Replies).toEqual(["rep-4-2", "rep-4-3"]);
  });

  it("prunes obsolete optimistic ID mappings when write queue drains", () => {
    const localToServer = new Map([["pending:1", "srv-1"]]);
    const postKeys = new Map([
      ["srv-1", "pending:1"],
      ["srv-deleted", "pending:old"],
    ]);
    const active = new Set(["srv-1"]);

    pruneOptimisticMaps(localToServer, postKeys, active, true);
    expect(localToServer.size).toBe(1);
    expect(postKeys.has("srv-deleted")).toBe(false);

    pruneOptimisticMaps(localToServer, postKeys, active, false);
    expect(localToServer.size).toBe(0);
    expect(postKeys.has("srv-1")).toBe(true);
  });
});

describe("withPinAttemptGuard failure-only PIN rate limiting", () => {
  it("allows unlimited valid PIN reads without triggering 429, while blocking brute-force failures", async () => {
    resetRateLimitsForTests();
    const req = new Request("https://popflock.test/api/caches/class-room", {
      headers: { "x-forwarded-for": "203.0.113.42" },
    });

    // 40 consecutive valid PIN reads consume zero failure budget
    for (let i = 0; i < 40; i++) {
      const res = await withPinAttemptGuard(
        req,
        "class-room",
        "1234",
        async () => ({ status: "ok" as const }),
        {
          isRejectedResult: (v) => v.status !== "ok",
          limit: 3,
          windowMs: 60_000,
          enforceInTest: true,
        }
      );
      expect(res.status).toBe("ok");
    }

    // 3 failed attempts are tolerated (returning pin_required), 4th fails with 429 + retryAfterSeconds
    for (let i = 0; i < 3; i++) {
      const res = await withPinAttemptGuard(
        req,
        "class-room",
        "wrong",
        async () => ({ status: "pin_required" as const }),
        {
          isRejectedResult: (v) => v.status === "pin_required",
          limit: 3,
          windowMs: 60_000,
          enforceInTest: true,
        }
      );
      expect(res.status).toBe("pin_required");
    }

    let innerCalled = false;
    await expect(
      withPinAttemptGuard(
        req,
        "class-room",
        "wrong",
        async () => {
          innerCalled = true;
          return { status: "ok" as const };
        },
        {
          limit: 3,
          windowMs: 60_000,
          enforceInTest: true,
        }
      )
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ApiError &&
        err.status === 429 &&
        err.code === "PIN_RATE_LIMITED" &&
        typeof err.retryAfterSeconds === "number" &&
        err.retryAfterSeconds > 0
      );
    });
    expect(innerCalled).toBe(false);
    resetRateLimitsForTests();
  });
});
