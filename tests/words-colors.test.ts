import { describe, expect, it } from "vitest";
import { AUTHOR_COLORS, getSlugAccentColor, pickNextColorId } from "@/lib/colors";
import type { AuthorColorId } from "@/lib/types";
import {
  ADJECTIVES,
  NOUNS,
  WORD_POOL,
  formatSlugShort,
  generateDefaultAuthorName,
  generateFlockSlug,
  generateTwelveWordSlug,
  generateTwoWordSlug,
  isTwelveWordSlug,
  isTwoWordSlug,
  isValidSlug,
  normalizeSlug,
} from "@/lib/words";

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

  it("keeps adjective and noun lists clean, unique, short, and disjoint", () => {
    const adjSet = new Set<string>(ADJECTIVES);
    const nounSet = new Set<string>(NOUNS);
    expect(adjSet.size).toBe(ADJECTIVES.length);
    expect(nounSet.size).toBe(NOUNS.length);
    for (const word of [...ADJECTIVES, ...NOUNS]) {
      expect(word).toMatch(/^[a-z]{3,8}$/);
    }
    for (const adj of ADJECTIVES) {
      expect(nounSet.has(adj)).toBe(false);
    }
  });

  it("generates valid 12-word mini BIP-32 secret slugs from the phonetic pool", () => {
    const sample12 = "amber-otter-cedar-fin-maple-harbor-crisp-lynx-velvet-pine-solar-kite";
    expect(isValidSlug(sample12)).toBe(true);
    expect(isTwelveWordSlug(sample12)).toBe(true);
    expect(isTwoWordSlug(sample12)).toBe(false);
    expect(formatSlugShort(sample12)).toBe("amber-otter-…-kite");
    expect(formatSlugShort("amber-otter")).toBe("amber-otter");

    // Accepts numbered BIP-32 paste format and URLs
    const numbered =
      "1. Amber 2. Otter 3. Cedar 4. Fin\n5. Maple 6. Harbor 7. Crisp 8. Lynx\n9. Velvet 10. Pine 11. Solar 12. Kite";
    expect(normalizeSlug(numbered)).toBe(sample12);
    expect(normalizeSlug(`https://popflock.test/${sample12}.md`)).toBe(sample12);

    // Rejects 11-word and 13-word slugs
    const words = sample12.split("-");
    expect(isValidSlug(words.slice(0, 11).join("-"))).toBe(false);
    expect(isValidSlug([...words, "brook"].join("-"))).toBe(false);

    const poolSet = new Set<string>(WORD_POOL);
    for (let i = 0; i < 16; i++) {
      const slug = generateTwelveWordSlug();
      expect(isValidSlug(slug)).toBe(true);
      expect(isTwelveWordSlug(slug)).toBe(true);
      const parts = slug.split("-");
      expect(parts).toHaveLength(12);
      expect(new Set(parts).size).toBe(12);
      for (const word of parts) {
        expect(poolSet.has(word)).toBe(true);
      }
    }

    expect(isTwoWordSlug(generateFlockSlug(2))).toBe(true);
    expect(isTwelveWordSlug(generateFlockSlug(12))).toBe(true);
  });

  it("generates hyphenated one-block default author names", () => {
    for (let i = 0; i < 32; i++) {
      const name = generateDefaultAuthorName();
      expect(name).not.toContain(" ");
      expect(isValidSlug(name)).toBe(true);
      const [adjective, noun] = name.split("-");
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

  it("picks deterministic curated accent colors from two-word slugs", () => {
    expect(getSlugAccentColor("amber-otter").id).toBe("amber");
    expect(getSlugAccentColor("silver-lynx").id).toBe("cobalt");
    expect(getSlugAccentColor("velvet-pine").id).toBe("plum");
    const a = getSlugAccentColor("quiet-harbor");
    const b = getSlugAccentColor("quiet-harbor");
    expect(a.id).toBe(b.id);
    const hashed = getSlugAccentColor("crisp-kite");
    expect(hashed.id).not.toBe("slate");
    expect(getSlugAccentColor("crisp-kite").id).toBe(hashed.id);
  });
});
