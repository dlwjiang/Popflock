import { decodePollOption, isPollOptionContent } from "./polls";
import type { AuthorColorId, PublicSlotView, PublicVoter } from "./types";

export type FlockPace = "auto" | "live" | "normal" | "slow";

export type FlockThreadState = "revived" | "surging" | "steady" | "cooling" | "ember";

export interface FlockThreadInput {
  root: PublicSlotView;
  pollOptions: PublicSlotView[];
  replies: PublicSlotView[];
  /** Number of peers currently typing or agents actively thinking in this thread. */
  liveTypingCount?: number;
}

export interface FlockPaceParams {
  pace: FlockPace;
  /** Half-life in minutes for fast impulse heat H(t). */
  tauFastMin: number;
  /** Base half-life in minutes for slow staying power S(t) before popularity stretching. */
  tauBaseMin: number;
  /** Logarithmic half-life stretch factor for cumulative engagement mass. */
  alpha: number;
  /** Weight of slow staying power S(t) relative to fast heat H(t). */
  beta: number;
}

export interface FlockParticipantRef {
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId?: string | null;
  isAgent: boolean;
}

export interface FlockThreadMetrics {
  energy: number;
  heat: number;
  stayingPower: number;
  rawMass: number;
  /** Effective half-life in minutes stretched by cumulative engagement. */
  tauStayMin: number;
  postAgeMin: number;
  idleAgeMin: number;
  lastActivityMs: number;
  state: FlockThreadState;
  isRevived: boolean;
  totalLikes: number;
  totalPollVotes: number;
  replyCount: number;
  uniqueAuthorsCount: number;
  recentParticipants: FlockParticipantRef[];
}

export interface RankedFlockThread<T extends FlockThreadInput = FlockThreadInput> {
  thread: T;
  metrics: FlockThreadMetrics;
}

export type FlockPulseKind = "post" | "reply" | "like" | "poll" | "revived" | "edit";

export interface FlockPulseItem {
  id: string;
  kind: FlockPulseKind;
  threadRootId: string;
  slotId: string;
  timestampMs: number;
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId?: string | null;
  isAgent: boolean;
  snippet: string;
  /** Number of distinct actors coalesced into this burst item (> 1 when merged). */
  actorCount?: number;
}

export interface FlockActivityBurst {
  threadRootId: string;
  slotId?: string;
  targetIsRoot?: boolean;
  kind: "like" | "comment" | "post" | "poll";
  count: number;
  colorId: AuthorColorId;
  authorId?: string;
  displayName?: string;
  avatarId?: string | null;
  isAgent: boolean;
}

const FIXED_PACE_PARAMS: Record<Exclude<FlockPace, "auto">, Omit<FlockPaceParams, "pace">> = {
  live: { tauFastMin: 8, tauBaseMin: 10, alpha: 1.45, beta: 0.55 },
  normal: { tauFastMin: 18, tauBaseMin: 22, alpha: 1.55, beta: 0.55 },
  slow: { tauFastMin: 60, tauBaseMin: 75, alpha: 1.65, beta: 0.6 },
};

const EVENT_WEIGHTS = {
  create: 3.0,
  reply: 2.5,
  selfReply: 0.55,
  like: 1.0,
  poll: 0.8,
  edit: 0.65,
} as const;

const MS_PER_MIN = 60_000;

