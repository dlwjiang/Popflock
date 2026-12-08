import { isPollOptionContent } from "./polls";
import type { PublicSlotView } from "./types";

/**
 * Functional Core for long-running Popflock room synchronization, resilience,
 * snapshot policies, and bounded state windows.
 *
 * All transitions here are pure functions over immutable values so concurrency,
 * backoff, visibility coalescing, and eviction invariants are enforced by
 * construction and directly unit-testable without DOM or network mocks.
 */

export type RoomConnectionHealth = "live" | "reconnecting";

export interface RoomSyncState {
  readonly inFlight: boolean;
  readonly pendingRefresh: boolean;
  readonly dirtyWhileHidden: boolean;
  readonly isHidden: boolean;
  readonly consecutiveFailures: number;
  readonly nextAllowedAtMs: number;
  readonly health: RoomConnectionHealth;
}

export type RoomSyncEvent =
  | { readonly type: "REQUEST_SYNC"; readonly nowMs: number; readonly force?: boolean }
  | { readonly type: "FETCH_SUCCEEDED"; readonly nowMs: number }
  | {
      readonly type: "FETCH_FAILED_TRANSIENT";
      readonly nowMs: number;
      readonly retryAfterMs?: number | null;
    }
  | { readonly type: "FETCH_FAILED_TERMINAL" }
  | { readonly type: "VISIBILITY_CHANGED"; readonly hidden: boolean; readonly nowMs: number }
  | { readonly type: "RETRY_TIMER_FIRED"; readonly nowMs: number };

export type RoomSyncEffect =
  | { readonly type: "none" }
  | { readonly type: "fetch" }
  | { readonly type: "schedule_retry"; readonly delayMs: number };

export interface RoomSyncTransition {
  readonly state: RoomSyncState;
  readonly effect: RoomSyncEffect;
}

export const INITIAL_ROOM_SYNC_STATE: RoomSyncState = Object.freeze({
  inFlight: false,
  pendingRefresh: false,
  dirtyWhileHidden: false,
  isHidden: false,
  consecutiveFailures: 0,
  nextAllowedAtMs: 0,
  health: "live",
});

export function createInitialRoomSyncState(isHidden = false): RoomSyncState {
  return {
    ...INITIAL_ROOM_SYNC_STATE,
    isHidden,
  };
}

/**
 * Computes capped exponential backoff with symmetric jitter, honoring any
 * server-supplied Retry-After floor.
 */
export function computeBackoffDelayMs(
  consecutiveFailures: number,
  retryAfterMs?: number | null,
  random: () => number = Math.random
): number {
  const attempt = Math.max(1, Math.floor(consecutiveFailures));
  const baseMs = Math.min(30_000, 1_500 * Math.pow(2, attempt - 1));
  const jitterFactor = 0.75 + Math.max(0, Math.min(1, random())) * 0.5; // 0.75x .. 1.25x
  const jitteredMs = Math.round(baseMs * jitterFactor);
  const serverFloor =
    typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs) && retryAfterMs > 0
      ? Math.min(120_000, Math.max(500, Math.round(retryAfterMs)))
      : 0;
  return Math.max(jitteredMs, serverFloor);
}

/**
 * Pure Mealy state machine enforcing:
 * 1. At most one sync GET in flight at any time (no overlapping fetch starvation).
 * 2. Arbitrary burst invalidations collapse into a single coalesced follow-up fetch.
 * 3. Hidden tabs accumulate a single dirty flag instead of churning fetches.
 * 4. Transient failures enter jittered exponential backoff without killing the room.
 */
