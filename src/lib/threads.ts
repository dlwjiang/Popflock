import type { PublicSlotView } from "./types";

export interface NestedSubReply {
  slot: PublicSlotView;
  /**
   * True when the reply is flattened at the max visual nesting depth (level 3)
   * and is addressing another level-3 reply rather than its level-2 container.
   */
  showReplyTo: boolean;
  /**
   * Depth relative to the current view's root post (2 = direct child of a
   * level-2 branch; 3+ = deeper nested reply beyond the 3-level inline cap).
   */
  relativeDepth: number;
}

export interface ReplyBranch {
  slot: PublicSlotView;
  /** True when the reply's direct parent was hidden/missing so it fell back to root. */
  showReplyTo: boolean;
  /** Depth-first chronological sub-replies nested under this level-2 comment. */
  subReplies: NestedSubReply[];
}

export interface FocusedThread {
  root: PublicSlotView;
  ancestors: PublicSlotView[];
  pollOptions: PublicSlotView[];
  replies: PublicSlotView[];
  branches: ReplyBranch[];
}

export function buildThreadPath(slug: string, postId: string): string {
  return `/${slug}/t/${encodeURIComponent(postId)}`;
}

export function parseThreadIdFromLocation(
  pathname: string,
  search: string,
  slug: string
): string | null {
  const cleanSlug = slug.toLowerCase();
  const segments = pathname.split("/").filter(Boolean);
  if (
    segments.length === 3 &&
    segments[0].toLowerCase() === cleanSlug &&
    segments[1].toLowerCase() === "t" &&
    segments[2]
  ) {
    try {
      const decoded = decodeURIComponent(segments[2]).trim();
      return decoded || null;
    } catch {
      return null;
    }
  }

  if (search) {
    try {
      const params = new URLSearchParams(search);
      const fromQuery = params.get("thread")?.trim();
      if (fromQuery) return fromQuery;
    } catch {
      // Ignore malformed query string
    }
  }

  return null;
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
    depth: number,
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
        relativeDepth: depth,
      });
      collectSubReplies(child.id, branchRootId, depth + 1, visited, out);
    }
  };

  return topReplies.map((reply) => {
    const subReplies: NestedSubReply[] = [];
    const visited = new Set<string>([reply.id]);
    collectSubReplies(reply.id, reply.id, 2, visited, subReplies);
    return {
      slot: reply,
      showReplyTo: Boolean(reply.parentId && reply.parentId !== rootId),
      subReplies,
    };
  });
}

/**
 * Returns the ancestor chain leading to `postId`, ordered from the top-level
 * room root down to the immediate parent of `postId` (excluding `postId`).
 */
export function buildAncestorChain(
  postId: string,
  postsById: ReadonlyMap<string, PublicSlotView>
): PublicSlotView[] {
  const start = postsById.get(postId);
  if (!start) return [];

  const ancestors: PublicSlotView[] = [];
  const visited = new Set<string>([start.id]);
  let parentId = start.parentId;

  while (parentId && !visited.has(parentId)) {
    const parent = postsById.get(parentId);
    if (!parent) break;
    visited.add(parent.id);
    ancestors.push(parent);
    parentId = parent.parentId;
  }

  ancestors.reverse();
  return ancestors;
}

/**
 * Promotes any post in the room to a focused root view so deep discussions
 * reset their 3-level nesting budget at `/<slug>/t/<postId>`.
 */
export function buildFocusedThread(
  focusedPostId: string,
  posts: readonly PublicSlotView[],
  isPollOption: (content: string) => boolean
): FocusedThread | null {
  const byId = new Map<string, PublicSlotView>();
  const childrenByParent = new Map<string, PublicSlotView[]>();

  for (const post of posts) {
    byId.set(post.id, post);
    if (post.parentId) {
      const list = childrenByParent.get(post.parentId) ?? [];
      list.push(post);
      childrenByParent.set(post.parentId, list);
    }
  }

  const focused = byId.get(focusedPostId);
  if (!focused || isPollOption(focused.content)) return null;

  const ancestors = buildAncestorChain(focused.id, byId);

  const pollOptions: PublicSlotView[] = [];
  const replies: PublicSlotView[] = [];
  const visited = new Set<string>([focused.id]);

  const walk = (parentId: string) => {
    const children = childrenByParent.get(parentId);
    if (!children) return;
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      if (
        parentId === focused.id &&
        isPollOption(child.content) &&
        (!focused.authorId || child.authorId === focused.authorId)
      ) {
        pollOptions.push(child);
      } else if (!isPollOption(child.content)) {
        replies.push(child);
        walk(child.id);
      }
    }
  };

  walk(focused.id);
  pollOptions.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  return {
    root: focused,
    ancestors,
    pollOptions,
    replies,
    branches: buildReplyBranches(focused.id, replies),
  };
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
