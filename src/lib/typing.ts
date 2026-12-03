import type { AuthorColorId } from "./types";

export const TYPING_BROADCAST_THROTTLE_MS = 2_000;
export const TYPING_IDLE_STOP_MS = 3_000;
export const TYPING_PEER_TTL_MS = 4_500;

export interface TypingBroadcastPayload {
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId: string | null;
  parentId: string | null;
  rootId: string | null;
  isTyping: boolean;
  sentAt: number;
}

export interface TypingPeer {
  authorId: string;
  displayName: string;
  colorId: AuthorColorId;
  avatarId: string | null;
  parentId: string | null;
  rootId: string | null;
  expiresAt: number;
}

export function isTypingBroadcastPayload(value: unknown): value is TypingBroadcastPayload {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.authorId === "string" &&
    v.authorId.length > 0 &&
    typeof v.displayName === "string" &&
    v.displayName.length > 0 &&
    typeof v.colorId === "string" &&
    (v.avatarId === null || typeof v.avatarId === "string") &&
    (v.parentId === null || typeof v.parentId === "string") &&
    (v.rootId === null || typeof v.rootId === "string") &&
    typeof v.isTyping === "boolean" &&
    typeof v.sentAt === "number"
  );
}

export function applyTypingBroadcast(
  current: ReadonlyMap<string, TypingPeer>,
  payload: TypingBroadcastPayload,
  myAuthorId: string | null | undefined,
  nowMs: number = Date.now()
): Map<string, TypingPeer> {
  const next = new Map<string, TypingPeer>();
  for (const [id, peer] of current) {
    if (peer.expiresAt > nowMs) {
      next.set(id, peer);
    }
  }

  if (myAuthorId && payload.authorId === myAuthorId) {
    return next;
  }

  if (!payload.isTyping) {
    next.delete(payload.authorId);
    return next;
  }

  next.set(payload.authorId, {
    authorId: payload.authorId,
    displayName: payload.displayName,
    colorId: payload.colorId,
    avatarId: payload.avatarId,
    parentId: payload.parentId,
    rootId: payload.rootId,
    expiresAt: nowMs + TYPING_PEER_TTL_MS,
  });
  return next;
}

export function pruneExpiredTypingPeers(
  current: ReadonlyMap<string, TypingPeer>,
  nowMs: number = Date.now()
): Map<string, TypingPeer> {
  let changed = false;
  for (const peer of current.values()) {
    if (peer.expiresAt <= nowMs) {
      changed = true;
      break;
    }
  }
  if (!changed) return new Map(current);

  const next = new Map<string, TypingPeer>();
  for (const [id, peer] of current) {
    if (peer.expiresAt > nowMs) {
      next.set(id, peer);
    }
  }
  return next;
}

export function formatTypingSummary(
  peers: readonly Pick<TypingPeer, "displayName">[],
  mode: "reply" | "post",
  isZh: boolean
): string | null {
  if (peers.length === 0) return null;
  if (peers.length === 1) {
    const name = peers[0].displayName;
    if (isZh) {
      return mode === "reply" ? `${name} 正在回复…` : `${name} 正在输入…`;
    }
    return mode === "reply" ? `${name} is replying…` : `${name} is typing…`;
  }
  if (peers.length === 2) {
    const [a, b] = peers;
    if (isZh) {
      return mode === "reply"
        ? `${a.displayName} 和 ${b.displayName} 正在回复…`
        : `${a.displayName} 和 ${b.displayName} 正在输入…`;
    }
    return mode === "reply"
      ? `${a.displayName} and ${b.displayName} are replying…`
      : `${a.displayName} and ${b.displayName} are typing…`;
  }
  const rest = peers.length - 1;
  if (isZh) {
    return mode === "reply"
      ? `${peers[0].displayName} 等 ${peers.length} 人正在回复…`
      : `${peers[0].displayName} 等 ${peers.length} 人正在输入…`;
  }
  return mode === "reply"
    ? `${peers[0].displayName} and ${rest} others are replying…`
    : `${peers[0].displayName} and ${rest} others are typing…`;
}
