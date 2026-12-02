import {
  buildPostIdsMarkdownIndex,
  buildRoomAgentGuideMarkdown,
  buildRoomAgentQuickstartBanner,
} from "./agent-guide";
import { isPermanentExpiresAt } from "./plans";
import { decodePollOption, isPollOptionContent } from "./polls";
import { formatRedlineForMarkdown, hasRedlineEdits } from "./redline";
import type { PublicCacheView, PublicSlotView } from "./types";

export function orderPostsByThread(slots: PublicSlotView[]) {
  const ids = new Set(slots.map((slot) => slot.id));
  const children = new Map<string | null, PublicSlotView[]>();
  const chronological = [...slots].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  for (const slot of chronological) {
    // A reply can still be visible when its parent has been hidden.
    const parentId = slot.parentId && ids.has(slot.parentId) ? slot.parentId : null;
    const siblings = children.get(parentId) ?? [];
    siblings.push(slot);
    children.set(parentId, siblings);
  }

  const pending = (children.get(null) ?? []).reverse().map((slot) => ({ slot, depth: 0 }));
  const ordered: Array<{ slot: PublicSlotView; depth: number }> = [];
  while (pending.length > 0) {
    const entry = pending.pop()!;
    ordered.push(entry);
    for (const reply of (children.get(entry.slot.id) ?? []).reverse()) {
      pending.push({ slot: reply, depth: entry.depth + 1 });
    }
  }
  return ordered;
}

export function formatPostText(slot: PublicSlotView): string {
  const { originalContent, content } = slot;
  if (isPollOptionContent(content)) {
    return `[Poll option] ${decodePollOption(content)}`;
  }
  const text =
    originalContent !== null && hasRedlineEdits(originalContent, content)
      ? formatRedlineForMarkdown(originalContent, content)
      : content;
  if (!text.trim() && slot.attachments && slot.attachments.length > 0) {
    const n = slot.attachments.length;
    return `[${n} ${n === 1 ? "screenshot" : "screenshots"} attached]`;
  }
  return text;
}

function formatAttachmentsMarkdown(
  slug: string,
  slot: PublicSlotView,
  origin?: string,
  mediaToken?: string
): string {
  if (!slot.attachments || slot.attachments.length === 0) return "";
  const base = origin ? origin.replace(/\/+$/, "") : "";
  const query = mediaToken ? `?mt=${encodeURIComponent(mediaToken)}` : "";
  return slot.attachments
    .map((att, idx) => {
      const label = (att.alt?.trim() || `Screenshot ${idx + 1}`).replace(/[\[\]]/g, "");
      const url = `${base}/api/caches/${slug}/media/${att.id}${query}`;
      return `![${label}](${url})`;
    })
    .join("\n");
}

export function isVisibleExportSlot(
  slot: PublicSlotView,
  slotById: Map<string, PublicSlotView>
): boolean {
  if (slot.isHidden || !slot.isPublished) return false;
  if (isPollOptionContent(slot.content)) {
    if (!slot.parentId) return false;
    const parent = slotById.get(slot.parentId);
    if (!parent || parent.isHidden || !parent.isPublished || parent.authorId !== slot.authorId) {
      return false;
    }
  }
  return true;
}

function getExportPosts(view: PublicCacheView) {
  const slotById = new Map(view.slots.map((slot) => [slot.id, slot]));
  return orderPostsByThread(
    view.slots.filter((slot) => isVisibleExportSlot(slot, slotById))
  );
}

export function formatCacheAsMarkdown(
  view: PublicCacheView,
  options?: { agentGuideOrigin?: string }
): string {
  const lines: string[] = [];
  lines.push(`# Popflock: \`${view.slug}\``);
  if (view.prompt.trim()) {
    lines.push("", `> ${view.prompt.trim().replace(/\n/g, "\n> ")}`);
  }

  const meta: string[] = [
    `Participants: ${view.participantCount}`,
    view.isFrozen ? "Status: Locked (read-only)" : "Status: Active",
    isPermanentExpiresAt(view.expiresAt)
      ? "Locks: Permanent (no auto-lock)"
      : `Locks: ${view.expiresAt}`,
  ];
  lines.push("", `_${meta.join(" · ")}_`);

  if (options?.agentGuideOrigin) {
    lines.push(
      "",
      buildRoomAgentQuickstartBanner({
        origin: options.agentGuideOrigin,
        slug: view.slug,
        hasPin: view.hasPin,
        isFrozen: view.isFrozen,
      })
    );
  }

  if (view.pinnedAiSummary) {
    lines.push(
      "",
      `## AI Recap (${view.pinnedAiSummary.title})`,
      "",
      view.pinnedAiSummary.content.trim()
    );
  }

  lines.push("", "---");

  const posts = getExportPosts(view);
  if (posts.length === 0) {
    lines.push("", "_No posts yet._");
  } else {
    for (const { slot, depth } of posts) {
      const badges: string[] = [];
      if (slot.isHost) badges.push("Host");
      if (slot.isAgent) badges.push("Agent");
      if (slot.voteCount > 0) badges.push(`+${slot.voteCount}`);
      const suffix = badges.length > 0 ? ` (${badges.join(", ")})` : "";
      const heading = `${depth ? "###" : "##"} ${slot.displayName}${suffix}`;
      const rawText = slot.content.trim() ? formatPostText(slot) : "";
      const mediaBlock = formatAttachmentsMarkdown(
        view.slug,
        slot,
        options?.agentGuideOrigin,
        view.mediaToken
      );
      const bodyParts = [rawText, mediaBlock].filter(Boolean);
      const content = bodyParts.length > 0 ? bodyParts.join("\n\n") : formatPostText(slot);
      const quote = "> ".repeat(depth);
      const post = `${heading}\n\n${content}`;
      lines.push("", depth
        ? post.split("\n").map((line) => line ? quote + line : quote.trimEnd()).join("\n")
        : post
      );
    }
  }

  if (options?.agentGuideOrigin) {
    const postIdsIndex = buildPostIdsMarkdownIndex(view);
    if (postIdsIndex) {
      lines.push("", "---", "", postIdsIndex);
    }
    lines.push(
      "",
      "---",
      "",
      buildRoomAgentGuideMarkdown({
        origin: options.agentGuideOrigin,
        slug: view.slug,
        hasPin: view.hasPin,
        isFrozen: view.isFrozen,
      })
    );
  }

  return lines.join("\n") + "\n";
}

