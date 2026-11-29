import type { PublicCacheView } from "./types";

export function formatCacheAsMarkdown(view: PublicCacheView): string {
  const lines: string[] = [];
  lines.push(`# Geocache: \`${view.slug}\``);
  if (view.prompt.trim()) {
    lines.push("", `> ${view.prompt.trim().replace(/\n/g, "\n> ")}`);
  }

  const meta: string[] = [
    `Participants: ${view.slots.length}`,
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

  const visibleSlots = view.slots.filter((s) => !s.isHidden);
  if (visibleSlots.length === 0) {
    lines.push("", "_No entries yet._");
  } else {
    for (const slot of visibleSlots) {
      const badges: string[] = [];
      if (slot.isHost) badges.push("Host");
      if (slot.isAgent) badges.push("Agent");
      if (slot.voteCount > 0) badges.push(`+${slot.voteCount}`);
      const suffix = badges.length > 0 ? ` (${badges.join(", ")})` : "";
      lines.push("", `## ${slot.displayName}${suffix}`, "");
      if (slot.isMasked) {
        lines.push("_[Hidden until host reveals]_");
      } else if (slot.content.trim().length === 0) {
        lines.push("_[Empty]_");
      } else {
        lines.push(slot.content);
      }
    }
  }

  return lines.join("\n") + "\n";
}

export function formatCacheAsPlainText(view: PublicCacheView): string {
  const lines: string[] = [`GEOCACHE ${view.slug}`];
  if (view.prompt.trim()) {
    lines.push(`PROMPT: ${view.prompt.trim()}`);
  }
  lines.push(`UPDATED: ${view.updatedAt}`);
  lines.push("=".repeat(48));

  for (const slot of view.slots.filter((s) => !s.isHidden)) {
    const tag = slot.isAgent ? "[AGENT] " : slot.isHost ? "[HOST] " : "";
    const votes = slot.voteCount > 0 ? ` (+${slot.voteCount})` : "";
    lines.push("", `${tag}${slot.displayName}${votes}:`);
    if (slot.isMasked) {
      lines.push("[HIDDEN UNTIL REVEAL]");
    } else {
      lines.push(slot.content || "(empty)");
    }
    lines.push("-".repeat(32));
  }

  return lines.join("\n") + "\n";
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}

export function formatTimeRemaining(expiresAt: string, nowMs = Date.now()): string {
  const diffMs = new Date(expiresAt).getTime() - nowMs;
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
