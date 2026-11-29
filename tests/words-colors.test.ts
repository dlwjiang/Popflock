import { describe, expect, it } from "vitest";
import { AUTHOR_COLORS, pickNextColorId } from "@/lib/colors";
import type { AuthorColorId } from "@/lib/types";
import { ADJECTIVES, NOUNS, generateTwoWordSlug, isValidSlug, normalizeSlug } from "@/lib/words";

describe("two-word slugs", () => {
  it.each([
    [" Amber Otter ", "amber-otter"],
    [" /AmBer   __--Otter/ ", "amber-otter"],
    ["https://geocache.app/AMBER-OTTER.md?format=md#notes", "amber-otter"],
    ["https://geocache.app/api/caches/Amber-Otter.json?pin=1234", "amber-otter"],
    ["/api/caches/amber-otter.txt", "amber-otter"],
    ["___", ""],
  ])("normalizes %j to %j", (input, expected) => {
    expect(normalizeSlug(input)).toBe(expected);
    expect(normalizeSlug(expected)).toBe(expected);
  });

  it.each(["amber-otter", "ab-cd", `${"a".repeat(20)}-${"b".repeat(20)}`])(
    "accepts %j",
    (slug) => expect(isValidSlug(slug)).toBe(true)
  );

  it.each([
    "", "amber", "amber-river-otter", "amber--otter", "Amber-otter",
    "amber otter", "amber_otter", "amber-otter2", "a-otter", " amber-otter",
    `${"a".repeat(21)}-otter`,
  ])("rejects %j", (slug) => {
    expect(isValidSlug(slug)).toBe(false);
  });

  it("generates valid adjective–noun pairs from the word lists", () => {
    for (let i = 0; i < 32; i++) {
      const slug = generateTwoWordSlug();
      expect(isValidSlug(slug)).toBe(true);
      const [adjective, noun] = slug.split("-");
      expect(ADJECTIVES).toContain(adjective);
      expect(NOUNS).toContain(noun);
    }
  });
});

describe("participant colors", () => {
  it("assigns distinct colors across the first 12 participants", () => {
    const assigned: AuthorColorId[] = [];
    for (let i = 0; i < 12; i++) {
      const next = pickNextColorId(assigned);
      expect(assigned).not.toContain(next);
      assigned.push(next);
    }
    expect(new Set(assigned)).toEqual(new Set(AUTHOR_COLORS.map(({ id }) => id)));
  });

  it("reuses least-used colors when the palette is exhausted", () => {
    const palette = AUTHOR_COLORS.map(({ id }) => id);
    const assigned = [...palette];
    const reused: AuthorColorId[] = [];
    for (let i = 0; i < palette.length; i++) {
      const next = pickNextColorId(assigned);
      expect(palette).toContain(next);
      expect(reused).not.toContain(next);
      assigned.push(next);
      reused.push(next);
    }
    expect(new Set(reused)).toEqual(new Set(palette));
  });
});