export function reduceRoomSync(
  state: RoomSyncState,
  event: RoomSyncEvent,
  random: () => number = Math.random
): RoomSyncTransition {
  switch (event.type) {
    case "REQUEST_SYNC": {
      if (state.isHidden && !event.force) {
        return {
          state: state.dirtyWhileHidden ? state : { ...state, dirtyWhileHidden: true },
          effect: { type: "none" },
        };
      }

      if (state.inFlight) {
        return {
          state: state.pendingRefresh ? state : { ...state, pendingRefresh: true },
          effect: { type: "none" },
        };
      }

      if (!event.force && event.nowMs < state.nextAllowedAtMs) {
        return {
          state: state.pendingRefresh ? state : { ...state, pendingRefresh: true },
          effect: {
            type: "schedule_retry",
            delayMs: Math.max(50, state.nextAllowedAtMs - event.nowMs),
          },
        };
      }

      return {
        state: {
          ...state,
          inFlight: true,
          pendingRefresh: false,
          dirtyWhileHidden: false,
        },
        effect: { type: "fetch" },
      };
    }

    case "FETCH_SUCCEEDED": {
      const recovered: RoomSyncState = {
        ...state,
        inFlight: false,
        consecutiveFailures: 0,
        nextAllowedAtMs: 0,
        health: "live",
      };

      if (recovered.pendingRefresh) {
        if (recovered.isHidden) {
          return {
            state: {
              ...recovered,
              pendingRefresh: false,
              dirtyWhileHidden: true,
            },
            effect: { type: "none" },
          };
        }
        return {
          state: {
            ...recovered,
            inFlight: true,
            pendingRefresh: false,
            dirtyWhileHidden: false,
          },
          effect: { type: "fetch" },
        };
      }

      return { state: recovered, effect: { type: "none" } };
    }

    case "FETCH_FAILED_TRANSIENT": {
      const nextFailures = state.consecutiveFailures + 1;
      const delayMs = computeBackoffDelayMs(nextFailures, event.retryAfterMs, random);
      const nextAllowedAtMs = event.nowMs + delayMs;
      const nextState: RoomSyncState = {
        ...state,
        inFlight: false,
        pendingRefresh: false,
        consecutiveFailures: nextFailures,
        nextAllowedAtMs,
        health: "reconnecting",
        dirtyWhileHidden: state.isHidden ? true : state.dirtyWhileHidden,
      };

      if (state.isHidden) {
        return { state: nextState, effect: { type: "none" } };
      }

      return {
        state: nextState,
        effect: { type: "schedule_retry", delayMs },
      };
    }

    case "FETCH_FAILED_TERMINAL": {
      return {
        state: {
          ...state,
          inFlight: false,
          pendingRefresh: false,
          dirtyWhileHidden: false,
          consecutiveFailures: 0,
          nextAllowedAtMs: 0,
          health: "live",
        },
        effect: { type: "none" },
      };
    }

    case "VISIBILITY_CHANGED": {
      if (event.hidden) {
        return {
          state: state.isHidden ? state : { ...state, isHidden: true },
          effect: { type: "none" },
        };
      }

      const woke: RoomSyncState = { ...state, isHidden: false };
      if (woke.inFlight) {
        return { state: woke, effect: { type: "none" } };
      }

      const needsCatchUp =
        woke.dirtyWhileHidden || woke.pendingRefresh || woke.health === "reconnecting";
      if (!needsCatchUp) {
        return { state: woke, effect: { type: "none" } };
      }

      if (event.nowMs < woke.nextAllowedAtMs) {
        return {
          state: { ...woke, pendingRefresh: true, dirtyWhileHidden: false },
          effect: {
            type: "schedule_retry",
            delayMs: Math.max(50, woke.nextAllowedAtMs - event.nowMs),
          },
        };
      }

      return {
        state: {
          ...woke,
          inFlight: true,
          pendingRefresh: false,
          dirtyWhileHidden: false,
        },
        effect: { type: "fetch" },
      };
    }

    case "RETRY_TIMER_FIRED": {
      if (state.isHidden) {
        return {
          state: { ...state, dirtyWhileHidden: true },
          effect: { type: "none" },
        };
      }
      if (state.inFlight) {
        return {
          state: { ...state, pendingRefresh: true },
          effect: { type: "none" },
        };
      }
      if (event.nowMs < state.nextAllowedAtMs) {
        return {
          state,
          effect: {
            type: "schedule_retry",
            delayMs: Math.max(50, state.nextAllowedAtMs - event.nowMs),
          },
        };
      }
      return {
        state: {
          ...state,
          inFlight: true,
          pendingRefresh: false,
          dirtyWhileHidden: false,
        },
        effect: { type: "fetch" },
      };
    }
  }
}

export type SyncHttpOutcome = "ok" | "not_found" | "pin_required" | "transient" | "terminal_error";

export function classifySyncHttpStatus(status: number): SyncHttpOutcome {
  if (status >= 200 && status < 300) return "ok";
  if (status === 404) return "not_found";
  if (status === 401) return "pin_required";
  if (status === 429 || status === 408 || status >= 500 || status === 0) return "transient";
  return "terminal_error";
}

export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds <= 0) return null;
    return Math.min(120_000, Math.max(500, Math.round(seconds * 1_000)));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    const diff = parsedDate - nowMs;
    if (diff <= 0) return null;
    return Math.min(120_000, Math.max(500, Math.round(diff)));
  }

  return null;
}

/**
 * Pure snapshot buffering policy.
 * Flock Mode never buffers incoming snapshots (it has no standard-feed "apply buffered posts" bar,
 * so buffering would silently freeze a scrolled projector display).
 */
export function shouldBufferIncomingSnapshot(input: {
  bumpMutation: boolean;
  hasCurrentView: boolean;
  hasFocusedPost: boolean;
  flockMode: boolean;
  scrollY: number;
}): boolean {
  if (input.bumpMutation) return false;
  if (!input.hasCurrentView) return false;
  if (input.hasFocusedPost) return false;
  if (input.flockMode) return false;
  return input.scrollY > 240;
}

