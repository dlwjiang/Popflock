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
  return originalContent !== null && hasRedlineEdits(originalContent, content)
    ? formatRedlineForMarkdown(originalContent, content)
    : content;
}

function getExportPosts(view: PublicCacheView) {
  return orderPostsByThread(view.slots.filter(
    (slot) => !slot.isHidden && slot.isPublished
  ));
}

export function formatCacheAsMarkdown(view: PublicCacheView): string {
  const lines: string[] = [];
  lines.push(`# Popflock: \`${view.slug}\``);
  if (view.prompt.trim()) {
    lines.push("", `> ${view.prompt.trim().replace(/\n/g, "\n> ")}`);
  }

  const meta: string[] = [
    `Participants: ${view.participantCount}`,
    view.isBlind ? "Mode: Blind (unrevealed)" : "Mode: Live",
    view.isFrozen ? "Status: Frozen (read-only)" : "Status: Active",
    `Expires: ${view.expiresAt}`,
  ];
  lines.push("", `_${meta.join(" · ")}_`);

  if (view.pinnedAiSummary) {
    lines.push(
      "",
      `## AI Synthesis (${view.pinnedAiSummary.title})`,
      "",
      view.pinnedAiSummary.content.trim()
    );
  }

  lines.push("", "---");

  const posts = getExportPosts(view);
  if (posts.length === 0) {
    lines.push("", "_No entries yet._");
  } else {
    for (const { slot, depth } of posts) {
      const badges: string[] = [];
      if (slot.isHost) badges.push("Host");
      if (slot.isAgent) badges.push("Agent");
      if (slot.voteCount > 0) badges.push(`+${slot.voteCount}`);
      const suffix = badges.length > 0 ? ` (${badges.join(", ")})` : "";
      const heading = `${depth ? "###" : "##"} ${slot.displayName}${suffix}`;
      const content = slot.isMasked ? "_[Hidden until host reveals]_" : formatPostText(slot);
      const quote = "> ".repeat(depth);
      const post = `${heading}\n\n${content}`;
      lines.push("", depth
        ? post.split("\n").map((line) => line ? quote + line : quote.trimEnd()).join("\n")
        : post
      );
    }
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
    const content = slot.isMasked ? "[HIDDEN UNTIL REVEAL]" : formatPostText(slot);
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
  const diffMs = new Date(expiresAt).getTime() - nowMs;
  if (locale === "zh") {
    if (diffMs <= 0) return "已过期";
    const hours = Math.floor(diffMs / (1000 * 60 * 60));
    if (hours < 1) {
      const mins = Math.max(1, Math.ceil(diffMs / (1000 * 60)));
      return `剩余 ${mins} 分钟`;
    }
    if (hours < 48) return `剩余 ${hours} 小时`;
    const days = Math.ceil(hours / 24);
    return `剩余 ${days} 天`;
  }
  if (diffMs <= 0) return "Expired";
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) {
    const mins = Math.max(1, Math.ceil(diffMs / (1000 * 60)));
    return `${mins}m left`;
  }
  if (hours < 48) return `${hours}h left`;
  const days = Math.ceil(hours / 24);
  return `${days}d left`;
}