function safeTimeMs(iso: string | null | undefined, fallback: number): number {
  if (!iso) return fallback;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getSlotVoteTimestamps(slot: PublicSlotView, fallbackMs: number): number[] {
  const fromRecent = slot.recentVoteAts;
  if (fromRecent && fromRecent.length > 0) {
    return fromRecent
      .map((iso) => safeTimeMs(iso, fallbackMs))
      .filter((ms) => Number.isFinite(ms));
  }
  const fromVoters = (slot.voters ?? [])
    .map((v) => (v.votedAt ? safeTimeMs(v.votedAt, fallbackMs) : null))
    .filter((ms): ms is number => ms !== null);
  if (fromVoters.length > 0) return fromVoters;
  // Legacy fallback if vote timestamps aren't present on an older cached payload
  if (slot.voteCount > 0) {
    const count = Math.min(slot.voteCount, 12);
    const createdMs = safeTimeMs(slot.createdAt, fallbackMs);
    return Array.from({ length: count }, () => createdMs);
  }
  return [];
}

/**
 * Estimates room pace automatically from median inter-event gaps so a frantic
 * 30-minute live meetup decays quickly while a multi-day async room stays calm.
 */
export function resolveFlockPaceParams(
  threads: readonly FlockThreadInput[],
  pace: FlockPace,
  nowMs: number
): FlockPaceParams {
  if (pace !== "auto") {
    return { pace, ...FIXED_PACE_PARAMS[pace] };
  }

  // Maintain only the 28 most recent timestamps in O(N) time and O(1) memory,
  // avoiding full-history array allocation and O(N log N) sorting on busy 24h rooms.
  const WINDOW_SIZE = 28;
  const recent: number[] = []; // kept ascending so recent[0] is the smallest kept timestamp
  let totalCount = 0;

  const observeTimestamp = (ts: number) => {
    totalCount += 1;
    if (recent.length < WINDOW_SIZE) {
      let lo = 0;
      let hi = recent.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (recent[mid] <= ts) lo = mid + 1;
        else hi = mid;
      }
      recent.splice(lo, 0, ts);
      return;
    }
    if (ts <= recent[0]) return;
    let lo = 1;
    let hi = recent.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (recent[mid] <= ts) lo = mid + 1;
      else hi = mid;
    }
    recent.splice(lo, 0, ts);
    recent.shift();
  };

  for (const thread of threads) {
    observeTimestamp(safeTimeMs(thread.root.createdAt, nowMs));
    for (const reply of thread.replies) {
      observeTimestamp(safeTimeMs(reply.createdAt, nowMs));
    }
    const rootVotes = getSlotVoteTimestamps(thread.root, nowMs);
    for (let i = 0; i < Math.min(rootVotes.length, 6); i++) {
      observeTimestamp(rootVotes[i]);
    }
    for (const opt of thread.pollOptions) {
      const pollVotes = getSlotVoteTimestamps(opt, nowMs);
      for (let i = 0; i < Math.min(pollVotes.length, 6); i++) {
        observeTimestamp(pollVotes[i]);
      }
    }
  }

  if (totalCount < 4) {
    return { pace: "auto", ...FIXED_PACE_PARAMS.normal };
  }

  const gapsMin: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    const gap = (recent[i] - recent[i - 1]) / MS_PER_MIN;
    if (gap > 0.05) gapsMin.push(gap);
  }

  if (gapsMin.length === 0) {
    return { pace: "auto", ...FIXED_PACE_PARAMS.live };
  }

  gapsMin.sort((a, b) => a - b);
  const medianGap = gapsMin[Math.floor(gapsMin.length / 2)];
  // Scale tauFast ~ 3.2x median gap, clamped between 6m (very live) and 90m (async)
  const tauFastMin = Math.max(6, Math.min(90, Math.round(medianGap * 3.2)));
  const tauBaseMin = Math.round(tauFastMin * 1.25);

  return {
    pace: "auto",
    tauFastMin,
    tauBaseMin,
    alpha: 1.55,
    beta: 0.55,
  };
}

interface InternalEvent {
  timestampMs: number;
  baseWeight: number;
  authorKey: string;
}

/**
 * Computes Dual-Timescale Heat H(t) + Popularity-Stretched Staying Power S(t).
 *
 * - Fast Heat H(t): Hawkes-style sum of exponentially decayed event impulses measured
 *   from each event's own timestamp (so old posts revive immediately on fresh likes/replies).
 * - Staying Power S(t): Cumulative engagement mass M stretches the half-life
 *   tau_stay(M) = tau_base * (1 + alpha * ln(1 + M)) so popular posts linger gracefully.
 */
