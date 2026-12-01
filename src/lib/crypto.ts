import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

export function generateToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function hashPin(slug: string, pin: string): string {
  return createHash("sha256")
    .update(`geocache-pin:v1:${slug}:${pin.trim()}`, "utf8")
    .digest("hex");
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
