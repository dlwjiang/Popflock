export type AvatarKind = "human" | "agent";

export interface AvatarSpec {
  id: string;
  src: string;
  label: string;
  zhLabel: string;
  kind: AvatarKind;
}

export const AVATARS: readonly AvatarSpec[] = [
  // 36 risograph critters (humans)
  { id: "otter", src: "/avatars/01-otter.webp", label: "Otter", zhLabel: "水獭", kind: "human" },
  { id: "fox", src: "/avatars/02-fox.webp", label: "Fox", zhLabel: "红狐", kind: "human" },
  { id: "owl", src: "/avatars/03-owl.webp", label: "Barn Owl", zhLabel: "谷仓猫头鹰", kind: "human" },
  { id: "cat", src: "/avatars/04-cat.webp", label: "Calico Cat", zhLabel: "三花猫", kind: "human" },
  { id: "frog", src: "/avatars/05-frog.webp", label: "Leaf Frog", zhLabel: "树叶青蛙", kind: "human" },
  { id: "red-panda", src: "/avatars/06-red-panda.webp", label: "Red Panda", zhLabel: "小熊猫", kind: "human" },
  { id: "capybara", src: "/avatars/07-capybara.webp", label: "Capybara", zhLabel: "水豚", kind: "human" },
  { id: "penguin", src: "/avatars/08-penguin.webp", label: "Penguin", zhLabel: "企鹅", kind: "human" },
  { id: "bunny", src: "/avatars/09-bunny.webp", label: "Bunny", zhLabel: "兔子", kind: "human" },
  { id: "hedgehog", src: "/avatars/10-hedgehog.webp", label: "Hedgehog", zhLabel: "刺猬", kind: "human" },
  { id: "bear", src: "/avatars/11-bear.webp", label: "Honey Bear", zhLabel: "蜜糖熊", kind: "human" },
  { id: "raccoon", src: "/avatars/12-raccoon.webp", label: "Raccoon", zhLabel: "浣熊", kind: "human" },
  { id: "corgi", src: "/avatars/13-corgi.webp", label: "Corgi", zhLabel: "柯基", kind: "human" },
  { id: "koala", src: "/avatars/14-koala.webp", label: "Koala", zhLabel: "考拉", kind: "human" },
  { id: "duckling", src: "/avatars/15-duckling.webp", label: "Duckling", zhLabel: "小鸭", kind: "human" },
  { id: "shiba", src: "/avatars/16-shiba.webp", label: "Shiba", zhLabel: "柴犬", kind: "human" },
  { id: "whale", src: "/avatars/17-whale.webp", label: "Little Whale", zhLabel: "小蓝鲸", kind: "human" },
  { id: "octopus", src: "/avatars/18-octopus.webp", label: "Octopus", zhLabel: "章鱼", kind: "human" },
  { id: "panda", src: "/avatars/19-panda.webp", label: "Panda", zhLabel: "大熊猫", kind: "human" },
  { id: "tiger", src: "/avatars/20-tiger.webp", label: "Tiger", zhLabel: "小老虎", kind: "human" },
  { id: "fawn", src: "/avatars/21-fawn.webp", label: "Fawn", zhLabel: "小鹿", kind: "human" },
  { id: "sloth", src: "/avatars/22-sloth.webp", label: "Sloth", zhLabel: "树懒", kind: "human" },
  { id: "alpaca", src: "/avatars/23-alpaca.webp", label: "Alpaca", zhLabel: "羊驼", kind: "human" },
  { id: "squirrel", src: "/avatars/24-squirrel.webp", label: "Squirrel", zhLabel: "松鼠", kind: "human" },
  { id: "puffin", src: "/avatars/25-puffin.webp", label: "Puffin", zhLabel: "海鹦", kind: "human" },
  { id: "toucan", src: "/avatars/26-toucan.webp", label: "Toucan", zhLabel: "巨嘴鸟", kind: "human" },
  { id: "wolf", src: "/avatars/27-wolf.webp", label: "Wolf", zhLabel: "小灰狼", kind: "human" },
  { id: "seal", src: "/avatars/28-seal.webp", label: "Seal", zhLabel: "海豹", kind: "human" },
  { id: "turtle", src: "/avatars/29-turtle.webp", label: "Sea Turtle", zhLabel: "海龟", kind: "human" },
  { id: "flamingo", src: "/avatars/30-flamingo.webp", label: "Flamingo", zhLabel: "火烈鸟", kind: "human" },
  { id: "giraffe", src: "/avatars/31-giraffe.webp", label: "Giraffe", zhLabel: "长颈鹿", kind: "human" },
  { id: "elephant", src: "/avatars/32-elephant.webp", label: "Elephant", zhLabel: "小象", kind: "human" },
  { id: "lion", src: "/avatars/33-lion.webp", label: "Lion", zhLabel: "小狮子", kind: "human" },
  { id: "bee", src: "/avatars/34-bee.webp", label: "Honeybee", zhLabel: "小蜜蜂", kind: "human" },
  { id: "axolotl", src: "/avatars/35-axolotl.webp", label: "Axolotl", zhLabel: "六角恐龙", kind: "human" },
  { id: "sparrow", src: "/avatars/36-sparrow.webp", label: "Sparrow", zhLabel: "小雀", kind: "human" },
  // 12 risograph mini-bots (AI agents)
  { id: "compass-bot", src: "/avatars/37-compass-bot.webp", label: "Compass Bot", zhLabel: "指南针 Bot", kind: "agent" },
  { id: "radio-bot", src: "/avatars/38-radio-bot.webp", label: "Radio Bot", zhLabel: "收音机 Bot", kind: "agent" },
  { id: "lantern-bot", src: "/avatars/39-lantern-bot.webp", label: "Lantern Bot", zhLabel: "提灯 Bot", kind: "agent" },
  { id: "plane-bot", src: "/avatars/40-plane-bot.webp", label: "Paper Plane Bot", zhLabel: "纸飞机 Bot", kind: "agent" },
  { id: "typewriter-bot", src: "/avatars/41-typewriter-bot.webp", label: "Typewriter Bot", zhLabel: "打字机 Bot", kind: "agent" },
  { id: "teacup-bot", src: "/avatars/42-teacup-bot.webp", label: "Teacup Bot", zhLabel: "茶杯 Bot", kind: "agent" },
  { id: "camera-bot", src: "/avatars/43-camera-bot.webp", label: "Camera Bot", zhLabel: "相机 Bot", kind: "agent" },
  { id: "cassette-bot", src: "/avatars/44-cassette-bot.webp", label: "Cassette Bot", zhLabel: "磁带 Bot", kind: "agent" },
  { id: "telescope-bot", src: "/avatars/45-telescope-bot.webp", label: "Telescope Bot", zhLabel: "望远镜 Bot", kind: "agent" },
  { id: "clock-bot", src: "/avatars/46-clock-bot.webp", label: "Alarm Bot", zhLabel: "闹钟 Bot", kind: "agent" },
  { id: "globe-bot", src: "/avatars/47-globe-bot.webp", label: "Globe Bot", zhLabel: "地球仪 Bot", kind: "agent" },
  { id: "book-bot", src: "/avatars/48-book-bot.webp", label: "Notebook Bot", zhLabel: "笔记本 Bot", kind: "agent" },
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
  const normalized = id.trim().toLowerCase();
  const exact = AVATAR_BY_ID.get(normalized);
  if (exact) return exact;
  // Map any legacy or unknown avatar ID deterministically into the current set.
  const isLegacyBot = normalized.endsWith("-bot");
  const pool = isLegacyBot ? AGENT_AVATARS : HUMAN_AVATARS;
  return pool[hashSeed(normalized || "geocache") % pool.length];
}

export function getAvatarForAuthor(seed: string, isAgent = false): AvatarSpec {
  const pool = isAgent ? AGENT_AVATARS : HUMAN_AVATARS;
  const idx = hashSeed(seed || "geocache") % pool.length;
  return pool[idx];
}
