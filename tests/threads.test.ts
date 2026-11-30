import { describe, expect, it } from "vitest";
import { isPollOptionContent } from "@/lib/polls";
import { buildReplyBranches, countDescendantReplies } from "@/lib/threads";
import type { PublicSlotView } from "@/lib/types";

function makeSlot(
  id: string,
  parentId: string | null,
  seconds: number,
  overrides: Partial<PublicSlotView> = {}
): PublicSlotView {
  const iso = new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
  return {
    id,
    displayName: id,
    colorId: "cobalt",
    content: `Post ${id}`,
    originalContent: `Post ${id}`,
    parentId,
    editedAt: null,
    isPublished: true,
    contentLength: 8,
    isMasked: false,
    isMine: false,
    isHost: false,
    isAgent: false,
    isHidden: false,
    voteCount: 0,
    votedByMe: false,
    createdAt: iso,
    updatedAt: iso,
    ...overrides,
  };
}

describe("buildReplyBranches", () => {
  it("nests level-2 and level-3 replies in depth-first order under their direct parent", () => {
    const replies = [
      makeSlot("r1", "root", 10),
      makeSlot("r2", "root", 20),
      // Posted AFTER r2, but replying to r1 — must nest under r1, not jump after r2!
      makeSlot("r1a", "r1", 30),
      // Level-4 reply to r1a — stays right below r1a with showReplyTo=true
      makeSlot("r1a1", "r1a", 40),
      // Another direct sub-reply to r1 posted even later
      makeSlot("r1b", "r1", 50),
      // Direct sub-reply to r2
      makeSlot("r2a", "r2", 60),
    ];

    const branches = buildReplyBranches("root", replies);
    expect(branches.map((b) => b.slot.id)).toEqual(["r1", "r2"]);
    expect(branches[0].showReplyTo).toBe(false);
    expect(branches[0].subReplies.map((s) => ({ id: s.slot.id, showReplyTo: s.showReplyTo }))).toEqual([
      { id: "r1a", showReplyTo: false },
      { id: "r1a1", showReplyTo: true },
      { id: "r1b", showReplyTo: false },
    ]);
    expect(branches[1].subReplies.map((s) => ({ id: s.slot.id, showReplyTo: s.showReplyTo }))).toEqual([
      { id: "r2a", showReplyTo: false },
    ]);
  });

  it("promotes orphaned replies (whose parent was hidden) to level-2 with showReplyTo=true", () => {
    const replies = [
      makeSlot("child-of-hidden", "hidden-parent", 20),
      makeSlot("grandchild", "child-of-hidden", 30),
    ];

    const branches = buildReplyBranches("root", replies);
    expect(branches).toHaveLength(1);
    expect(branches[0].slot.id).toBe("child-of-hidden");
    expect(branches[0].showReplyTo).toBe(true);
    expect(branches[0].subReplies.map((s) => ({ id: s.slot.id, showReplyTo: s.showReplyTo }))).toEqual([
      { id: "grandchild", showReplyTo: false },
    ]);
  });
});

describe("countDescendantReplies", () => {
  it("counts all visible descendant replies across nested levels and excludes poll options and hidden posts", () => {
    const posts = [
      makeSlot("root", null, 0),
      makeSlot("poll-1", "root", 1, { content: "[[poll-option]] Yes" }),
      makeSlot("r1", "root", 10),
      makeSlot("r1a", "r1", 20),
      makeSlot("r1a1", "r1a", 30),
      makeSlot("r1-hidden", "r1", 35, { isHidden: true }),
      makeSlot("r2", "root", 40),
    ];

    const counts = countDescendantReplies(posts, isPollOptionContent);
    expect(counts.get("root")).toBe(4);
    expect(counts.get("r1")).toBe(2);
    expect(counts.get("r1a")).toBe(1);
    expect(counts.get("r2") ?? 0).toBe(0);
  });
});
