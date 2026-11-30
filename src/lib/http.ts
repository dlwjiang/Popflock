import { NextResponse } from "next/server";
import { ApiError, getUserProfile, type AuthContext } from "./store";
import { getAuthenticatedUser } from "./supabase-server";
import type { AuthUserSummary } from "./types";

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 4096;
const rateBuckets = new Map<string, RateBucket>();

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "local";
}

/**
 * Lightweight bounded in-memory sliding-window rate limiter.
 * Protects PIN verification, flock creation, and AI Recap against rapid bursts.
 */
export function enforceRateLimit(
  bucketKey: string,
  limit: number,
  windowMs: number,
  code = "RATE_LIMITED",
  message = "Too many requests. Please wait a moment and try again."
): void {
  const now = Date.now();
  if (rateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [key, entry] of rateBuckets) {
      if (entry.resetAt <= now) rateBuckets.delete(key);
    }
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
  }

  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return;
  }

  existing.count += 1;
  if (existing.count > limit) {
    throw new ApiError(429, code, message);
  }
}

export function extractAuthFromRequest(req: Request): AuthContext {
  const authHeader = req.headers.get("authorization");
  let bearerToken: string | null = null;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    bearerToken = authHeader.slice(7).trim() || null;
  }

  const authorToken = req.headers.get("x-author-token")?.trim() || bearerToken;
  const hostToken = req.headers.get("x-host-token")?.trim() || null;
  // Accept PIN strictly via header so reusable passcodes never leak into URLs or server logs.
  const pin = req.headers.get("x-cache-pin")?.trim() || null;

  return { authorToken, hostToken, pin };
}

/**
 * Extracts room tokens/PIN headers AND attaches the verified Supabase Auth userId
 * (if the caller has an active session cookie). Guests and bots incur zero auth overhead.
 */
export async function resolveRequestAuth(req: Request): Promise<AuthContext> {
  const base = extractAuthFromRequest(req);
  const user = await getAuthenticatedUser();
  return {
    ...base,
    userId: user?.id ?? null,
  };
}

/**
 * Resolves profile display name & avatar defaults for an authenticated user
 * when a client does not explicitly provide them (e.g. joining from a fresh device).
 */
export async function resolveAuthenticatedIdentityDefaults(
  auth: AuthContext,
  explicitDisplayName?: string,
  explicitAvatarId?: string | null
): Promise<{ displayName?: string; avatarId?: string | null }> {
  const hasExplicitName = typeof explicitDisplayName === "string" && explicitDisplayName.trim().length > 0;
  const hasExplicitAvatar = explicitAvatarId !== undefined;
  if (!auth.userId || (hasExplicitName && hasExplicitAvatar)) {
    return { displayName: explicitDisplayName, avatarId: explicitAvatarId };
  }

  const [profile, user]: [Awaited<ReturnType<typeof getUserProfile>>, AuthUserSummary | null] =
    await Promise.all([
      getUserProfile(auth.userId),
      hasExplicitName ? Promise.resolve(null) : getAuthenticatedUser(),
    ]);

  return {
    displayName: hasExplicitName
      ? explicitDisplayName
      : profile?.displayName?.trim() || user?.displayName || undefined,
    avatarId: hasExplicitAvatar
      ? explicitAvatarId
      : profile?.avatarId ?? undefined,
  };
}

export async function parseJsonBody<T extends object>(req: Request): Promise<T> {
  let parsed: unknown;
  try {
    parsed = await req.json();
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ApiError(400, "INVALID_JSON", "Request body must be a JSON object.");
  }
  return parsed as T;
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status }
    );
  }
  console.error("[Popflock API error]", err);
  return NextResponse.json(
    { error: "Unexpected server error.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
