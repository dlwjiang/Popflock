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
  it("exposes exactly 24 unique avatars (18 human critters + 6 agent mini-bots)", () => {
    expect(AVATAR_COUNT).toBe(24);
    expect(AVATARS).toHaveLength(24);
    expect(HUMAN_AVATARS).toHaveLength(18);
    expect(AGENT_AVATARS).toHaveLength(6);

    const ids = new Set(AVATARS.map((a) => a.id));
    expect(ids.size).toBe(24);
  });

  it("backs every avatar with an existing WebP asset in public/avatars", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    for (const avatar of AVATARS) {
      expect(avatar.src.startsWith("/avatars/")).toBe(true);
      const diskPath = path.join(publicDir, avatar.src.slice(1));
      expect(fs.existsSync(diskPath), `missing ${diskPath}`).toBe(true);
      expect(fs.statSync(diskPath).size).toBeGreaterThan(1000);
    }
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

  it("validates and sanitizes explicit avatar selections", () => {
    expect(isValidAvatarId("corgi")).toBe(true);
    expect(isValidAvatarId("compass-bot")).toBe(true);
    expect(isValidAvatarId("unknown-animal")).toBe(false);
    expect(isValidAvatarId(null)).toBe(false);

    expect(sanitizeAvatarId("  Red-Panda ")).toBe("red-panda");
    expect(sanitizeAvatarId("not-real")).toBeNull();
    expect(sanitizeAvatarId("")).toBeNull();
  });
});
