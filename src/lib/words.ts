/**
 * Curated phonetic-safe English words:
 * - Short (3-8 chars), vivid, easy to spell aloud across a room
 * - Avoids common homophones (night/knight, bare/bear, pear/pair, etc.)
 * - 198 adjectives x 274 nouns = 54,000+ clean combinations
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
  "amber", "alpine", "apricot", "arctic", "ashen", "astral", "autumn", "azure",
  "bamboo", "basalt", "breezy", "bright", "brisk", "bronze", "calico", "calm",
  "candid", "canyon", "cedar", "chalky", "chrome", "cinder", "citrus", "clean",
  "clear", "clever", "clover", "coastal", "cobalt", "copper", "coral", "cosmic",
  "cozy", "crimson", "crisp", "crystal", "curious", "dapper", "dawn", "delta",
  "denim", "desert", "dewy", "drift", "dusk", "eager", "earthy", "echo",
  "elder", "ember", "emerald", "fable", "faint", "fern", "festive", "fiery",
  "flint", "floral", "foggy", "fond", "forest", "fossil", "fresh", "frosty",
  "gentle", "gilded", "ginger", "glacial", "glassy", "gleam", "golden", "granite",
  "gravel", "harbor", "hazel", "heather", "hidden", "hollow", "honey", "humble",
  "indigo", "ivory", "jade", "jasper", "jolly", "juniper", "keen", "kelp",
  "kind", "lagoon", "lapis", "laurel", "lemon", "lilac", "linden", "linen",
  "lively", "lofty", "lucid", "lunar", "maple", "marble", "marine", "meadow",
  "mellow", "merry", "minty", "misty", "modern", "mossy", "muted", "myrtle",
  "nimble", "noble", "nordic", "ochre", "olive", "opal", "orchid", "outer",
  "paper", "pastel", "pebble", "pepper", "pine", "placid", "plum", "polar",
  "pollen", "poplar", "prairie", "prism", "quartz", "quiet", "radiant", "rainy",
  "rapid", "redwood", "ripple", "river", "roam", "rosy", "ruby", "russet",
  "rustic", "saffron", "sage", "sandy", "satin", "scarlet", "scenic", "serene",
  "shady", "shell", "sierra", "silent", "silky", "silver", "simple", "slate",
  "smooth", "snowy", "solar", "solid", "sonic", "spruce", "starry", "steady",
  "stellar", "stone", "stormy", "summer", "sunny", "swift", "tawny", "teal",
  "tender", "terra", "thistle", "tidal", "timber", "topaz", "tranquil", "tundra",
  "umber", "velvet", "verdant", "vernal", "vivid", "walnut", "warm", "willow",
  "windy", "winter", "witty", "woven", "zenith", "zephyr",
] as const;

export const NOUNS = [
  "acorn", "albatross", "alder", "anchor", "anemone", "antler", "anvil", "arch",
  "aspen", "atlas", "aurora", "badger", "banyan", "barge", "basin", "beacon",
  "beaver", "belfry", "berry", "birch", "bison", "blossom", "bobcat", "boulder",
  "branch", "bridge", "brook", "burrow", "cabin", "cactus", "cairn", "camel",
  "canopy", "canyon", "capstan", "cardinal", "caribou", "cascade", "cavern", "cedar",
  "chalet", "chamois", "cicada", "citadel", "cliff", "cloud", "clover", "comet",
  "compass", "condor", "coral", "cougar", "cove", "crane", "crater", "creek",
  "crest", "cricket", "crocus", "cypress", "dahlia", "delta", "dolphin", "dome",
  "dragon", "dune", "eagle", "eclipse", "egret", "elk", "ember", "estuary",
  "falcon", "fern", "ferry", "field", "finch", "fjord", "flame", "flamingo",
  "flint", "forest", "foundry", "fox", "gale", "garden", "garnet", "gazelle",
  "gecko", "geyser", "glacier", "glade", "gopher", "gorge", "granite", "grotto",
  "grove", "harbor", "hawk", "hearth", "hemlock", "heron", "hilltop", "horizon",
  "husky", "ibis", "iguana", "inlet", "island", "jackal", "jaguar", "jay",
  "jetty", "junco", "kestrel", "kettle", "kinglet", "kiwi", "koala", "lagoon",
  "lantern", "larch", "lark", "laurel", "ledger", "lemur", "leopard", "lichen",
  "lighthouse", "lilac", "linden", "lion", "lizard", "llama", "locket", "lodge",
  "lotus", "lynx", "magpie", "manta", "maple", "marlin", "marmot", "marsh",
  "martin", "meadow", "mesa", "meteor", "minnow", "monarch", "moose", "moss",
  "moth", "narwhal", "nebula", "nectar", "newt", "oak", "oasis", "ocelot",
  "octopus", "olive", "onyx", "orchid", "oriole", "osprey", "otter", "owl",
  "palace", "panda", "panther", "parlor", "parrot", "pasture", "pebble", "pelican",
  "penguin", "peony", "petal", "pheasant", "pigeon", "pillar", "pine", "plaza",
  "plover", "pocket", "pond", "poplar", "porch", "portal", "prairie", "prism",
  "puffin", "puma", "quail", "quarry", "quartz", "quiver", "rabbit", "raccoon",
  "radish", "raft", "raptor", "raven", "reef", "ridge", "river", "robin",
  "rook", "sable", "saddle", "salmon", "sandbar", "sapling", "satchel", "savanna",
  "schooner", "sequoia", "serval", "shale", "shelter", "shoal", "shrike", "sierra",
  "signal", "skiff", "skylark", "slate", "sloth", "sparrow", "spire", "spring",
  "spruce", "starling", "steeple", "stone", "stork", "stream", "summit", "sundial",
  "swallow", "swan", "sycamore", "talon", "tamarin", "tanager", "tapir", "tavern",
  "terrace", "thicket", "thrush", "timber", "toucan", "tower", "trail", "trestle",
  "trillium", "trout", "tulip", "tundra", "tunnel", "turtle", "valley", "vault",
  "vessel", "viaduct", "viper", "vireo", "voyager", "walrus", "warbler", "watch",
  "weasel", "whale", "wharf", "willow", "wombat", "wren", "yarrow", "yucca",
  "zebra", "zephyr",
] as const;

const SLUG_REGEX = /^[a-z]{2,20}-[a-z]{2,20}$/;

export function generateTwoWordSlug(): string {
  const adj = ADJECTIVES[secureRandomIndex(ADJECTIVES.length)];
  const noun = NOUNS[secureRandomIndex(NOUNS.length)];
  return `${adj}-${noun}`;
}

export function generateDefaultAuthorName(): string {
  const adj = ADJECTIVES[secureRandomIndex(ADJECTIVES.length)];
  const noun = NOUNS[secureRandomIndex(NOUNS.length)];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  return `${cap(adj)} ${cap(noun)}`;
}

/**
 * Normalizes messy human input like:
 * - "Amber Otter" -> "amber-otter"
 * - "https://geocache.app/amber-otter.md" -> "amber-otter"
 * - " /amber   otter/ " -> "amber-otter"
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

export function isValidSlug(slug: string): boolean {
  return SLUG_REGEX.test(slug);
}

export function formatSlugSpoken(slug: string): string {
  return slug.split("-").join(" ");
}
