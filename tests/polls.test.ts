import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatCacheAsMarkdown, formatCacheAsPlainText } from "@/lib/formatters";
import {
  computePollSummary,
  decodePollOption,
  encodePollOption,
  isPollOptionContent,
  partitionThreadChildren,
  sanitizePollOptions,
} from "@/lib/polls";
import {
  ApiError,
  createCache,
  createPost,
  getCacheView,
  joinCache,
  toggleVote,
  updateHostSettings,
  updateSlot,
} from "@/lib/store";
import type { PublicSlotView } from "@/lib/types";

function makeSlot(overrides: Partial<PublicSlotView> & { id: string }): PublicSlotView {
  return {
    displayName: "Host",
    colorId: "cobalt",
    content: "",
    originalContent: null,
    parentId: null,
    editedAt: null,
    isPublished: true,
    contentLength: 0,
    isMasked: false,
    isMine: false,
    isHost: false,
    isAgent: false,
    isHidden: false,
    voteCount: 0,
    votedByMe: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("Twitter-style poll helpers", () => {
  it("encodes, detects, and decodes poll option markers", () => {
    const encoded = encodePollOption("  Ship   today  ");
    expect(isPollOptionContent(encoded)).toBe(true);
    expect(decodePollOption(encoded)).toBe("Ship today");
    expect(isPollOptionContent("Normal reply")).toBe(false);
  });

  it("deduplicates, trims, and caps sanitized poll options at 4", () => {
    expect(
      sanitizePollOptions(["  Yes ", "yes", "", "No", "Maybe", "Later", "Extra"])
    ).toEqual(["Yes", "No", "Maybe", "Later"]);
  });

  it("partitions direct poll option children from normal replies", () => {
    const opt2 = makeSlot({
      id: "opt-2",
      parentId: "root",
      content: encodePollOption("Option B"),
      createdAt: "2026-01-01T00:00:02.000Z",
    });
    const opt1 = makeSlot({
      id: "opt-1",
      parentId: "root",
      content: encodePollOption("Option A"),
      createdAt: "2026-01-01T00:00:01.000Z",
    });
    const reply = makeSlot({
      id: "reply-1",
      parentId: "root",
      content: "Great question!",
      createdAt: "2026-01-01T00:00:03.000Z",
    });
    const nested = makeSlot({
      id: "reply-2",
      parentId: "reply-1",
      content: encodePollOption("Not a root poll option"),
      createdAt: "2026-01-01T00:00:04.000Z",
    });

    const { pollOptions, replies } = partitionThreadChildren("root", [
      opt2,
      reply,
      opt1,
      nested,
    ]);
    expect(pollOptions.map((o) => o.id)).toEqual(["opt-1", "opt-2"]);
    expect(replies.map((r) => r.id)).toEqual(["reply-1", "reply-2"]);
  });

  it("computes percentages, totals, leader flags, and user selection", () => {
    const opt1 = makeSlot({
      id: "o1",
      parentId: "root",
      content: encodePollOption("Fast"),
      voteCount: 3,
      votedByMe: true,
    });
    const opt2 = makeSlot({
      id: "o2",
      parentId: "root",
      content: encodePollOption("Thorough"),
      voteCount: 1,
      votedByMe: false,
    });

    const summary = computePollSummary([opt1, opt2]);
    expect(summary.totalVotes).toBe(4);
    expect(summary.myVotedOptionId).toBe("o1");
    expect(summary.options).toEqual([
      expect.objectContaining({ label: "Fast", votes: 3, percent: 75, votedByMe: true, isLeader: true }),
      expect.objectContaining({ label: "Thorough", votes: 1, percent: 25, votedByMe: false, isLeader: false }),
    ]);
  });
});

describe("poll store integration", () => {
  let directory = "";

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "geocache-poll-"));
    vi.stubEnv("GEOCACHE_LOCAL_STORE_PATH", join(directory, "store.json"));
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it("creates poll posts and enforces single-choice switching across poll options", async () => {
    const cache = await createCache({
      slug: "silver-lynx",
      prompt: "Ship tonight?",
      pollOptions: ["Ship now", "Wait till morning"],
      maxVotesPerAuthor: 1,
    });

    const root = cache.view.slots.find((s) => s.parentId === null)!;
    const { pollOptions } = partitionThreadChildren(
      root.id,
      cache.view.slots.filter((s) => s.parentId === root.id)
    );
    expect(pollOptions.map((o) => decodePollOption(o.content))).toEqual([
      "Ship now",
      "Wait till morning",
    ]);

    const voter = await joinCache("silver-lynx", {}, { displayName: "Voter" });
    const voterAuth = { authorToken: voter.authorToken };

    const firstVote = await toggleVote("silver-lynx", voterAuth, pollOptions[0].id);
    expect(firstVote.slots.find((s) => s.id === pollOptions[0].id)?.voteCount).toBe(1);
    expect(firstVote.myVotesUsed).toBe(1);

    // Switching to option 2 replaces option 1 cleanly even with maxVotesPerAuthor = 1
    const switched = await toggleVote("silver-lynx", voterAuth, pollOptions[1].id);
    expect(switched.slots.find((s) => s.id === pollOptions[0].id)?.voteCount).toBe(0);
    expect(switched.slots.find((s) => s.id === pollOptions[1].id)?.voteCount).toBe(1);
    expect(switched.myVotesUsed).toBe(1);

    // Creating a second poll via createPost attaches option children cleanly
    const secondPoll = await createPost("silver-lynx", voterAuth, {
      content: "Pick a snack",
      pollOptions: ["Tacos", "Ramen", "Pizza"],
    });
    const secondChildren = secondPoll.view.slots.filter((s) => s.parentId === secondPoll.postId);
    expect(secondChildren.map((s) => decodePollOption(s.content))).toEqual([
      "Tacos",
      "Ramen",
      "Pizza",
    ]);
  });

  it("blocks spoofed poll option markers, replies/edits on poll options, and cascades hide to poll options", async () => {
    const cache = await createCache({
      slug: "amber-crane",
      prompt: "Launch day?",
      pollOptions: ["Tuesday", "Thursday"],
    });
    const hostAuth = { authorToken: cache.authorToken, hostToken: cache.hostToken };
    const root = cache.view.slots.find((s) => s.parentId === null)!;
    const pollOptions = cache.view.slots.filter((s) => s.parentId === root.id);
    expect(pollOptions).toHaveLength(2);

    const guest = await joinCache("amber-crane", {}, { displayName: "Guest" });
    const guestAuth = { authorToken: guest.authorToken };

    // Rejects user-supplied raw [[poll-option]] prefix on createPost
    await expect(
      createPost("amber-crane", guestAuth, {
        parentId: root.id,
        content: encodePollOption("Injected option"),
      })
    ).rejects.toSatisfy((err: unknown) => err instanceof ApiError && err.status === 400);

    // Rejects replying directly to a poll option slot
    await expect(
      createPost("amber-crane", guestAuth, {
        parentId: pollOptions[0].id,
        content: "Replying to option",
      })
    ).rejects.toSatisfy((err: unknown) => err instanceof ApiError && err.status === 400);

    // Rejects editing a poll option slot directly
    await expect(
      updateSlot("amber-crane", hostAuth, {
        postId: pollOptions[0].id,
        content: "Edited option",
      })
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ApiError && err.status === 403 && err.code === "POLL_OPTION_IMMUTABLE"
    );

    // Rejects editing a regular post to start with [[poll-option]]
    const normalPost = await createPost("amber-crane", guestAuth, {
      content: "Normal discussion post",
    });
    await expect(
      updateSlot("amber-crane", guestAuth, {
        postId: normalPost.postId,
        content: encodePollOption("Turned into option"),
      })
    ).rejects.toSatisfy((err: unknown) => err instanceof ApiError && err.status === 400);

    // Hiding the poll root cascades hide to its poll option children and omits them from exports
    const afterHide = await updateHostSettings(
      "amber-crane",
      { hostToken: cache.hostToken },
      { hideSlotId: root.id }
    );
    const hiddenOptions = afterHide.slots.filter((s) => s.parentId === root.id);
    expect(hiddenOptions.every((s) => s.isHidden)).toBe(true);

    const publicRes = await getCacheView("amber-crane", {});
    expect(publicRes.status).toBe("ok");
    if (publicRes.status === "ok") {
      expect(publicRes.view.slots.some((s) => s.id === root.id)).toBe(false);
      expect(publicRes.view.slots.some((s) => s.parentId === root.id)).toBe(false);

      const md = formatCacheAsMarkdown(publicRes.view);
      const txt = formatCacheAsPlainText(publicRes.view);
      expect(md).not.toContain("Tuesday");
      expect(md).not.toContain("[[poll-option]]");
      expect(txt).not.toContain("Thursday");
      expect(txt).not.toContain("[[poll-option]]");
      expect(md).toContain("Normal discussion post");
    }
  });
});