export function computeFlockThreadMetrics(
  thread: FlockThreadInput,
  nowMs: number,
  params: FlockPaceParams
): FlockThreadMetrics {
  const rootCreatedMs = safeTimeMs(thread.root.createdAt, nowMs);
  const rootAuthorKey = thread.root.authorId ?? thread.root.id;

  const events: InternalEvent[] = [
    {
      timestampMs: rootCreatedMs,
      baseWeight: EVENT_WEIGHTS.create,
      authorKey: rootAuthorKey,
    },
  ];

  // Track most recent participants for card avatar cluster (newest-first)
  const participantTimeline: Array<{ timestampMs: number; ref: FlockParticipantRef }> = [
    {
      timestampMs: rootCreatedMs,
      ref: {
        authorId: rootAuthorKey,
        displayName: thread.root.displayName,
        colorId: thread.root.colorId,
        avatarId: thread.root.avatarId ?? null,
        isAgent: thread.root.isAgent,
      },
    },
  ];

  const uniqueAuthors = new Set<string>([rootAuthorKey]);

  // Redline edit on root
  if (thread.root.editedAt) {
    const editMs = safeTimeMs(thread.root.editedAt, rootCreatedMs);
    if (editMs > rootCreatedMs + 15_000) {
      events.push({
        timestampMs: editMs,
        baseWeight: EVENT_WEIGHTS.edit,
        authorKey: rootAuthorKey,
      });
    }
  }

  // Helper to ingest votes on any slot (root, reply, or poll option)
  let totalLikes = 0;
  let totalPollVotes = 0;
  let overflowMass = 0;
  let overflowMaxSlot = 0;
  let overflowTotal = 0;

  const ingestVotesForSlot = (slot: PublicSlotView, isPoll: boolean) => {
    const count = Math.max(0, slot.voteCount);
    if (isPoll) totalPollVotes += count;
    else totalLikes += count;
    if (count === 0) return;

    const weight = isPoll ? EVENT_WEIGHTS.poll : EVENT_WEIGHTS.like;
    const slotCreatedMs = safeTimeMs(slot.createdAt, rootCreatedMs);
    const voterList: readonly PublicVoter[] = slot.voters ?? [];
    const timestamps = getSlotVoteTimestamps(slot, slotCreatedMs);

    // Pair known voters (newest-first) with timestamps; synthesize distinct anonymous keys for older votes
    const knownCount = Math.max(timestamps.length, voterList.length);
    for (let i = 0; i < knownCount; i++) {
      const voter = voterList[i];
      const ts = timestamps[i] ?? (voter?.votedAt ? safeTimeMs(voter.votedAt, slotCreatedMs) : slotCreatedMs);
      const authorKey = voter ? voter.authorId : `voter:${slot.id}:${i}`;
      events.push({ timestampMs: ts, baseWeight: weight, authorKey });
      uniqueAuthors.add(authorKey);
      if (voter) {
        participantTimeline.push({
          timestampMs: ts,
          ref: {
            authorId: voter.authorId,
            displayName: voter.displayName,
            colorId: voter.colorId,
            avatarId: voter.avatarId ?? null,
            isAgent: voter.isAgent,
          },
        });
      }
    }

    // Overflow older votes beyond the capped recentVoteAts list still contribute cumulative staying-power mass
    // Track overflow counts in O(1) without allocating synthetic strings per overflow vote.
    const overflowCount = Math.max(0, count - knownCount);
    if (overflowCount > 0) {
      overflowMass += overflowCount * weight;
      overflowMaxSlot = Math.max(overflowMaxSlot, overflowCount);
      overflowTotal += overflowCount;
    }
  };

  ingestVotesForSlot(thread.root, false);

  for (const opt of thread.pollOptions) {
    ingestVotesForSlot(opt, true);
  }

  let agentThinkingInThread = false;
  if (thread.root.agentStatus === "thinking") {
    agentThinkingInThread = true;
  }

  for (const reply of thread.replies) {
    const replyMs = safeTimeMs(reply.createdAt, rootCreatedMs);
    const replyAuthorKey = reply.authorId ?? reply.id;
    uniqueAuthors.add(replyAuthorKey);

    const isSelfReply = replyAuthorKey === rootAuthorKey;
    events.push({
      timestampMs: replyMs,
      baseWeight: isSelfReply ? EVENT_WEIGHTS.selfReply : EVENT_WEIGHTS.reply,
      authorKey: replyAuthorKey,
    });

    participantTimeline.push({
      timestampMs: replyMs,
      ref: {
        authorId: replyAuthorKey,
        displayName: reply.displayName,
        colorId: reply.colorId,
        avatarId: reply.avatarId ?? null,
        isAgent: reply.isAgent,
      },
    });

    if (reply.agentStatus === "thinking") {
      agentThinkingInThread = true;
    }

    ingestVotesForSlot(reply, false);
  }

  // Process chronologically so per-author diminishing returns are deterministic
  events.sort((a, b) => a.timestampMs - b.timestampMs);

  const perAuthorSeen = new Map<string, number>();
  let heat = 0;
  let rawMass = overflowMass;
  let lastActivityMs = rootCreatedMs;
  let recentImpulse = 0;
  let olderMass = overflowMass;

  for (const ev of events) {
    const ageMin = Math.max(0, (nowMs - ev.timestampMs) / MS_PER_MIN);
    if (ev.timestampMs > lastActivityMs) lastActivityMs = ev.timestampMs;

    const seen = (perAuthorSeen.get(ev.authorKey) ?? 0) + 1;
    perAuthorSeen.set(ev.authorKey, seen);
    const dampedWeight = ev.baseWeight / Math.sqrt(seen);

    rawMass += dampedWeight;
    const decayFast = Math.pow(2, -ageMin / params.tauFastMin);
    heat += dampedWeight * decayFast;

    if (ageMin <= params.tauFastMin * 0.85) {
      recentImpulse += dampedWeight;
    }
    if (ageMin >= params.tauFastMin * 1.6) {
      olderMass += dampedWeight;
    }
  }

  // Live typing / agent thinking boost (gentle heat nudge only — does not forge committed lastActivityMs)
  const liveSignals = (thread.liveTypingCount ?? 0) + (agentThinkingInThread ? 1 : 0);
  if (liveSignals > 0) {
    heat += Math.min(1.2, liveSignals * 0.75);
  }

  // Breadth multiplier rewards genuine multi-voice flocking over solo monologues
  const estimatedOverflowAuthors =
    overflowTotal > 0 ? Math.max(overflowMaxSlot, Math.round(overflowTotal * 0.65)) : 0;
  const effectiveUniqueAuthorsCount = uniqueAuthors.size + estimatedOverflowAuthors;
  const breadth = 1 + 0.22 * Math.log(1 + effectiveUniqueAuthorsCount);
  heat *= breadth;

  // Popularity-stretched staying power half-life:
  // Only community engagement beyond the initial post stretches tauStay,
  // so quiet posts decay at tauBase while super popular posts linger much longer.
  const engagementMass = Math.max(0, rawMass - EVENT_WEIGHTS.create);
  const tauStayMin = params.tauBaseMin * (1 + params.alpha * Math.log(1 + engagementMass));
  const idleAgeMin = Math.max(0, (nowMs - lastActivityMs) / MS_PER_MIN);
  const stayingPower =
    Math.log(1 + rawMass) * breadth * Math.pow(2, -idleAgeMin / tauStayMin);

  const energy = heat + params.beta * stayingPower;
  const postAgeMin = Math.max(0, (nowMs - rootCreatedMs) / MS_PER_MIN);

  const isRevived =
    postAgeMin > params.tauFastMin * 2.0 &&
    recentImpulse >= 1.8 &&
    olderMass > 0;

  let state: FlockThreadState = "cooling";
  if (isRevived && heat >= 2.1) {
    state = "revived";
  } else if (heat >= 3.6) {
    state = "surging";
  } else if (stayingPower >= 1.75 || energy >= 2.5) {
    state = "steady";
  } else if (energy < 1.3) {
    state = "ember";
  }

  // Deduplicate newest-first participants for avatar flocking cluster
  participantTimeline.sort((a, b) => b.timestampMs - a.timestampMs);
  const recentParticipants: FlockParticipantRef[] = [];
  const seenRefs = new Set<string>();
  for (const entry of participantTimeline) {
    if (seenRefs.has(entry.ref.authorId)) continue;
    seenRefs.add(entry.ref.authorId);
    recentParticipants.push(entry.ref);
    if (recentParticipants.length >= 5) break;
  }

  return {
    energy,
    heat,
    stayingPower,
    rawMass,
    tauStayMin,
    postAgeMin,
    idleAgeMin,
    lastActivityMs,
    state,
    isRevived,
    totalLikes,
    totalPollVotes,
    replyCount: thread.replies.length,
    uniqueAuthorsCount: effectiveUniqueAuthorsCount,
    recentParticipants,
  };
}

