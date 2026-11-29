import { describe, expect, it } from "vitest";
import { computeRedlineDiff, formatRedlineForMarkdown, hasRedlineEdits, tokenizeForRedline } from "@/lib/redline";

describe("redlines", () => {
  it("replaces entire English words while preserving surrounding text", () => {
    expect(computeRedlineDiff("Take the northern route.", "Take the southern route.")).toEqual([
      { type: "equal", text: "Take the " },
      { type: "del", text: "northern" },
      { type: "ins", text: "southern" },
      { type: "equal", text: " route." },
    ]);
  });

  it("diffs Chinese text at character level", () => {
    expect(computeRedlineDiff("我们走北门。", "我们走南门。")).toEqual([
      { type: "equal", text: "我们走" },
      { type: "del", text: "北" },
      { type: "ins", text: "南" },
      { type: "equal", text: "门。" },
    ]);
  });

  it("handles word and character changes in mixed English and Chinese", () => {
    expect(computeRedlineDiff("Meet at 北门", "Wait at 南门")).toEqual([
      { type: "del", text: "Meet" },
      { type: "ins", text: "Wait" },
      { type: "equal", text: " at " },
      { type: "del", text: "北" },
      { type: "ins", text: "南" },
      { type: "equal", text: "门" },
    ]);
  });

  it("represents deletions and insertions, including completely cleared text", () => {
    expect(computeRedlineDiff("Old plan", "")).toEqual([{ type: "del", text: "Old plan" }]);
    expect(computeRedlineDiff("", "New plan")).toEqual([{ type: "ins", text: "New plan" }]);
    expect(computeRedlineDiff("Plan today", "Plan for today")).toEqual([
      { type: "equal", text: "Plan " },
      { type: "ins", text: "for " },
      { type: "equal", text: "today" },
    ]);
  });

  it("preserves line boundaries and normalizes CRLF for comparison", () => {
    expect(computeRedlineDiff("Start\r\nOld route\r\nEnd", "Start\nNew route\nEnd")).toEqual([
      { type: "equal", text: "Start\n" },
      { type: "del", text: "Old" },
      { type: "ins", text: "New" },
      { type: "equal", text: " route\nEnd" },
    ]);
    expect(hasRedlineEdits("One\r\nTwo", "One\nTwo")).toBe(false);
    expect(hasRedlineEdits(null, "New")).toBe(false);
    expect(hasRedlineEdits(undefined, "New")).toBe(false);
    expect(hasRedlineEdits("Old", "")).toBe(true);
  });

  it("formats redlines with strike and addition markers on each changed line", () => {
    expect(formatRedlineForMarkdown("Old plan", "New plan")).toBe("~~Old~~{+New+} plan");
    expect(formatRedlineForMarkdown("Plan now", "Plan")).toBe("Plan ~~now~~");
    expect(formatRedlineForMarkdown("One\nTwo", "")).toBe("~~One~~\n~~Two~~");
    expect(formatRedlineForMarkdown("", "One\nTwo")).toBe("{+One+}\n{+Two+}");
    expect(formatRedlineForMarkdown("Same", "Same")).toBe("Same");
  });

  it("preserves Unicode whitespace losslessly and diffs single-char edits in long CJK paragraphs", () => {
    const sample = "Alpha\u00A0Beta\u3000Gamma";
    expect(tokenizeForRedline(sample).join("")).toBe(sample);
    const prefix = "一".repeat(320);
    const suffix = "二".repeat(320);
    expect(computeRedlineDiff(`${prefix}北${suffix}`, `${prefix}南${suffix}`)).toEqual([
      { type: "equal", text: prefix },
      { type: "del", text: "北" },
      { type: "ins", text: "南" },
      { type: "equal", text: suffix },
    ]);
  });

  it("falls back to line-level diffs for large unmatched regions", () => {
    const original = "old alpha ".repeat(350).trim();
    const current = "new beta ".repeat(350).trim();
    expect(computeRedlineDiff(`Start\n${original}\nKeep\nEnd`, `Start\n${current}\nKeep\nEnd`)).toEqual([
      { type: "equal", text: "Start\n" },
      { type: "del", text: original },
      { type: "ins", text: current },
      { type: "equal", text: "\nKeep\nEnd" },
    ]);
  });
});
