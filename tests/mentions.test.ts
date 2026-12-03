import { describe, expect, it } from "vitest";
import {
  buildMentionRegex,
  buildRoomMentions,
  findMentionTrigger,
  mentionTargetFromColorId,
  searchMentionCandidates,
  splitMentions,
  type MentionCandidate,
} from "@/lib/mentions";
import type { PublicSlotView } from "@/lib/types";

describe("regex mention matching", () => {
  const targets = [
    mentionTargetFromColorId("amber-otter", "terracotta"),
    mentionTargetFromColorId("amber-otter-2", "cobalt"),
    mentionTargetFromColorId("fox", "emerald"),
    mentionTargetFromColorId("a", "plum"),
    mentionTargetFromColorId("小狐狸", "amber"),
  ];

  it("matches hyphenated names with or without @ and case-insensitively", () => {
    const segments = splitMentions(
      "Hey @amber-otter, ask AMBER-OTTER about the latency.",
      targets
    );
    expect(
      segments.map((s) => (s.type === "mention" ? [s.text, s.target.name] : s.text))
    ).toEqual([
      "Hey ",
      ["@amber-otter", "amber-otter"],
      ", ask ",
      ["AMBER-OTTER", "amber-otter"],
      " about the latency.",
    ]);
  });

  it("prefers longest matching name before shorter prefixes", () => {
    const segments = splitMentions(
      "Ping @amber-otter-2 and amber-otter.",
      targets
    );
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions.map((m) => [m.text, m.target.name])).toEqual([
      ["@amber-otter-2", "amber-otter-2"],
      ["amber-otter", "amber-otter"],
    ]);
  });

  it("enforces ASCII word/hyphen boundaries and skips email domains", () => {
    const segments = splitMentions(
      "firefox super-amber-otter amber-otter-extra hi@fox.dev fox!",
      targets
    );
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions.map((m) => [m.text, m.target.name])).toEqual([["fox", "fox"]]);
  });

  it("requires explicit @ for single-character ASCII names", () => {
    const segments = splitMentions("a quick note for @a please", targets);
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions.map((m) => [m.text, m.target.name])).toEqual([["@a", "a"]]);
  });

  it("matches CJK names inside continuous Chinese sentences", () => {
    const segments = splitMentions("同意小狐狸和@小狐狸的方案。", targets);
    const mentions = segments.filter((s) => s.type === "mention");
    expect(mentions.map((m) => [m.text, m.target.name])).toEqual([
      ["小狐狸", "小狐狸"],
      ["@小狐狸", "小狐狸"],
    ]);
  });

  it("returns null regex when no valid targets exist", () => {
    expect(buildMentionRegex([])).toBeNull();
    expect(splitMentions("hello world", [])).toEqual([
      { type: "text", text: "hello world" },
    ]);
  });

  it("collects unique non-hidden participants in buildRoomMentions", () => {
    const slots: Pick<PublicSlotView, "displayName" | "colorId" | "isHidden">[] = [
      { displayName: "amber-otter", colorId: "terracotta", isHidden: false },
      { displayName: "AMBER-OTTER", colorId: "slate", isHidden: false },
      { displayName: "hidden-owl", colorId: "plum", isHidden: true },
      { displayName: "cobalt-fox", colorId: "cobalt", isHidden: false },
    ];
    const roomMentions = buildRoomMentions(slots, {
      displayName: "sage-heron",
      colorId: "emerald",
    });
    expect(roomMentions.map((m) => m.name)).toEqual([
      "sage-heron",
      "amber-otter",
      "cobalt-fox",
    ]);
  });

  it("resets cached regex state cleanly across repeated calls with the same targets", () => {
    const first = splitMentions("Ping @amber-otter and fox!", targets);
    const second = splitMentions("Ping @amber-otter and fox!", targets);
    expect(second).toEqual(first);
    expect(second.filter((s) => s.type === "mention").map((m) => m.text)).toEqual([
      "@amber-otter",
      "fox",
    ]);
  });
});

describe("@mention autocomplete search and triggers", () => {
  const candidates: MentionCandidate[] = [
    {
      authorId: "me",
      displayName: "self-user",
      colorId: "slate",
      avatarId: null,
      isAgent: false,
      isHost: true,
      isMine: true,
      lastActiveMs: 5000,
    },
    {
      authorId: "bot-listening",
      displayName: "scout-bot",
      colorId: "cobalt",
      avatarId: null,
      isAgent: true,
      agentStatus: "listening",
      isHost: false,
      isMine: false,
      lastActiveMs: 2000,
    },
    {
      authorId: "human-thread",
      displayName: "amber-otter",
      colorId: "terracotta",
      avatarId: null,
      isAgent: false,
      isHost: false,
      isMine: false,
      lastActiveMs: 1000,
    },
    {
      authorId: "human-recent",
      displayName: "fox",
      colorId: "emerald",
      avatarId: null,
      isAgent: false,
      isHost: false,
      isMine: false,
      lastActiveMs: 4000,
    },
    {
      authorId: "cjk-member",
      displayName: "小狐狸",
      colorId: "amber",
      avatarId: null,
      isAgent: false,
      isHost: false,
      isMine: false,
      lastActiveMs: 3000,
    },
  ];

  it("excludes self on empty query and ranks thread participants > listening bots > recent members", () => {
    const results = searchMentionCandidates("", candidates, {
      priorityAuthorIds: new Set(["human-thread"]),
    });
    expect(results.map((c) => c.authorId)).toEqual([
      "human-thread",
      "bot-listening",
      "human-recent",
      "cjk-member",
    ]);
  });

  it("ranks exact > prefix > substring matches and allows matching self when explicitly typed", () => {
    const exact = searchMentionCandidates("fox", candidates);
    expect(exact.map((c) => c.authorId)).toEqual(["human-recent"]);

    const selfTyped = searchMentionCandidates("self", candidates);
    expect(selfTyped.map((c) => c.authorId)).toEqual(["me"]);
  });

  it("detects @mention trigger at start, after whitespace, and after CJK punctuation", () => {
    const startTrigger = findMentionTrigger("@", 1, candidates);
    expect(startTrigger?.start).toBe(0);
    expect(startTrigger?.end).toBe(1);
    expect(startTrigger?.query).toBe("");
    expect(startTrigger?.matches.length).toBeGreaterThan(0);

    const midTrigger = findMentionTrigger("Hey @sc", 7, candidates);
    expect(midTrigger?.start).toBe(4);
    expect(midTrigger?.end).toBe(7);
    expect(midTrigger?.matches.map((m) => m.displayName)).toEqual(["scout-bot"]);

    const cjkTrigger = findMentionTrigger("问一下（@小", 6, candidates);
    expect(cjkTrigger?.matches.map((m) => m.displayName)).toEqual(["小狐狸"]);
  });

  it("ignores email addresses and returns null when no candidate matches", () => {
    expect(findMentionTrigger("send to hi@fox", 14, candidates)).toBeNull();
    expect(findMentionTrigger("hello @zzzzz", 12, candidates)).toBeNull();
  });
});