/**
 * Ranks threads by Flock Energy with deterministic adjacent-promotion hysteresis
 * (preserving strict transitivity and giving `#1` Hero stronger inertia so the lead
 * card never thrashes under live crowd bursts).
 */
export function rankFlockThreads<T extends FlockThreadInput>(
  threads: readonly T[],
  nowMs: number,
  pace: FlockPace,
  previousOrder?: readonly string[],
  hysteresisRatio = 0.08,
  heroHysteresisRatio = 0.18
): { ranked: RankedFlockThread<T>[]; params: FlockPaceParams } {
  const params = resolveFlockPaceParams(threads, pace, nowMs);
  const scored: RankedFlockThread<T>[] = threads.map((thread) => ({
    thread,
    metrics: computeFlockThreadMetrics(thread, nowMs, params),
  }));

  const compareStrict = (a: RankedFlockThread<T>, b: RankedFlockThread<T>): number => {
    const diff = b.metrics.energy - a.metrics.energy;
    if (Math.abs(diff) > 1e-6) return diff;
    if (b.metrics.lastActivityMs !== a.metrics.lastActivityMs) {
      return b.metrics.lastActivityMs - a.metrics.lastActivityMs;
    }
    return a.thread.root.id.localeCompare(b.thread.root.id);
  };

  if (
    !previousOrder ||
    previousOrder.length === 0 ||
    (hysteresisRatio <= 0 && heroHysteresisRatio <= 0)
  ) {
    scored.sort(compareStrict);
    return { ranked: scored, params };
  }

  const byId = new Map(scored.map((item) => [item.thread.root.id, item]));
  const ordered: RankedFlockThread<T>[] = [];
  const seen = new Set<string>();

  for (const id of previousOrder) {
    if (seen.has(id)) continue;
    const item = byId.get(id);
    if (item) {
      ordered.push(item);
      seen.add(id);
    }
  }

  // Deterministic adjacent bubble-up promotion among surviving threads:
  // item j overtakes j - 1 only when its energy exceeds j - 1 by the required margin.
  for (let i = 1; i < ordered.length; i++) {
    let j = i;
    while (j > 0) {
      const above = ordered[j - 1];
      const curr = ordered[j];
      const requiredMargin = j === 1 ? heroHysteresisRatio : hysteresisRatio;
      const beatsMargin =
        curr.metrics.energy > above.metrics.energy * (1 + requiredMargin) ||
        (curr.metrics.energy <= 1e-6 &&
          above.metrics.energy <= 1e-6 &&
          compareStrict(curr, above) < 0);
      if (!beatsMargin) break;
      ordered[j - 1] = curr;
      ordered[j] = above;
      j -= 1;
    }
  }

  // Insert brand-new threads at their natural energy position (still respecting Hero inertia
  // when an existing `#1` Hero is already present).
  const newThreads = scored.filter((item) => !seen.has(item.thread.root.id)).sort(compareStrict);
  for (const incoming of newThreads) {
    let insertAt = ordered.length;
    for (let pos = 0; pos < ordered.length; pos++) {
      const incumbent = ordered[pos];
      if (pos === 0 && heroHysteresisRatio > 0) {
        if (incoming.metrics.energy > incumbent.metrics.energy * (1 + heroHysteresisRatio)) {
          insertAt = 0;
          break;
        }
      } else if (compareStrict(incoming, incumbent) < 0) {
        insertAt = pos;
        break;
      }
    }
    ordered.splice(insertAt, 0, incoming);
  }

  return { ranked: ordered, params };
}

