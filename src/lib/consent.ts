export const CONSENT_STORAGE_KEY = "popflock:consent:v1";
export const CONSENT_VERSION = 1;

export interface ConsentState {
  version: number;
  analytics: boolean;
  updatedAt: string;
}

export interface BrowserPrivacySignals {
  gpc: boolean;
  dnt: boolean;
}

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

export function detectBrowserPrivacySignals(): BrowserPrivacySignals {
  if (typeof window === "undefined" || typeof window.navigator === "undefined") {
    return { gpc: false, dnt: false };
  }
  const nav = window.navigator as Navigator & {
    globalPrivacyControl?: boolean;
    msDoNotTrack?: string;
  };
  const win = window as Window & { doNotTrack?: string };
  const gpc = nav.globalPrivacyControl === true;
  const dntRaw = nav.doNotTrack ?? win.doNotTrack ?? nav.msDoNotTrack ?? "";
  const dnt = dntRaw === "1" || dntRaw === "yes";
  return { gpc, dnt };
}

export function parseStoredConsent(raw: string | null): ConsentState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ConsentState>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.version !== CONSENT_VERSION ||
      typeof parsed.analytics !== "boolean"
    ) {
      return null;
    }
    return {
      version: CONSENT_VERSION,
      analytics: parsed.analytics,
      updatedAt:
        typeof parsed.updatedAt === "string" && parsed.updatedAt.trim().length > 0
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function loadStoredConsent(): ConsentState | null {
  if (!hasStorage()) return null;
  try {
    return parseStoredConsent(window.localStorage.getItem(CONSENT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveStoredConsent(analytics: boolean): ConsentState {
  const next: ConsentState = {
    version: CONSENT_VERSION,
    analytics: Boolean(analytics),
    updatedAt: new Date().toISOString(),
  };
  if (hasStorage()) {
    try {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

export function clearStoredConsent(): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.removeItem(CONSENT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Resolves effective consent and whether to prompt the user.
 * - If Global Privacy Control (GPC) or Do Not Track (DNT) is actively enabled,
 *   always honors opt-out (analytics = false), even overriding a previously stored opt-in.
 * - Otherwise, if a saved decision exists, honors it directly.
 * - Otherwise analytics remains OFF until the user explicitly consents.
 */
export function resolveInitialConsent(): {
  consent: ConsentState | null;
  decided: boolean;
  analyticsEnabled: boolean;
  signals: BrowserPrivacySignals;
} {
  const signals = detectBrowserPrivacySignals();
  const stored = loadStoredConsent();
  if (signals.gpc || signals.dnt) {
    return {
      consent: stored,
      decided: true,
      analyticsEnabled: false,
      signals,
    };
  }
  if (stored) {
    return {
      consent: stored,
      decided: true,
      analyticsEnabled: stored.analytics,
      signals,
    };
  }
  return {
    consent: null,
    decided: false,
    analyticsEnabled: false,
    signals,
  };
}
