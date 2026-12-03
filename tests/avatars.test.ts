import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AGENT_AVATARS,
  AVATARS,
  AVATAR_COUNT,
  HUMAN_AVATARS,
  getAvatarById,
  getAvatarForAuthor,
  isValidAvatarId,
  sanitizeAvatarId,
} from "@/lib/avatars";

describe("avatar sprite set", () => {
  it("exposes exactly 48 unique avatars (36 human critters + 12 agent mini-bots)", () => {
    expect(AVATAR_COUNT).toBe(48);
    expect(AVATARS).toHaveLength(48);
    expect(HUMAN_AVATARS).toHaveLength(36);
    expect(AGENT_AVATARS).toHaveLength(12);

    const ids = new Set(AVATARS.map((a) => a.id));
    expect(ids.size).toBe(48);
  });

  it("backs every avatar with an existing WebP asset in public/avatars with no orphan files", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    const expectedFiles = new Set<string>();
    for (const avatar of AVATARS) {
      expect(avatar.src.startsWith("/avatars/")).toBe(true);
      const diskPath = path.join(publicDir, avatar.src.slice(1));
      expect(fs.existsSync(diskPath), `missing ${diskPath}`).toBe(true);
      expect(fs.statSync(diskPath).size).toBeGreaterThan(1000);
      expectedFiles.add(path.basename(diskPath));
    }

    const actualFiles = fs
      .readdirSync(path.join(publicDir, "avatars"))
      .filter((name) => name.endsWith(".webp"));
    expect(new Set(actualFiles)).toEqual(expectedFiles);
  });

  it("assigns deterministic avatars per author seed separated by human vs agent pool", () => {
    const first = getAvatarForAuthor("slot-author-42", false);
    const repeat = getAvatarForAuthor("slot-author-42", false);
    expect(first.id).toBe(repeat.id);
    expect(first.kind).toBe("human");

    const bot = getAvatarForAuthor("slot-agent-7", true);
    expect(bot.kind).toBe("agent");
    expect(getAvatarById(bot.id)).toEqual(bot);
  });

  it("maps legacy or unknown avatar IDs deterministically across the current set", () => {
    const fallbackHumanA = getAvatarById("legacy-unicorn");
    const fallbackHumanB = getAvatarById("legacy-unicorn");
    expect(fallbackHumanA).toEqual(fallbackHumanB);
    expect(fallbackHumanA.kind).toBe("human");

    const fallbackBot = getAvatarById("legacy-fax-bot");
    expect(fallbackBot.kind).toBe("agent");
  });

  it("validates and sanitizes explicit avatar selections", () => {
    expect(isValidAvatarId("corgi")).toBe(true);
    expect(isValidAvatarId("axolotl")).toBe(true);
    expect(isValidAvatarId("compass-bot")).toBe(true);
    expect(isValidAvatarId("cassette-bot")).toBe(true);
    expect(isValidAvatarId("unknown-animal")).toBe(false);
    expect(isValidAvatarId(null)).toBe(false);

    expect(sanitizeAvatarId("  Red-Panda ")).toBe("red-panda");
    expect(sanitizeAvatarId("not-real")).toBeNull();
    expect(sanitizeAvatarId("")).toBeNull();
  });
});