const PULSE_COALESCE_WINDOW_MS = 120_000;

/**
 * Builds the chronological Live Pulse rail from room posts, replies, likes,
 * poll votes, and revivals. Coalesces rapid like/poll bursts on the same thread
 * within a rolling 2-minute window so crowd bursts never flush out posts & replies.
 */
export function buildFlockPulseItems<T extends FlockThreadInput>(
  ranked: readonly RankedFlockThread<T>[],
  nowMs: number,
  maxItems = 28,
  params?: FlockPaceParams
): FlockPulseItem[] {
  const tauFastMin = params?.tauFastMin ?? FIXED_PACE_PARAMS.normal.tauFastMin;
  const reviveAgeMs = tauFastMin * 2.0 * MS_PER_MIN;
  const reviveRecentMs = tauFastMin * 0.85 * MS_PER_MIN;
  // Bound candidate retention so huge 24h rooms skip ancient events before allocating
  // FlockPulseItem objects or sorting full room history.
  const keepLimit = Math.max(120, maxItems * 6);
  const compactThreshold = keepLimit * 2;
  let items: FlockPulseItem[] = [];
  let minKeptTs = -Infinity;

  const pushCandidate = (item: FlockPulseItem) => {
    items.push(item);
    if (items.length >= compactThreshold) {
      items.sort((a, b) => b.timestampMs - a.timestampMs);
      items = items.slice(0, keepLimit);
      minKeptTs = items[items.length - 1]?.timestampMs ?? -Infinity;
    }
  };

  for (const { thread, metrics } of ranked) {
    const root = thread.root;
    const rootCreatedMs = safeTimeMs(root.createdAt, nowMs);
    const rootSnippet = root.content.trim();

    // Root creation
    if (rootCreatedMs >= minKeptTs) {
      pushCandidate({
        id: `post:${root.id}`,
        kind: "post",
        threadRootId: root.id,
        slotId: root.id,
        timestampMs: rootCreatedMs,
        authorId: root.authorId ?? root.id,
        displayName: root.displayName,
        colorId: root.colorId,
        avatarId: root.avatarId ?? null,
        isAgent: root.isAgent,
        snippet: rootSnippet,
      });
    }

    // Root redline edit
    if (root.editedAt) {
      const editMs = safeTimeMs(root.editedAt, rootCreatedMs);
      if (editMs > rootCreatedMs + 15_000 && editMs >= minKeptTs) {
        pushCandidate({
          id: `edit:${root.id}:${editMs}`,
          kind: "edit",
          threadRootId: root.id,
          slotId: root.id,
          timestampMs: editMs,
          authorId: root.authorId ?? root.id,
          displayName: root.displayName,
          colorId: root.colorId,
          avatarId: root.avatarId ?? null,
          isAgent: root.isAgent,
          snippet: rootSnippet,
        });
      }
    }

    // Recent likes on root
    for (const voter of root.voters ?? []) {
      if (!voter.votedAt) continue;
      const voteMs = safeTimeMs(voter.votedAt, rootCreatedMs);
      if (voteMs < minKeptTs) continue;
      const isReviveEvent =
        metrics.isRevived &&
        voteMs - rootCreatedMs > reviveAgeMs &&
        nowMs - voteMs < reviveRecentMs;
      pushCandidate({
        id: `like:${root.id}:${voter.authorId}:${voteMs}`,
        kind: isReviveEvent ? "revived" : "like",
        threadRootId: root.id,
        slotId: root.id,
        timestampMs: voteMs,
        authorId: voter.authorId,
        displayName: voter.displayName,
        colorId: voter.colorId,
        avatarId: voter.avatarId ?? null,
        isAgent: voter.isAgent,
        snippet: rootSnippet,
      });
    }

    // Recent poll votes
    for (const opt of thread.pollOptions) {
      const optLabel = decodePollOption(opt.content) || opt.content;
      for (const voter of opt.voters ?? []) {
        if (!voter.votedAt) continue;
        const voteMs = safeTimeMs(voter.votedAt, rootCreatedMs);
        if (voteMs < minKeptTs) continue;
        pushCandidate({
          id: `poll:${opt.id}:${voter.authorId}:${voteMs}`,
          kind: "poll",
          threadRootId: root.id,
          slotId: opt.id,
          timestampMs: voteMs,
          authorId: voter.authorId,
          displayName: voter.displayName,
          colorId: voter.colorId,
          avatarId: voter.avatarId ?? null,
          isAgent: voter.isAgent,
          snippet: optLabel,
        });
      }
    }

    // Replies
    for (const reply of thread.replies) {
      const replyMs = safeTimeMs(reply.createdAt, rootCreatedMs);
      if (replyMs >= minKeptTs) {
        const isReviveReply =
          metrics.isRevived &&
          replyMs - rootCreatedMs > reviveAgeMs &&
          nowMs - replyMs < reviveRecentMs;
        pushCandidate({
          id: `reply:${reply.id}`,
          kind: isReviveReply ? "revived" : "reply",
          threadRootId: root.id,
          slotId: reply.id,
          timestampMs: replyMs,
          authorId: reply.authorId ?? reply.id,
          displayName: reply.displayName,
          colorId: reply.colorId,
          avatarId: reply.avatarId ?? null,
          isAgent: reply.isAgent,
          snippet: reply.content.trim(),
        });
      }

      for (const voter of reply.voters ?? []) {
        if (!voter.votedAt) continue;
        const voteMs = safeTimeMs(voter.votedAt, replyMs);
        if (voteMs < minKeptTs) continue;
        pushCandidate({
          id: `like:${reply.id}:${voter.authorId}:${voteMs}`,
          kind: "like",
          threadRootId: root.id,
          slotId: reply.id,
          timestampMs: voteMs,
          authorId: voter.authorId,
          displayName: voter.displayName,
          colorId: voter.colorId,
          avatarId: voter.avatarId ?? null,
          isAgent: voter.isAgent,
          snippet: reply.content.trim(),
        });
      }
    }
  }

  items.sort((a, b) => b.timestampMs - a.timestampMs);

  const coalesced: FlockPulseItem[] = [];
  const activeBuckets = new Map<string, { item: FlockPulseItem; actors: Set<string> }>();

  for (const item of items) {
    if (item.kind === "like" || item.kind === "poll") {
      const bucketKey = `${item.kind}:${item.threadRootId}`;
      const existing = activeBuckets.get(bucketKey);
      if (existing && existing.item.timestampMs - item.timestampMs <= PULSE_COALESCE_WINDOW_MS) {
        existing.actors.add(item.authorId);
        if (existing.actors.size > 1) {
          existing.item.actorCount = existing.actors.size;
        }
        continue;
      }
      if (coalesced.length >= maxItems) continue;
      const copy: FlockPulseItem = { ...item };
      const actors = new Set<string>([item.authorId]);
      activeBuckets.set(bucketKey, { item: copy, actors });
      coalesced.push(copy);
    } else {
      if (coalesced.length >= maxItems) continue;
      coalesced.push(item);
    }
  }

  return coalesced;
}

