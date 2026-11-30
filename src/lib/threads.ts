import type { PublicSlotView } from "./types";

export interface NestedSubReply {
  slot: PublicSlotView;
  /**
   * True when the reply is flattened at the max visual nesting depth (level 3)
   * and is addressing another level-3 reply rather than its level-2 container.
   */
  showReplyTo: boolean;
}

export interface ReplyBranch {
  slot: PublicSlotView;
  /** True when the reply's direct parent was hidden/missing so it fell back to root. */
  showReplyTo: boolean;
  /** Depth-first chronological sub-replies nested under this level-2 comment. */
  subReplies: NestedSubReply[];
}

/**
 * Organizes a root post's replies into a 3-level visual tree:
 * - Level 1: root post (caller)
 * - Level 2: direct replies to root (`ReplyBranch`)
 * - Level 3: sub-replies nested directly under their level-2 parent (`subReplies`),
 *   ordered depth-first chronologically so deeper replies (depth >= 3) stay directly
 *   beneath the comment they answered instead of jumping to the bottom of the thread.
 */
export function buildReplyBranches(
  rootId: string,
  replies: readonly PublicSlotView[]
): ReplyBranch[] {
  if (replies.length === 0) return [];

  const sorted = [...replies].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
  const replyIds = new Set(sorted.map((reply) => reply.id));
  const childrenByParent = new Map<string, PublicSlotView[]>();
  const topReplies: PublicSlotView[] = [];

  for (const reply of sorted) {
    const parentId = reply.parentId;
    if (!parentId || parentId === rootId || !replyIds.has(parentId)) {
      topReplies.push(reply);
    } else {
      const siblings = childrenByParent.get(parentId) ?? [];
      siblings.push(reply);
      childrenByParent.set(parentId, siblings);
    }
  }

  const collectSubReplies = (
    parentId: string,
    branchRootId: string,
    visited: Set<string>,
    out: NestedSubReply[]
  ) => {
    const children = childrenByParent.get(parentId);
    if (!children) return;
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      out.push({
        slot: child,
        showReplyTo: child.parentId !== branchRootId,
      });
      collectSubReplies(child.id, branchRootId, visited, out);
    }
  };

  return topReplies.map((reply) => {
    const subReplies: NestedSubReply[] = [];
    const visited = new Set<string>([reply.id]);
    collectSubReplies(reply.id, reply.id, visited, subReplies);
    return {
      slot: reply,
      showReplyTo: Boolean(reply.parentId && reply.parentId !== rootId),
      subReplies,
    };
  });
}

/**
 * Computes total visible descendant reply counts for every post ID (excluding
 * hidden posts and poll option slots).
 */
export function countDescendantReplies(
  posts: readonly PublicSlotView[],
  isPollOption: (content: string) => boolean
): Map<string, number> {
  const childrenByParent = new Map<string, string[]>();

  for (const post of posts) {
    if (post.isHidden || !post.parentId || isPollOption(post.content)) continue;
    const list = childrenByParent.get(post.parentId) ?? [];
    list.push(post.id);
    childrenByParent.set(post.parentId, list);
  }

  const memo = new Map<string, number>();
  const count = (id: string, stack: Set<string>): number => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    if (stack.has(id)) return 0;
    stack.add(id);
    let total = 0;
    for (const childId of childrenByParent.get(id) ?? []) {
      total += 1 + count(childId, stack);
    }
    stack.delete(id);
    memo.set(id, total);
    return total;
  };

  for (const parentId of childrenByParent.keys()) {
    count(parentId, new Set());
  }

  return memo;
}
