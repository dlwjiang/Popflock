import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";

export function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

function getPinPepper(): string {
  return (
    process.env.POPFLOCK_PIN_PEPPER?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    ""
  );
}

function legacyHashPinV1(slug: string, pin: string): string {
  return createHash("sha256")
    .update(`geocache-pin:v1:${slug}:${pin.trim()}`, "utf8")
    .digest("hex");
}

export function hashPin(slug: string, pin: string): string {
  const normalizedPin = pin.trim();
  const cost = process.env.NODE_ENV === "test" ? 1024 : 16384;
  const salt = randomBytes(16).toString("hex");
  const pepper = getPinPepper();
  const material = `geocache-pin:v2:${slug}:${pepper}:${normalizedPin}`;
  const derived = scryptSync(material, salt, 32, { N: cost, r: 8, p: 1 }).toString("hex");
  return `v2:${cost}:${salt}:${derived}`;
}

export function verifyPinHash(slug: string, pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const normalizedPin = pin.trim();
  if (!normalizedPin) return false;

  if (storedHash.startsWith("v2:")) {
    const parts = storedHash.split(":");
    if (parts.length !== 4) return false;
    const cost = Number.parseInt(parts[1], 10);
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(cost) || cost < 1024 || cost > 65536 || !salt || !expectedHex) {
      return false;
    }
    const pepper = getPinPepper();
    const material = `geocache-pin:v2:${slug}:${pepper}:${normalizedPin}`;
    try {
      const derived = scryptSync(material, salt, 32, { N: cost, r: 8, p: 1 }).toString("hex");
      return safeHashEqual(derived, expectedHex);
    } catch {
      return false;
    }
  }

  return safeHashEqual(legacyHashPinV1(slug, normalizedPin), storedHash);
}

export function safeHashEqual(hashA: string | null | undefined, hashB: string | null | undefined): boolean {
  if (!hashA || !hashB) return false;
  const bufA = Buffer.from(hashA, "utf8");
  const bufB = Buffer.from(hashB, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Mints a stateless, room-scoped signed capability token so browsers can load
 * <img> attachments in PIN-gated rooms without ever putting the reusable PIN in URLs.
 * Automatically invalidates if the room's PIN changes, the room is deleted, or TTL elapses.
 */
export function signMediaToken(
  slug: string,
  hostTokenHash: string,
  pinHash: string | null,
  ttlSeconds = 24 * 60 * 60
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `media:v1:${slug}:${pinHash ?? ""}:${exp}`;
  const sig = createHmac("sha256", hostTokenHash).update(payload, "utf8").digest("base64url");
  return `${exp}.${sig}`;
}

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("base64url")}`;
}

/**
 * Signs an outbound agent webhook payload using HMAC-SHA256.
 * Header format: `t=<unixSeconds>,v1=<hexSignature>` over `${timestamp}.${rawBody}`.
 */
export function signWebhookPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string
): string {
  const sig = createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${sig}`;
}

export function verifyWebhookPayload(
  secret: string,
  signatureHeader: string | null | undefined,
  rawBody: string,
  maxAgeSeconds = 300
): boolean {
  if (!secret || !signatureHeader) return false;
  const parts = new Map<string, string>();
  for (const segment of signatureHeader.split(",")) {
    const eq = segment.indexOf("=");
    if (eq <= 0) continue;
    parts.set(segment.slice(0, eq).trim(), segment.slice(eq + 1).trim());
  }
  const tsRaw = parts.get("t");
  const sig = parts.get("v1");
  if (!tsRaw || !sig || !/^\d{9,12}$/.test(tsRaw)) return false;
  const ts = Number.parseInt(tsRaw, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > maxAgeSeconds) return false;

  const expected = createHmac("sha256", secret)
    .update(`${ts}.${rawBody}`, "utf8")
    .digest("hex");
  return safeHashEqual(sig, expected);
}

export function verifyMediaToken(
  token: string | null | undefined,
  slug: string,
  hostTokenHash: string,
  pinHash: string | null
): boolean {
  if (!token) return false;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return false;
  const expRaw = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!/^\d{9,12}$/.test(expRaw) || !sig) return false;
  const exp = Number.parseInt(expRaw, 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const payload = `media:v1:${slug}:${pinHash ?? ""}:${exp}`;
  const expected = createHmac("sha256", hostTokenHash).update(payload, "utf8").digest("base64url");
  return safeHashEqual(sig, expected);
}
