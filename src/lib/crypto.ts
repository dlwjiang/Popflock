import { createHash, randomBytes, timingSafeEqual } from "crypto";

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
