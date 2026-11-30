import { describe, expect, it } from "vitest";
import { findShortcodeTrigger, searchEmojis } from "@/lib/emojis";
import { computeRedlineDiff, tokenizeForRedline } from "@/lib/redline";
import { toChars } from "@/lib/text-morph";

describe("emoji search and shortcode triggers", () => {
  it("finds emojis by English shortcode, label, and Chinese keywords", () => {
    expect(searchEmojis("fire")[0]?.emoji).toBe("🔥");
    expect(searchEmojis("火").some((item) => item.emoji === "🔥")).toBe(true);
    expect(searchEmojis("robot").some((item) => item.emoji === "🤖")).toBe(true);
    expect(searchEmojis("飞鸟").some((item) => item.emoji === "🕊️")).toBe(true);
  });

  it("detects :shortcode triggers at the caret without matching URLs or mid-word colons", () => {
    const trigger = findShortcodeTrigger("Shipping now :rock", "Shipping now :rock".length);
    expect(trigger).not.toBeNull();
    expect(trigger?.query).toBe("rock");
    expect(trigger?.start).toBe(13);
    expect(trigger?.end).toBe(18);
    expect(trigger?.matches[0]?.emoji).toBe("🚀");

    expect(findShortcodeTrigger("https://popflock.app", "https://popflock.app".length)).toBeNull();
    expect(findShortcodeTrigger("foo:fire", "foo:fire".length)).toBeNull();
    expect(findShortcodeTrigger(":f", 2)).toBeNull();
  });

  it("preserves complex emoji graphemes in text-morph and redline diffs", () => {
    expect(toChars("Hi 🕊️👨‍💻🔥")).toEqual(["H", "i", " ", "🕊️", "👨‍💻", "🔥"]);

    const tokens = tokenizeForRedline("ship 🔥🚀");
    expect(tokens).toEqual(["ship", " ", "🔥", "🚀"]);

    const diff = computeRedlineDiff("ship 🔥🚀", "ship 🔥🎉");
    expect(diff).toEqual([
      { type: "equal", text: "ship 🔥" },
      { type: "del", text: "🚀" },
      { type: "ins", text: "🎉" },
    ]);
  });
});
