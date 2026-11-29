import type { AuthorColor, AuthorColorId } from "./types";

export const AUTHOR_COLORS: readonly AuthorColor[] = [
  {
    id: "terracotta",
    label: "Terracotta",
    hex: "#C85A32",
    softBg: "#FDF3EF",
    border: "#EDBFA9",
    text: "#9A3F1F",
    darkSoftBg: "#2E1C16",
    darkBorder: "#6E3522",
    darkText: "#F2A88B",
  },
  {
    id: "cobalt",
    label: "Cobalt",
    hex: "#2563EB",
    softBg: "#EFF6FF",
    border: "#BFDBFE",
    text: "#1D4ED8",
    darkSoftBg: "#172136",
    darkBorder: "#274378",
    darkText: "#93C5FD",
  },
  {
    id: "emerald",
    label: "Emerald",
    hex: "#0F8B6D",
    softBg: "#ECFDF7",
    border: "#A7E8D4",
    text: "#0B6B53",
    darkSoftBg: "#132924",
    darkBorder: "#1E5949",
    darkText: "#7CE0C3",
  },
  {
    id: "amber",
    label: "Amber",
    hex: "#C9820B",
    softBg: "#FFFBEB",
    border: "#F6D58E",
    text: "#965E05",
    darkSoftBg: "#2D2312",
    darkBorder: "#6B4E16",
    darkText: "#F7CE6D",
  },
  {
    id: "plum",
    label: "Plum",
    hex: "#863BA5",
    softBg: "#FAF2FD",
    border: "#DEC1EB",
    text: "#6B2B86",
    darkSoftBg: "#26182E",
    darkBorder: "#542B68",
    darkText: "#D6A8EB",
  },
  {
    id: "teal",
    label: "Teal",
    hex: "#0E7C90",
    softBg: "#EEFAFC",
    border: "#A8DCE6",
    text: "#0B5F70",
    darkSoftBg: "#12262B",
    darkBorder: "#1D515E",
    darkText: "#7CD3E3",
  },
  {
    id: "crimson",
    label: "Crimson",
    hex: "#C7324F",
    softBg: "#FEF2F4",
    border: "#F5B8C4",
    text: "#9B2039",
    darkSoftBg: "#2E171C",
    darkBorder: "#6C2535",
    darkText: "#F299AB",
  },
  {
    id: "indigo",
    label: "Indigo",
    hex: "#4B4CE0",
    softBg: "#F2F2FE",
    border: "#C7C8F9",
    text: "#3838B5",
    darkSoftBg: "#1C1C36",
    darkBorder: "#3A3B82",
    darkText: "#A9AAFA",
  },
  {
    id: "olive",
    label: "Olive",
    hex: "#6B7C1E",
    softBg: "#F7F9EC",
    border: "#D4DF9E",
    text: "#505D13",
    darkSoftBg: "#232714",
    darkBorder: "#4B561B",
    darkText: "#C7D874",
  },
  {
    id: "magenta",
    label: "Magenta",
    hex: "#B83280",
    softBg: "#FDF2F8",
    border: "#F2B8DA",
    text: "#912363",
    darkSoftBg: "#2D1724",
    darkBorder: "#66234B",
    darkText: "#EE9BCE",
  },
  {
    id: "slate",
    label: "Slate",
    hex: "#475569",
    softBg: "#F4F6F9",
    border: "#CBD5E1",
    text: "#334155",
    darkSoftBg: "#1D222A",
    darkBorder: "#3D4756",
    darkText: "#CBD5E1",
  },
  {
    id: "ochre",
    label: "Ochre",
    hex: "#A86224",
    softBg: "#FCF5EE",
    border: "#E8C6A7",
    text: "#824917",
    darkSoftBg: "#2A1F15",
    darkBorder: "#613C1B",
    darkText: "#E5B486",
  },
] as const;

const COLOR_MAP = new Map<AuthorColorId, AuthorColor>(
  AUTHOR_COLORS.map((c) => [c.id, c])
);

export function getAuthorColor(colorId: AuthorColorId): AuthorColor {
  return COLOR_MAP.get(colorId) ?? AUTHOR_COLORS[0];
}

const SLUG_HINT_COLOR_MAP: Readonly<Record<string, AuthorColorId>> = {
  amber: "amber",
  apricot: "terracotta",
  autumn: "terracotta",
  cedar: "emerald",
  cobalt: "cobalt",
  copper: "terracotta",
  coral: "crimson",
  crimson: "crimson",
  emerald: "emerald",
  fern: "emerald",
  forest: "emerald",
  gold: "amber",
  golden: "amber",
  harbor: "teal",
  indigo: "indigo",
  jade: "emerald",
  lagoon: "teal",
  lavender: "plum",
  meadow: "olive",
  moss: "olive",
  ochre: "ochre",
  olive: "olive",
  orchid: "magenta",
  pine: "emerald",
  plum: "plum",
  river: "teal",
  rose: "magenta",
  ruby: "crimson",
  rust: "terracotta",
  sage: "olive",
  sapphire: "cobalt",
  scarlet: "crimson",
  silver: "cobalt",
  solar: "amber",
  sunset: "terracotta",
  teal: "teal",
  velvet: "plum",
  violet: "indigo",
};

const VIBRANT_ROOM_COLORS = AUTHOR_COLORS.filter((c) => c.id !== "slate");

/**
 * Returns a deterministic, curated stamp accent color for a two-word slug.
 * Prefers natural word-to-hue hints (e.g. "amber-otter" -> amber) and falls
 * back to a stable FNV-1a hash across the vibrant ink palette.
 */
export function getSlugAccentColor(slug: string): AuthorColor {
  const normalized = slug.trim().toLowerCase();
  const words = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  for (const word of words) {
    const hinted = SLUG_HINT_COLOR_MAP[word];
    if (hinted) {
      return getAuthorColor(hinted);
    }
  }

  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % VIBRANT_ROOM_COLORS.length;
  return VIBRANT_ROOM_COLORS[index] ?? AUTHOR_COLORS[0];
}

/**
 * Picks an unused immutable color for a new participant in a cache.
 * Falls back to least-used color when more than 12 participants join.
 */
export function pickNextColorId(existingColorIds: AuthorColorId[]): AuthorColorId {
  const counts = new Map<AuthorColorId, number>();
  for (const c of AUTHOR_COLORS) {
    counts.set(c.id, 0);
  }
  for (const id of existingColorIds) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  let minCount = Infinity;
  for (const count of counts.values()) {
    if (count < minCount) minCount = count;
  }

  const candidates = AUTHOR_COLORS.filter((c) => (counts.get(c.id) ?? 0) === minCount);
  const index = Math.floor(Math.random() * candidates.length);
  return candidates[index]?.id ?? AUTHOR_COLORS[0].id;
}
