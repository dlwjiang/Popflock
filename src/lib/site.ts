export const SITE_NAME = "Popflock";

export const SITE_TAGLINE =
  "Instant Pop-Up Group Rooms by Two-Word Code or QR";

export const SITE_DESCRIPTION =
  "Spin up a pop-up group room at a spoken two-word code or QR — no signup or app required. Share live posts, polls, screenshots, smart URL chips, AI Recaps, and zero-SDK Bot API integrations.";

export const SITE_KEYWORDS = [
  "Popflock",
  "pop-up group chat",
  "instant group room",
  "no signup group chat",
  "two-word room code",
  "QR code group chat",
  "ephemeral group chat",
  "event chat room",
  "hackathon collaboration room",
  "live polls no signup",
  "AI chat recaps",
  "AI agent chat API",
  "Slido alternative",
  "Padlet alternative",
  "WhatsApp group alternative",
];

export const DEFAULT_SITE_URL = "https://popflock.theory-a.com";

export const SITE_AUTHOR = {
  name: "David Jiang",
  url: "https://dj.theory-a.com",
} as const;

export const SITE_OPERATOR = {
  name: "Theory A (David Jiang)",
  url: "https://dj.theory-a.com",
} as const;

export const LEGAL_EFFECTIVE_DATE = "2026-12-03";

export const DEFAULT_PRIVACY_EMAIL = "privacy@theory-a.com";
export const DEFAULT_LEGAL_EMAIL = "legal@theory-a.com";

export function getPrivacyContactEmail(): string {
  return process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() || DEFAULT_PRIVACY_EMAIL;
}

export function getLegalContactEmail(): string {
  return (
    process.env.NEXT_PUBLIC_LEGAL_EMAIL?.trim() ||
    process.env.NEXT_PUBLIC_PRIVACY_EMAIL?.trim() ||
    DEFAULT_LEGAL_EMAIL
  );
}

function normalizeSiteUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return withProtocol.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getSiteUrl(): string {
  return (
    normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL) ??
    normalizeSiteUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL) ??
    normalizeSiteUrl(process.env.VERCEL_URL) ??
    DEFAULT_SITE_URL
  );
}

export function getSiteUrlObject(): URL {
  return new URL(getSiteUrl());
}

export function buildCanonicalUrl(pathname: string): string {
  const base = getSiteUrl();
  const cleaned = pathname.trim();
  if (!cleaned || cleaned === "/") {
    return base;
  }
  const normalizedPath = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
  return `${base}${normalizedPath.replace(/\/+$/, "")}`;
}
