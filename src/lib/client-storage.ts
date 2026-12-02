export interface StoredCacheCredentials {
  authorToken?: string;
  hostToken?: string;
  pin?: string;
}

const CRED_PREFIX = "geocache:cred:";
const LEGACY_RECENT_KEY = "geocache:recent:v1";
const PREF_NAME_KEY = "geocache:preferred-name";
const PREF_AVATAR_KEY = "geocache:preferred-avatar";
const THEME_KEY = "geocache:theme";
const JOIN_SOUND_KEY = "geocache:join-sound";

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function loadCacheCredentials(slug: string): StoredCacheCredentials {
  if (!hasStorage()) return {};
  try {
    const raw = window.localStorage.getItem(`${CRED_PREFIX}${slug}`);
    if (!raw) return {};
    return JSON.parse(raw) as StoredCacheCredentials;
  } catch {
    return {};
  }
}

export function saveCacheCredentials(
  slug: string,
  patch: StoredCacheCredentials
): StoredCacheCredentials {
  const existing = loadCacheCredentials(slug);
  const merged: StoredCacheCredentials = { ...existing, ...patch };
  if (hasStorage()) {
    try {
      window.localStorage.setItem(`${CRED_PREFIX}${slug}`, JSON.stringify(merged));
    } catch {
      // ignore quota errors
    }
  }
  return merged;
}

export function clearCachePin(slug: string): void {
  clearCacheCredentialField(slug, "pin");
}

export function clearCacheCredentialField(
  slug: string,
  field: keyof StoredCacheCredentials
): void {
  const existing = loadCacheCredentials(slug);
  if (!(field in existing)) return;
  delete existing[field];
  if (hasStorage()) {
    try {
      window.localStorage.setItem(`${CRED_PREFIX}${slug}`, JSON.stringify(existing));
    } catch {
      // ignore
    }
  }
}

export function clearCacheCredentials(slug: string): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.removeItem(`${CRED_PREFIX}${slug}`);
  } catch {
    // ignore
  }
}

export function purgeLegacyRecentHistory(): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.removeItem(LEGACY_RECENT_KEY);
  } catch {
    // ignore
  }
}

export function loadPreferredName(): string {
  if (!hasStorage()) return "";
  try {
    return window.localStorage.getItem(PREF_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePreferredName(name: string): void {
  if (!hasStorage()) return;
  try {
    const trimmed = name.trim();
    if (trimmed) {
      window.localStorage.setItem(PREF_NAME_KEY, trimmed.slice(0, 40));
    }
  } catch {
    // ignore
  }
}

export function loadPreferredAvatar(): string {
  if (!hasStorage()) return "";
  try {
    return window.localStorage.getItem(PREF_AVATAR_KEY) ?? "";
  } catch {
    return "";
  }
}

export function savePreferredAvatar(avatarId: string): void {
  if (!hasStorage()) return;
  try {
    const trimmed = avatarId.trim();
    if (trimmed) {
      window.localStorage.setItem(PREF_AVATAR_KEY, trimmed.slice(0, 40));
    }
  } catch {
    // ignore
  }
}

export function getActiveTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";
}

export function setActiveTheme(next: "light" | "dark"): "light" | "dark" {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", next);
  }
  if (hasStorage()) {
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore
    }
  }
  return next;
}

export function toggleActiveTheme(): "light" | "dark" {
  return setActiveTheme(getActiveTheme() === "dark" ? "light" : "dark");
}

export function getJoinSoundEnabled(): boolean {
  if (!hasStorage()) return true;
  try {
    return window.localStorage.getItem(JOIN_SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setJoinSoundEnabled(enabled: boolean): boolean {
  if (hasStorage()) {
    try {
      window.localStorage.setItem(JOIN_SOUND_KEY, enabled ? "on" : "off");
    } catch {
      // ignore quota errors
    }
  }
  return enabled;
}

export function toggleJoinSoundEnabled(): boolean {
  return setJoinSoundEnabled(!getJoinSoundEnabled());
}
