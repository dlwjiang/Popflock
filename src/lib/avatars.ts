export type AvatarKind = "human" | "agent";

export interface AvatarSpec {
  id: string;
  src: string;
  label: string;
  zhLabel: string;
  kind: AvatarKind;
}

export const AVATARS: readonly AvatarSpec[] = [
  // 18 cozy storybook critters (humans)
  { id: "otter", src: "/avatars/01-otter.webp", label: "Otter", zhLabel: "水獭", kind: "human" },
  { id: "fox", src: "/avatars/02-fox.webp", label: "Fox", zhLabel: "红狐", kind: "human" },
  { id: "owl", src: "/avatars/03-owl.webp", label: "Barn Owl", zhLabel: "谷仓猫头鹰", kind: "human" },
  { id: "cat", src: "/avatars/04-cat.webp", label: "Calico Cat", zhLabel: "三花猫", kind: "human" },
  { id: "frog", src: "/avatars/05-frog.webp", label: "Leaf Frog", zhLabel: "树叶青蛙", kind: "human" },
  { id: "red-panda", src: "/avatars/06-red-panda.webp", label: "Red Panda", zhLabel: "小熊猫", kind: "human" },
  { id: "hedgehog", src: "/avatars/07-hedgehog.webp", label: "Hedgehog", zhLabel: "刺猬", kind: "human" },
  { id: "bear", src: "/avatars/08-bear.webp", label: "Honey Bear", zhLabel: "蜜糖熊", kind: "human" },
  { id: "penguin", src: "/avatars/09-penguin.webp", label: "Penguin", zhLabel: "企鹅", kind: "human" },
  { id: "capybara", src: "/avatars/10-capybara.webp", label: "Capybara", zhLabel: "水豚", kind: "human" },
  { id: "raccoon", src: "/avatars/11-raccoon.webp", label: "Raccoon", zhLabel: "浣熊", kind: "human" },
  { id: "corgi", src: "/avatars/12-corgi.webp", label: "Corgi", zhLabel: "柯基", kind: "human" },
  { id: "bunny", src: "/avatars/13-bunny.webp", label: "Bunny", zhLabel: "兔子", kind: "human" },
  { id: "koala", src: "/avatars/14-koala.webp", label: "Koala", zhLabel: "考拉", kind: "human" },
  { id: "duckling", src: "/avatars/15-duckling.webp", label: "Duckling", zhLabel: "小鸭", kind: "human" },
  { id: "shiba", src: "/avatars/16-shiba.webp", label: "Shiba", zhLabel: "柴犬", kind: "human" },
  { id: "whale", src: "/avatars/17-whale.webp", label: "Little Whale", zhLabel: "小蓝鲸", kind: "human" },
  { id: "octopus", src: "/avatars/18-octopus.webp", label: "Octopus", zhLabel: "章鱼", kind: "human" },
  // 6 archival mini-bots (AI agents)
  { id: "compass-bot", src: "/avatars/19-compass-bot.webp", label: "Compass Bot", zhLabel: "指南针 Bot", kind: "agent" },
  { id: "radio-bot", src: "/avatars/20-radio-bot.webp", label: "Radio Bot", zhLabel: "收音机 Bot", kind: "agent" },
  { id: "lantern-bot", src: "/avatars/21-lantern-bot.webp", label: "Lantern Bot", zhLabel: "提灯 Bot", kind: "agent" },
  { id: "plane-bot", src: "/avatars/22-plane-bot.webp", label: "Paper Plane Bot", zhLabel: "纸飞机 Bot", kind: "agent" },
  { id: "typewriter-bot", src: "/avatars/23-typewriter-bot.webp", label: "Typewriter Bot", zhLabel: "打字机 Bot", kind: "agent" },
  { id: "teacup-bot", src: "/avatars/24-teacup-bot.webp", label: "Teacup Bot", zhLabel: "茶杯 Bot", kind: "agent" },
] as const;

export const HUMAN_AVATARS: readonly AvatarSpec[] = AVATARS.filter(
  (avatar) => avatar.kind === "human"
);

export const AGENT_AVATARS: readonly AvatarSpec[] = AVATARS.filter(
  (avatar) => avatar.kind === "agent"
);

export const AVATAR_COUNT = AVATARS.length;

const AVATAR_BY_ID = new Map<string, AvatarSpec>(
  AVATARS.map((avatar) => [avatar.id, avatar])
);

function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function isValidAvatarId(id: string | null | undefined): id is string {
  return typeof id === "string" && AVATAR_BY_ID.has(id);
}

export function sanitizeAvatarId(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  return AVATAR_BY_ID.has(trimmed) ? trimmed : null;
}

export function getAvatarById(id: string): AvatarSpec {
  return AVATAR_BY_ID.get(id) ?? AVATARS[0];
}

export function getAvatarForAuthor(seed: string, isAgent = false): AvatarSpec {
  const pool = isAgent ? AGENT_AVATARS : HUMAN_AVATARS;
  const idx = hashSeed(seed || "geocache") % pool.length;
  return pool[idx];
}