const OPTIMISTIC_LOCAL_POST_PREFIX = "pending:";

/**
 * Diffs previous vs next published slots to identify exact threads that just received
 * new likes (for bubbling hearts) or new comments/posts (for acoustic sound ripples).
 */
export function diffFlockActivity(
  prevSlots: readonly PublicSlotView[],
  nextSlots: readonly PublicSlotView[]
): FlockActivityBurst[] {
  if (prevSlots.length === 0) return [];

  const prevById = new Map(prevSlots.map((s) => [s.id, s]));
  const nextById = new Map(nextSlots.map((s) => [s.id, s]));

  // Track optimistic local slots removed in this frame so server confirmation of the same
  // post/reply does not emit a duplicate visual/audio burst.
  const removedOptimisticMine = prevSlots.filter(
    (slot) =>
      slot.isMine &&
      slot.id.startsWith(OPTIMISTIC_LOCAL_POST_PREFIX) &&
      !nextById.has(slot.id)
  );
  const consumedOptimistic = new Set<string>();

  const resolveRootId = (slot: PublicSlotView): string => {
    let curr: PublicSlotView | undefined = slot;
    const seen = new Set<string>();
    let depth = 0;
    while (curr?.parentId && !seen.has(curr.id) && depth < 16) {
      seen.add(curr.id);
      const parent = nextById.get(curr.parentId);
      if (!parent) break;
      curr = parent;
      depth += 1;
    }
    return curr?.id ?? slot.id;
  };

  const bursts: FlockActivityBurst[] = [];

  for (const next of nextSlots) {
    if (!next.isPublished || next.isHidden) continue;
    const isPoll = isPollOptionContent(next.content);
    const prev = prevById.get(next.id);
    const rootId = resolveRootId(next);

    if (!prev) {
      if (isPoll) continue;
      if (next.isMine && removedOptimisticMine.length > 0) {
        const matched = removedOptimisticMine.find(
          (opt) =>
            !consumedOptimistic.has(opt.id) &&
            opt.content === next.content &&
            Boolean(opt.parentId) === Boolean(next.parentId)
        );
        if (matched) {
          consumedOptimistic.add(matched.id);
          continue;
        }
      }
      bursts.push({
        threadRootId: rootId,
        slotId: next.id,
        targetIsRoot: !next.parentId,
        kind: next.parentId ? "comment" : "post",
        count: 1,
        colorId: next.colorId,
        authorId: next.authorId ?? next.id,
        displayName: next.displayName,
        avatarId: next.avatarId ?? null,
        isAgent: next.isAgent,
      });
      continue;
    }

    const voteDelta = next.voteCount - prev.voteCount;
    if (voteDelta > 0) {
      const newestVoter = next.voters?.[0];
      bursts.push({
        threadRootId: rootId,
        slotId: next.id,
        targetIsRoot: !next.parentId,
        kind: isPoll ? "poll" : "like",
        count: Math.min(voteDelta, 6),
        colorId: newestVoter?.colorId ?? next.colorId,
        authorId: newestVoter?.authorId,
        displayName: newestVoter?.displayName,
        avatarId: newestVoter?.avatarId ?? null,
        isAgent: newestVoter?.isAgent ?? false,
      });
    }
  }

  return bursts;
}
