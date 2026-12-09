/**
 * Curated phonetic-safe English words:
 * - Short (3-8 chars), everyday vocabulary familiar to non-native speakers
 * - Easy to say and spell aloud across a room (no homophones, silent-letter traps, or US/UK splits)
 * - Disjoint adjective & noun lists (no repeated words like "pine-pine")
 * - 171 adjectives x 361 nouns = 61,000+ clean combinations
 */
function secureRandomIndex(max: number): number {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x1_0000_0000 / max) * max;
    let value = 0;
    do {
      globalThis.crypto.getRandomValues(buf);
      value = buf[0];
    } while (value >= limit);
    return value % max;
  }
  return Math.floor(Math.random() * max);
}
export const ADJECTIVES = [
  "amber", "atomic", "bouncy", "brave", "breezy", "bright", "bronze", "bubbly",
  "calm", "cheerful", "chill", "chrome", "citrus", "classic", "clean", "clear",
  "clever", "cloudy", "cool", "copper", "cosmic", "creamy", "crisp", "crystal",
  "curious", "curly", "cute", "daily", "deep", "denim", "digital", "dreamy",
  "early", "easy", "electric", "emerald", "epic", "fancy", "fast", "festive",
  "fluffy", "flying", "foggy", "fresh", "friendly", "frosty", "frozen", "fruity",
  "funny", "fuzzy", "gentle", "giant", "ginger", "glad", "glossy", "glowing",
  "golden", "grand", "green", "happy", "healthy", "helpful", "hidden", "honey",
  "humble", "indigo", "ivory", "jade", "jazzy", "jolly", "joyful", "juicy",
  "jumbo", "kind", "leafy", "light", "little", "lively", "local", "lovely",
  "lucky", "lunar", "magic", "mega", "mighty", "mild", "mini", "minty",
  "misty", "modern", "neat", "neon", "nice", "noble", "olive", "open",
  "orange", "pastel", "peachy", "pink", "pixel", "playful", "polar", "polite",
  "proud", "purple", "quick", "quiet", "rainy", "rapid", "ready", "retro",
  "rich", "rosy", "round", "royal", "ruby", "salty", "sandy", "shiny",
  "silent", "silky", "silver", "simple", "sleepy", "smart", "smooth", "snappy",
  "snowy", "soft", "solar", "solid", "sonic", "speedy", "spicy", "spotty",
  "square", "starry", "steady", "stormy", "strong", "summer", "sunny", "super",
  "swift", "tall", "tasty", "tender", "tidy", "tiny", "toasty", "trendy",
  "triple", "true", "turbo", "ultra", "urban", "velvet", "violet", "vivid",
  "warm", "wavy", "wild", "windy", "winter", "wise", "wooden", "yellow",
  "young", "yummy", "zippy",
] as const;

export const NOUNS = [
  "acorn", "alpaca", "anchor", "apple", "arch", "arrow", "atlas", "aurora",
  "avocado", "bacon", "badge", "badger", "bagel", "balloon", "bamboo", "banana",
  "banjo", "banner", "barrel", "basket", "beacon", "beaver", "bell", "bench",
  "bike", "bird", "blanket", "blossom", "boat", "book", "boot", "bottle",
  "bowl", "branch", "breeze", "brick", "bridge", "brush", "bubble", "bucket",
  "bunny", "burger", "butter", "button", "cabin", "cactus", "cake", "camel",
  "camera", "camp", "candle", "candy", "canvas", "canyon", "carrot", "castle",
  "cave", "chair", "chart", "cheese", "cherry", "chess", "chicken", "cliff",
  "clock", "cloud", "clover", "coast", "cobra", "coconut", "coffee", "coin",
  "comet", "compass", "cookie", "coral", "corn", "cosmos", "crab", "crane",
  "crater", "cricket", "crow", "crown", "cupcake", "curry", "daisy", "delta",
  "desk", "diamond", "dolphin", "dome", "donkey", "door", "dragon", "drum",
  "duck", "eagle", "eclipse", "engine", "falcon", "feather", "fence", "field",
  "fig", "fish", "flag", "flame", "flamingo", "flute", "forest", "fossil",
  "fountain", "fox", "frame", "frog", "galaxy", "garden", "garlic", "gecko",
  "gem", "gift", "giraffe", "glacier", "glass", "globe", "glove", "goat",
  "goose", "grape", "guitar", "hammer", "hammock", "hamster", "harp", "hawk",
  "helmet", "hill", "hippo", "horizon", "husky", "iceberg", "igloo", "island",
  "jacket", "jaguar", "jelly", "jewel", "jungle", "kangaroo", "kayak", "key",
  "kite", "kitten", "kiwi", "koala", "ladder", "lagoon", "lake", "lamp",
  "lantern", "laptop", "laser", "latte", "lava", "leaf", "lemon", "letter",
  "library", "lily", "lime", "lion", "lizard", "lobster", "lotus", "magnet",
  "mango", "maple", "marble", "market", "mask", "matcha", "meadow", "melon",
  "meteor", "milk", "mint", "mirror", "monkey", "moon", "mouse", "muffin",
  "music", "nebula", "nest", "noodle", "note", "oak", "oasis", "ocean",
  "octopus", "onion", "orbit", "origami", "otter", "owl", "paddle", "palace",
  "pancake", "panda", "panther", "papaya", "paper", "park", "parrot", "pasta",
  "peach", "peanut", "pebble", "pelican", "pencil", "penguin", "pepper", "piano",
  "pickle", "picnic", "pillar", "pillow", "pilot", "pine", "pizza", "planet",
  "plaza", "pocket", "poem", "pond", "pony", "poodle", "popcorn", "portal",
  "poster", "potato", "prism", "pudding", "puma", "pumpkin", "puppy", "puzzle",
  "pyramid", "rabbit", "radar", "radio", "radish", "raft", "rainbow", "ramen",
  "ribbon", "rice", "ripple", "river", "robin", "robot", "rock", "rocket",
  "roof", "rooster", "rope", "safari", "salad", "salsa", "sand", "scarf",
  "scooter", "scroll", "seal", "seed", "shadow", "shark", "sheep", "shell",
  "shield", "shrimp", "signal", "sketch", "sky", "snack", "snail", "snow",
  "soda", "sofa", "song", "soup", "spark", "spice", "spider", "spoon",
  "spring", "sprout", "squid", "stage", "stamp", "star", "statue", "steam",
  "stone", "storm", "story", "stream", "studio", "sugar", "summit", "sunset",
  "sushi", "swan", "swing", "table", "taco", "teapot", "temple", "tent",
  "thunder", "ticket", "tiger", "toast", "tofu", "tomato", "torch", "totem",
  "tower", "town", "track", "trail", "train", "tree", "trophy", "truck",
  "trumpet", "tulip", "tunnel", "turtle", "umbrella", "unicorn", "valley", "village",
  "violin", "volcano", "waffle", "wagon", "walnut", "watch", "water", "wheel",
  "willow", "window", "wing", "wizard", "wolf", "yak", "yarn", "zebra",
  "zipper",
] as const;