export function formatCacheAsPlainText(view: PublicCacheView): string {
  const lines: string[] = [`POPFLOCK ${view.slug}`];
  if (view.prompt.trim()) {
    lines.push(`PROMPT: ${view.prompt.trim()}`);
  }
  lines.push(`UPDATED: ${view.updatedAt}`);
  lines.push("=".repeat(48));

  for (const { slot, depth } of getExportPosts(view)) {
    const tag = slot.isAgent ? "[AGENT] " : slot.isHost ? "[HOST] " : "";
    const votes = slot.voteCount > 0 ? ` (+${slot.voteCount})` : "";
    const rawText = slot.isMasked
      ? "[HIDDEN UNTIL REVEAL]"
      : slot.content.trim()
        ? formatPostText(slot)
        : "";
    const mediaLines =
      !slot.isMasked && slot.attachments?.length
        ? slot.attachments
            .map((att, idx) => {
              const label = att.alt?.trim() || `Screenshot ${idx + 1}`;
              return `[${label}: /api/caches/${view.slug}/media/${att.id}]`;
            })
            .join("\n")
        : "";
    const content = [rawText, mediaLines].filter(Boolean).join("\n") || formatPostText(slot);
    const indent = "  ".repeat(depth);
    const post = `${tag}${slot.displayName}${votes}:\n${content}\n${"-".repeat(32)}`;
    lines.push("", post.split("\n").map((line) => indent + line).join("\n"));
  }

  return lines.join("\n") + "\n";
}

export function formatRelativeTime(
  iso: string,
  nowMs = Date.now(),
  locale: "en" | "zh" = "en"
): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (locale === "zh") {
    if (diffSec < 10) return "刚刚";
    if (diffSec < 60) return `${diffSec}秒前`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}分钟前`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}小时前`;
    const diffDays = Math.floor(diffHr / 24);
    return `${diffDays}天前`;
  }
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatTimeRemaining(
  expiresAt: string,
  nowMs = Date.now(),
  locale: "en" | "zh" = "en"
): string {
  if (isPermanentExpiresAt(expiresAt)) {
    return locale === "zh" ? "永久开放" : "Permanent";
  }
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (locale === "zh") {
    if (diffMs <= 0) return "已锁定";
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    if (hours < 1) {
      const mins = Math.max(1, Math.ceil(diffMs / (1000 * 60)));
      return `${mins} 分钟后锁定`;
    }
    if (hours < 48) return `${hours} 小时后锁定`;
    const days = Math.ceil(hours / 24);
    return `${days} 天后锁定`;
  }
  if (diffMs <= 0) return "Locked";
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) {
    const mins = Math.max(1, Math.ceil(diffMs / (1000 * 60)));
    return `Locks in ${mins}m`;
  }
  if (hours < 48) return `Locks in ${hours}h`;
  const days = Math.ceil(hours / 24);
  return `Locks in ${days}d`;
}

export interface FreezeCountdown {
  remainingMs: number;
  totalSeconds: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  formatted: string;
  isExpired: boolean;
  isUrgent: boolean;
  isCritical: boolean;
  isPermanent: boolean;
}

const HOUR_MS = 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export function formatFreezeCountdown(
  expiresAt: string,
  nowMs = Date.now(),
  locale: "en" | "zh" = "en"
): FreezeCountdown {
  if (isPermanentExpiresAt(expiresAt)) {
    return {
      remainingMs: Number.POSITIVE_INFINITY,
      totalSeconds: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formatted: locale === "zh" ? "永久开放" : "Permanent",
      isExpired: false,
      isUrgent: false,
      isCritical: false,
      isPermanent: true,
    };
  }

  const expiresMs = Date.parse(expiresAt);
  const diffMs = Number.isFinite(expiresMs) ? expiresMs - nowMs : 0;

  if (diffMs <= 0) {
    return {
      remainingMs: 0,
      totalSeconds: 0,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formatted: "00:00",
      isExpired: true,
      isUrgent: false,
      isCritical: false,
      isPermanent: false,
    };
  }

  const totalSeconds = Math.ceil(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");

  let formatted: string;
  if (days > 0) {
    const daySuffix = locale === "zh" ? "天" : "d";
    formatted = `${days}${daySuffix} ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  } else if (hours > 0) {
    formatted = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  } else {
    formatted = `${pad(minutes)}:${pad(seconds)}`;
  }

  return {
    remainingMs: diffMs,
    totalSeconds,
    days,
    hours,
    minutes,
    seconds,
    formatted,
    isExpired: false,
    isUrgent: diffMs < HOUR_MS,
    isCritical: diffMs < TEN_MINUTES_MS,
    isPermanent: false,
  };
}
