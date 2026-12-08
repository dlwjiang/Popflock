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
const BROWSER_NOTIFY_KEY = "popflock:browser-notify:v1";
const LAST_READ_PREFIX = "popflock:last-read:";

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

export function clearAllStoredHostTokens(): void {
  if (!hasStorage()) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(CRED_PREFIX)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as StoredCacheCredentials;
        if (!parsed || typeof parsed !== "object" || !("hostToken" in parsed)) {
          continue;
        }
        delete parsed.hostToken;
        if (Object.keys(parsed).length === 0) {
          window.localStorage.removeItem(key);
        } else {
          window.localStorage.setItem(key, JSON.stringify(parsed));
        }
      } catch {
        // ignore malformed entry
      }
    }
  } catch {
    // ignore storage errors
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

export function getBrowserNotifyEnabled(): boolean {
  if (!hasStorage()) return false;
  try {
    return window.localStorage.getItem(BROWSER_NOTIFY_KEY) === "on";
  } catch {
    return false;
  }
}

export function setBrowserNotifyEnabled(enabled: boolean): boolean {
  if (hasStorage()) {
    try {
      window.localStorage.setItem(BROWSER_NOTIFY_KEY, enabled ? "on" : "off");
    } catch {
      // ignore quota errors
    }
  }
  return enabled;
}

export function loadRoomLastReadAt(slug: string): string | null {
  if (!hasStorage() || !slug) return null;
  try {
    const raw = window.localStorage.getItem(`${LAST_READ_PREFIX}${slug}`);
    if (!raw || Number.isNaN(Date.parse(raw))) return null;
    return raw;
  } catch {
    return null;
  }
}

export function saveRoomLastReadAt(slug: string, iso: string): void {
  if (!hasStorage() || !slug || !iso || Number.isNaN(Date.parse(iso))) return;
  try {
    const existing = loadRoomLastReadAt(slug);
    if (existing && Date.parse(existing) >= Date.parse(iso)) return;
    window.localStorage.setItem(`${LAST_READ_PREFIX}${slug}`, iso);
  } catch {
    // ignore quota errors
  }
}

export function hasRoomUnreadActivity(slug: string, updatedAtIso: string): boolean {
  const lastRead = loadRoomLastReadAt(slug);
  if (!lastRead) return false;
  const lastReadMs = Date.parse(lastRead);
  const updatedMs = Date.parse(updatedAtIso);
  if (!Number.isFinite(lastReadMs) || !Number.isFinite(updatedMs)) return false;
  return updatedMs > lastReadMs + 1_000;
}

export interface LocalBrowserDataExport {
  exportedAt: string;
  storageOrigin: string;
  preferences: {
    preferredName: string | null;
    preferredAvatar: string | null;
    theme: string | null;
    locale: string | null;
    joinSound: string | null;
    recentEmojis: string[];
    consent: unknown;
  };
  localFlockSessions: Array<{
    slug: string;
    hasAuthorToken: boolean;
    hasHostToken: boolean;
    hasSavedPin: boolean;
  }>;
}

/**
 * Exports a safe summary of Popflock local browser storage (GDPR transparency for guests).
 * Raw room secrets (authorToken / hostToken / PIN) are omitted by default so downloaded
 * files cannot accidentally leak room host credentials if shared.
 */
export function exportLocalBrowserData(): LocalBrowserDataExport {
  const origin =
    typeof window !== "undefined" && window.location ? window.location.origin : "";
  const localFlockSessions: LocalBrowserDataExport["localFlockSessions"] = [];

  let preferredName: string | null = null;
  let preferredAvatar: string | null = null;
  let theme: string | null = null;
  let locale: string | null = null;
  let joinSound: string | null = null;
  let recentEmojis: string[] = [];
  let consent: unknown = null;

  if (hasStorage()) {
    try {
      preferredName = window.localStorage.getItem(PREF_NAME_KEY);
      preferredAvatar = window.localStorage.getItem(PREF_AVATAR_KEY);
      theme = window.localStorage.getItem(THEME_KEY);
      locale = window.localStorage.getItem("geocache:locale");
      joinSound = window.localStorage.getItem(JOIN_SOUND_KEY);

      const rawEmojis = window.localStorage.getItem("popflock:recent-emojis:v1");
      if (rawEmojis) {
        const parsed = JSON.parse(rawEmojis);
        if (Array.isArray(parsed)) {
          recentEmojis = parsed.filter((item): item is string => typeof item === "string");
        }
      }

      const rawConsent = window.localStorage.getItem("popflock:consent:v1");
      if (rawConsent) {
        consent = JSON.parse(rawConsent);
      }

      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key || !key.startsWith(CRED_PREFIX)) continue;
        const slug = key.slice(CRED_PREFIX.length);
        const cred = loadCacheCredentials(slug);
        localFlockSessions.push({
          slug,
          hasAuthorToken: Boolean(cred.authorToken),
          hasHostToken: Boolean(cred.hostToken),
          hasSavedPin: Boolean(cred.pin),
        });
      }
      localFlockSessions.sort((a, b) => a.slug.localeCompare(b.slug));
    } catch {
      // ignore storage read errors
    }
  }

  return {
    exportedAt: new Date().toISOString(),
    storageOrigin: origin,
    preferences: {
      preferredName,
      preferredAvatar,
      theme,
      locale,
      joinSound,
      recentEmojis,
      consent,
    },
    localFlockSessions,
  };
}

/**
 * Removes all Popflock / Geocache keys from browser localStorage and sessionStorage.
 * Optionally preserves the user's GDPR consent choice so the banner doesn't immediately reappear.
 */
export function clearAllLocalBrowserData(options?: { preserveConsent?: boolean }): number {
  let removed = 0;
  const preserveConsent = options?.preserveConsent ?? true;

  if (hasStorage()) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (!key) continue;
        if (preserveConsent && key === "popflock:consent:v1") continue;
        if (key.startsWith("geocache:") || key.startsWith("popflock:")) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        window.localStorage.removeItem(key);
        removed += 1;
      }
    } catch {
      // ignore
    }
  }

  if (typeof window !== "undefined" && typeof window.sessionStorage !== "undefined") {
    try {
      const sessionKeys: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const key = window.sessionStorage.key(i);
        if (!key) continue;
        if (key.startsWith("geocache:") || key.startsWith("popflock:")) {
          sessionKeys.push(key);
        }
      }
      for (const key of sessionKeys) {
        window.sessionStorage.removeItem(key);
        removed += 1;
      }
    } catch {
      // ignore
    }
  }

  return removed;
}