/**
 * Wraps fetch with a strict AbortController deadline so a hung TCP socket
 * can never stall the room sync loop or serialize-wedge the optimistic write queue.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number
): Promise<Response> {
  if (timeoutMs <= 0 || typeof AbortController === "undefined") {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const externalSignal = init?.signal;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

export interface DemoSlotWindowLimits {
  readonly maxRoots: number;
  readonly maxRepliesPerRoot: number;
}

export const DEFAULT_DEMO_WINDOW_LIMITS: DemoSlotWindowLimits = Object.freeze({
  maxRoots: 48,
  maxRepliesPerRoot: 24,
});

function parseSlotTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Pure immutable bounding window for the continuous Flock Demo simulator.
 * Keeps at most `maxRoots` most recently active threads (preserving all poll options
 * of kept threads) and at most `maxRepliesPerRoot` newest replies per thread,
 * dropping orphans cleanly so memory and ranking cost remain O(1) over 24h+.
 */
export function pruneDemoSlots(
  slots: readonly PublicSlotView[],
  limits: DemoSlotWindowLimits = DEFAULT_DEMO_WINDOW_LIMITS
): PublicSlotView[] {
  const maxRoots = Math.max(1, limits.maxRoots);
  const maxRepliesPerRoot = Math.max(0, limits.maxRepliesPerRoot);

  const roots: PublicSlotView[] = [];
  const childrenByRoot = new Map<string, PublicSlotView[]>();

  for (const slot of slots) {
    if (!slot.parentId) {
      roots.push(slot);
    } else {
      const list = childrenByRoot.get(slot.parentId);
      if (list) list.push(slot);
      else childrenByRoot.set(slot.parentId, [slot]);
    }
  }

  let keptRootIds: Set<string>;
  if (roots.length <= maxRoots) {
    keptRootIds = new Set(roots.map((r) => r.id));
  } else {
    const scoredRoots = roots.map((root) => {
      let latestMs = Math.max(parseSlotTimeMs(root.createdAt), parseSlotTimeMs(root.updatedAt));
      const children = childrenByRoot.get(root.id);
      if (children) {
        for (const child of children) {
          const childMs = Math.max(
            parseSlotTimeMs(child.createdAt),
            parseSlotTimeMs(child.updatedAt)
          );
          if (childMs > latestMs) latestMs = childMs;
        }
      }
      return { id: root.id, latestMs };
    });

    scoredRoots.sort((a, b) => b.latestMs - a.latestMs);
    keptRootIds = new Set(scoredRoots.slice(0, maxRoots).map((entry) => entry.id));
  }

  // Determine which reply IDs survive per kept root (poll options always stay with their root)
  const keptReplyIds = new Set<string>();
  for (const rootId of keptRootIds) {
    const children = childrenByRoot.get(rootId);
    if (!children || children.length === 0) continue;

    const replies: PublicSlotView[] = [];
    for (const child of children) {
      if (!isPollOptionContent(child.content)) {
        replies.push(child);
      }
    }

    if (replies.length <= maxRepliesPerRoot) {
      for (const r of replies) keptReplyIds.add(r.id);
    } else {
      const newest = [...replies]
        .sort((a, b) => parseSlotTimeMs(b.createdAt) - parseSlotTimeMs(a.createdAt))
        .slice(0, maxRepliesPerRoot);
      for (const r of newest) keptReplyIds.add(r.id);
    }
  }

  let prunedAny = false;
  const result: PublicSlotView[] = [];
  for (const slot of slots) {
    if (!slot.parentId) {
      if (keptRootIds.has(slot.id)) {
        result.push(slot);
      } else {
        prunedAny = true;
      }
    } else if (!keptRootIds.has(slot.parentId)) {
      prunedAny = true;
    } else if (isPollOptionContent(slot.content) || keptReplyIds.has(slot.id)) {
      result.push(slot);
    } else {
      prunedAny = true;
    }
  }

  return prunedAny ? result : (slots as PublicSlotView[]);
}

/**
 * Prunes obsolete optimistic ID mappings once no queued writes remain,
 * preventing unbounded Map growth over 24h+ sessions.
 */
export function pruneOptimisticMaps(
  localToServer: Map<string, string>,
  postKeys: Map<string, string>,
  activeSlotIds: ReadonlySet<string>,
  hasPendingWrites: boolean
): void {
  if (!hasPendingWrites) {
    localToServer.clear();
  }
  for (const serverId of postKeys.keys()) {
    if (!activeSlotIds.has(serverId)) {
      postKeys.delete(serverId);
    }
  }
}
