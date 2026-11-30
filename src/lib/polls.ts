import type { PublicSlotView } from "./types";

export const POLL_OPTION_PREFIX = "[[poll-option]] ";
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 4;
export const MAX_POLL_OPTION_LEN = 80;

export function isPollOptionContent(content: string): boolean {
  return content.startsWith(POLL_OPTION_PREFIX);
}

export function encodePollOption(label: string): string {
  const cleaned = label.replace(/\s+/g, " ").trim().slice(0, MAX_POLL_OPTION_LEN);
  return `${POLL_OPTION_PREFIX}${cleaned}`;
}

export function decodePollOption(content: string): string {
  if (!isPollOptionContent(content)) return content.trim();
  return content.slice(POLL_OPTION_PREFIX.length).trim();
}

export function sanitizePollOptions(rawOptions: readonly string[]): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of rawOptions) {
    const label = raw.replace(/\s+/g, " ").trim().slice(0, MAX_POLL_OPTION_LEN);
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(label);
    if (cleaned.length >= MAX_POLL_OPTIONS) break;
  }
  return cleaned;
}

export interface PartitionedChildren {
  pollOptions: PublicSlotView[];
  replies: PublicSlotView[];
}

/**
 * Splits a thread's child slots into inline Twitter-style poll options
 * (direct children of the root post carrying the poll-option marker)
 * and regular conversational replies.
 */
export function partitionThreadChildren(
  rootId: string,
  children: readonly PublicSlotView[],
  rootAuthorId?: string
): PartitionedChildren {
  const pollOptions: PublicSlotView[] = [];
  const replies: PublicSlotView[] = [];

  for (const child of children) {
    const matchesAuthor = !rootAuthorId || child.authorId === rootAuthorId;
    if (
      child.parentId === rootId &&
      !child.isMasked &&
      matchesAuthor &&
      isPollOptionContent(child.content) &&
      pollOptions.length < MAX_POLL_OPTIONS
    ) {
      pollOptions.push(child);
    } else {
      replies.push(child);
    }
  }

  pollOptions.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return { pollOptions, replies };
}

export interface PollOptionStat {
  slot: PublicSlotView;
  label: string;
  votes: number;
  percent: number;
  votedByMe: boolean;
  isLeader: boolean;
}

export interface PollSummary {
  options: PollOptionStat[];
  totalVotes: number;
  myVotedOptionId: string | null;
}

export function computePollSummary(pollOptions: readonly PublicSlotView[]): PollSummary {
  const totalVotes = pollOptions.reduce((sum, opt) => sum + Math.max(0, opt.voteCount), 0);
  const maxVotes = pollOptions.reduce((max, opt) => Math.max(max, opt.voteCount), 0);
  const myVotedOption = pollOptions.find((opt) => opt.votedByMe) ?? null;

  const options: PollOptionStat[] = pollOptions.map((slot) => {
    const votes = Math.max(0, slot.voteCount);
    const percent = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;
    return {
      slot,
      label: decodePollOption(slot.content),
      votes,
      percent,
      votedByMe: slot.votedByMe,
      isLeader: totalVotes > 0 && votes === maxVotes && votes > 0,
    };
  });

  return {
    options,
    totalVotes,
    myVotedOptionId: myVotedOption?.id ?? null,
  };
}
