import { describe, expect, it } from "vitest";
import {
  buildMorphFrameRuns,
  computeMorphDuration,
  nearChar,
  splitMorphParagraphs,
  stripMarkdownForMorph,
  toChars,
} from "@/lib/text-morph";

describe("Linotype text morph engine", () => {
  it("picks silhouette-close neighbors for letters, digits, and CJK, while preserving punctuation", () => {
    const lower = nearChar("a", 7);
    expect(lower).toMatch(/^[eoau]$/);

    const upper = nearChar("A", 7);
    expect(upper).toMatch(/^[EOAU]$/);

    const digit = nearChar("5", 3);
    expect(digit).toMatch(/^[0-9]$/);
    expect(digit).not.toBe("5");

    const zh = nearChar("思", 5);
    expect(zh).toMatch(/^[\u4e00-\u9fff]$/);
    expect(zh).not.toBe("思");

    expect(nearChar("!", 2)).toBeNull();
    expect(nearChar(" ", 2)).toBeNull();
  });

  it("streams from empty to exact target text at progress=1 with zero active runs", () => {
    const target = toChars("Hello amber-otter, 今天上线 18ms!");
    const midRuns = buildMorphFrameRuns([], target, 0.5, 4);
    expect(midRuns.some((r) => r.kind === "active")).toBe(true);
    expect(midRuns.some((r) => r.kind === "static")).toBe(true);

    const finalRuns = buildMorphFrameRuns([], target, 1, 10);
    expect(finalRuns.every((r) => r.kind === "static")).toBe(true);
    expect(finalRuns.map((r) => r.text).join("")).toBe(target.join(""));
  });

  it("morphs smoothly when shrinking from longer text to shorter text", () => {
    const prev = toChars("This is a much longer original message that will contract.");
    const next = toChars("Short reply.");
    const midRuns = buildMorphFrameRuns(prev, next, 0.35, 3);
    const midLen = midRuns.reduce((sum, r) => sum + toChars(r.text).length, 0);
    expect(midLen).toBeGreaterThan(next.length);
    expect(midLen).toBeLessThan(prev.length);

    const endRuns = buildMorphFrameRuns(prev, next, 1, 12);
    expect(endRuns.map((r) => r.text).join("")).toBe("Short reply.");
  });

  it("strips lightweight markdown delimiters for clean preview frames", () => {
    expect(
      stripMarkdownForMorph("## Heading\n**bold** and *italic* with `code` and [link](https://example.com)")
    ).toBe("Heading\nbold and italic with code and link");
  });

  it("splits runs into paragraphs on newlines and bounds duration", () => {
    const paragraphs = splitMorphParagraphs([
      { kind: "static", text: "Line one\n\nLine two" },
      { kind: "active", text: " morph", localP: 0.4 },
    ]);
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0][0].text).toBe("Line one");
    expect(paragraphs[1].map((r) => r.text).join("")).toBe("Line two morph");

    expect(computeMorphDuration(0, 10)).toBeGreaterThanOrEqual(580);
    expect(computeMorphDuration(0, 5000)).toBeLessThanOrEqual(1300);
  });
});