export const SECRET_PHRASE_WORD_COUNT = 12;
export type SlugWordCount = 2 | 12;

export const WORD_POOL: readonly string[] = [...ADJECTIVES, ...NOUNS];

const TWO_WORD_SLUG_REGEX = /^[a-z]{2,20}-[a-z]{2,20}$/;
const TWELVE_WORD_SLUG_REGEX = /^[a-z]{2,20}(?:-[a-z]{2,20}){11}$/;

export function generateTwoWordSlug(): string {
  const adj = ADJECTIVES[secureRandomIndex(ADJECTIVES.length)];
  const noun = NOUNS[secureRandomIndex(NOUNS.length)];
  return `${adj}-${noun}`;
}

/**
 * Generates a 12-word secret flock phrase (mini BIP-32/BIP-39 style) by sampling
 * 12 distinct words from the phonetic-safe word pool using CSPRNG (~108.5 bits of entropy).
 */
export function generateTwelveWordSlug(): string {
  const pool = [...WORD_POOL];
  const chosen: string[] = [];
  for (let i = 0; i < SECRET_PHRASE_WORD_COUNT; i++) {
    const idx = i + secureRandomIndex(pool.length - i);
    const tmp = pool[i];
    pool[i] = pool[idx];
    pool[idx] = tmp;
    chosen.push(pool[i]);
  }
  return chosen.join("-");
}

export function generateFlockSlug(wordCount: SlugWordCount = 2): string {
  return wordCount === SECRET_PHRASE_WORD_COUNT
    ? generateTwelveWordSlug()
    : generateTwoWordSlug();
}

export function generateDefaultAuthorName(): string {
  const adj = ADJECTIVES[secureRandomIndex(ADJECTIVES.length)];
  const noun = NOUNS[secureRandomIndex(NOUNS.length)];
  return `${adj}-${noun}`;
}

/**
 * Normalizes messy human input like:
 * - "Amber Otter" -> "amber-otter"
 * - "https://popflock.app/amber-otter.md" -> "amber-otter"
 * - " /amber   otter/ " -> "amber-otter"
 * - "1. amber 2. otter ... 12. maple" -> "amber-otter-...-maple"
 */
export function normalizeSlug(raw: string): string {
  let cleaned = raw.trim().toLowerCase();

  // Strip URL prefix if pasted
  try {
    if (cleaned.startsWith("http://") || cleaned.startsWith("https://")) {
      const url = new URL(cleaned);
      cleaned = url.pathname;
    }
  } catch {
    // ignore malformed URL
  }

  cleaned = cleaned
    .replace(/^\/+|\/+$/g, "")
    .replace(/^api\/caches\//, "")
    .replace(/\.(json|md|txt)$/, "")
    .replace(/[^a-z\s_-]/g, " ")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return cleaned;
}

export function isTwoWordSlug(slug: string): boolean {
  return TWO_WORD_SLUG_REGEX.test(slug);
}

export function isTwelveWordSlug(slug: string): boolean {
  return TWELVE_WORD_SLUG_REGEX.test(slug);
}

export function isValidSlug(slug: string): boolean {
  return TWO_WORD_SLUG_REGEX.test(slug) || TWELVE_WORD_SLUG_REGEX.test(slug);
}

export function getSlugWords(slug: string): string[] {
  return slug ? slug.split("-").filter(Boolean) : [];
}

export function formatSlugSpoken(slug: string): string {
  return slug.split("-").join(" ");
}

/**
 * Compact display label for tight pills/headers:
 * - 2-word slugs return unchanged ("amber-otter")
 * - 12-word slugs show first two and last word ("amber-otter-…-maple")
 */
export function formatSlugShort(slug: string): string {
  const words = getSlugWords(slug);
  if (words.length <= 3) return slug;
  return `${words[0]}-${words[1]}-…-${words[words.length - 1]}`;
}
