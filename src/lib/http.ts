import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getSiteUrl } from "./site";
import { ApiError, getUserProfile, type AuthContext } from "./store";
import { getAuthenticatedUser } from "./supabase-server";
import type { AuthUserSummary } from "./types";
import { normalizeSlug } from "./words";

let cachedRateLimitSupabaseClient: SupabaseClient | null = null;

function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

function getSupabaseServerClient(): SupabaseClient {
  if (cachedRateLimitSupabaseClient) return cachedRateLimitSupabaseClient;
  cachedRateLimitSupabaseClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  return cachedRateLimitSupabaseClient;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 16_384;
const rateBuckets = new Map<string, RateBucket>();
const activeConcurrency = new Map<string, number>();

export function getClientIp(req: Request): string {
  // Prefer single-value edge headers injected by trusted platforms over spoofable client XFF prefixes.
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const vercelIp = req.headers.get("x-vercel-forwarded-for")?.split(",").pop()?.trim();
  if (vercelIp) return vercelIp;

  const flyIp = req.headers.get("fly-client-ip")?.trim();
  if (flyIp) return flyIp;

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  // When falling back to X-Forwarded-For, take the rightmost entry appended by the nearest proxy
  // rather than the client-controlled leftmost prefix.
  const forwardedHeader = req.headers.get("x-forwarded-for");
  if (forwardedHeader) {
    const parts = forwardedHeader
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }
  return "local";
}

function pruneRateBuckets(now: number): void {
  if (rateBuckets.size < MAX_RATE_BUCKETS) return;
  for (const [key, entry] of rateBuckets) {
    if (entry.resetAt <= now) rateBuckets.delete(key);
  }
  if (rateBuckets.size >= MAX_RATE_BUCKETS) {
    // Prefer evicting non-security buckets before active PIN / AI penalty buckets.
    let candidateKey: string | undefined;
    for (const key of rateBuckets.keys()) {
      if (!key.startsWith("pin:") && !key.startsWith("ai:")) {
        candidateKey = key;
        break;
      }
    }
    const evictKey = candidateKey ?? rateBuckets.keys().next().value;
    if (evictKey) rateBuckets.delete(evictKey);
  }
}

function remainingRetryAfterSeconds(resetAt: number, now: number): number {
  return Math.max(1, Math.ceil((resetAt - now) / 1_000));
}

function isMissingRateLimitRpcError(error: { code?: string | null; message?: string | null } | null): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = error.message ?? "";
  return (
    code === "42883" ||
    code === "42P01" ||
    code === "PGRST202" ||
    /geocache_consume_rate_limit|geocache_rate_limits|schema cache|does not exist/i.test(msg)
  );
}

/**
 * Checks whether a rate-limit bucket is already exhausted without consuming an attempt.
 */
export function assertRateLimitNotExceeded(
  bucketKey: string,
  limit: number,
  code = "RATE_LIMITED",
  message = "Too many requests. Please wait a moment and try again."
): void {
  const now = Date.now();
  const existing = rateBuckets.get(bucketKey);
  if (!existing) return;
  if (existing.resetAt <= now) {
    rateBuckets.delete(bucketKey);
    return;
  }
  if (existing.count >= limit) {
    throw new ApiError(429, code, message, remainingRetryAfterSeconds(existing.resetAt, now));
  }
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
  pruneRateBuckets(now);

  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (1 > limit) {
      throw new ApiError(429, code, message, Math.max(1, Math.ceil(windowMs / 1_000)));
    }
    return;
  }

  existing.count += 1;
  if (existing.count > limit) {
    throw new ApiError(429, code, message, remainingRetryAfterSeconds(existing.resetAt, now));
  }
}

/**
 * Distributed fixed-window rate limiter backed by Supabase Postgres RPC when configured,
 * with automatic in-memory fallback for local/test runs or pre-migration deployments.
 */
export async function enforceDistributedRateLimit(
  bucketKey: string,
  limit: number,
  windowMs: number,
  code = "RATE_LIMITED",
  message = "Too many requests. Please wait a moment and try again."
): Promise<void> {
  if (isSupabaseConfigured()) {
    try {
      const db = getSupabaseServerClient();
      const windowSeconds = Math.max(1, Math.ceil(windowMs / 1_000));
      const { data, error } = await db.rpc("geocache_consume_rate_limit", {
        p_bucket_key: bucketKey,
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (!error && data) {
        const row = (Array.isArray(data) ? data[0] : data) as
          | { allowed?: boolean; retry_after_seconds?: number }
          | undefined;
        if (row && typeof row.allowed === "boolean") {
          if (!row.allowed) {
            const retryAfter =
              typeof row.retry_after_seconds === "number" && row.retry_after_seconds > 0
                ? row.retry_after_seconds
                : windowSeconds;
            throw new ApiError(429, code, message, retryAfter);
          }
          return;
        }
      }
      if (error && !isMissingRateLimitRpcError(error)) {
        // Fall through to local limiter on transient DB hiccup rather than breaking availability.
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }
  }

  enforceRateLimit(bucketKey, limit, windowMs, code, message);
}

/**
 * Acquires a concurrent-connection slot (for SSE streams and /inbox long-polls)
 * and returns a release callback. Throws 429 when maxConcurrent is exceeded.
 */
export function acquireConcurrencySlot(
  slotKey: string,
  maxConcurrent: number,
  code = "TOO_MANY_CONNECTIONS",
  message = "Too many concurrent connections. Please try again shortly."
): () => void {
  const current = activeConcurrency.get(slotKey) ?? 0;
  if (current >= maxConcurrent) {
    throw new ApiError(429, code, message, 5);
  }
  activeConcurrency.set(slotKey, current + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const latest = activeConcurrency.get(slotKey) ?? 0;
    if (latest <= 1) {
      activeConcurrency.delete(slotKey);
    } else {
      activeConcurrency.set(slotKey, latest - 1);
    }
  };
}

/**
 * Records a failed attempt against a sliding window (used for failure-only PIN rate limiting
 * so valid polling reads in a classroom never lock out the room).
 */
export function recordRateLimitFailure(
  bucketKey: string,
  limit: number,
  windowMs: number,
  code = "RATE_LIMITED",
  message = "Too many requests. Please wait a moment and try again."
): void {
  const now = Date.now();
  pruneRateBuckets(now);

  const existing = rateBuckets.get(bucketKey);
  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (1 > limit) {
      throw new ApiError(429, code, message, Math.max(1, Math.ceil(windowMs / 1_000)));
    }
    return;
  }

  existing.count += 1;
  if (existing.count > limit) {
    throw new ApiError(429, code, message, remainingRetryAfterSeconds(existing.resetAt, now));
  }
}

async function checkDistributedPinBucketExhausted(
  bucketKey: string,
  limit: number,
  code: string,
  message: string
): Promise<void> {
  assertRateLimitNotExceeded(bucketKey, limit, code, message);
  if (!isSupabaseConfigured()) return;
  try {
    const db = getSupabaseServerClient();
    const { data, error } = await db
      .from("geocache_rate_limits")
      .select("count, reset_at")
      .eq("bucket_key", bucketKey)
      .maybeSingle();
    if (error || !data) return;
    const row = data as { count?: number; reset_at?: string };
    const resetMs = row.reset_at ? Date.parse(row.reset_at) : 0;
    const now = Date.now();
    if (resetMs > now && typeof row.count === "number" && row.count >= limit) {
      throw new ApiError(429, code, message, remainingRetryAfterSeconds(resetMs, now));
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
  }
}

async function recordDistributedPinFailure(
  bucketKey: string,
  limit: number,
  windowMs: number,
  code: string,
  message: string
): Promise<void> {
  if (isSupabaseConfigured()) {
    try {
      await enforceDistributedRateLimit(bucketKey, limit, windowMs, code, message);
      return;
    } catch (err) {
      if (err instanceof ApiError) throw err;
    }
  }
  recordRateLimitFailure(bucketKey, limit, windowMs, code, message);
}

/**
 * Higher-order PIN attempt guard:
 * - Normalizes the slug canonically so punctuation/case variants share one budget.
 * - Enforces both per-IP and room-wide failure budgets before running the handler.
 * - Charges the attempt budget ONLY when the supplied PIN is actually rejected (401 / pin_required).
 * - Valid PIN reads consume 0 attempts so classrooms/projectors polling behind one NAT never self-lock.
 */
export async function withPinAttemptGuard<T>(
  req: Request,
  slug: string,
  pin: string | null | undefined,
  run: () => Promise<T>,
  options?: {
    isRejectedResult?: (value: T) => boolean;
    limit?: number;
    roomLimit?: number;
    windowMs?: number;
    enforceInTest?: boolean;
  }
): Promise<T> {
  const active = Boolean(pin);
  if (!active) {
    return run();
  }

  const limit = options?.limit ?? 12;
  const roomLimit = options?.roomLimit ?? Math.max(60, limit * 5);
  const windowMs = options?.windowMs ?? 60_000;
  const canonicalSlug = normalizeSlug(slug) || slug.trim().toLowerCase();
  const ipBucketKey = `pin:ip:${getClientIp(req)}:${canonicalSlug}`;
  const roomBucketKey = `pin:room:${canonicalSlug}`;
  const code = "PIN_RATE_LIMITED";
  const message = "Too many PIN attempts. Please wait a minute and try again.";

  await Promise.all([
    checkDistributedPinBucketExhausted(ipBucketKey, limit, code, message),
    checkDistributedPinBucketExhausted(roomBucketKey, roomLimit, code, message),
  ]);

  try {
    const value = await run();
    if (options?.isRejectedResult?.(value)) {
      await Promise.all([
        recordDistributedPinFailure(ipBucketKey, limit, windowMs, code, message),
        recordDistributedPinFailure(roomBucketKey, roomLimit, windowMs, code, message),
      ]);
    }
    return value;
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      await Promise.all([
        recordDistributedPinFailure(ipBucketKey, limit, windowMs, code, message),
        recordDistributedPinFailure(roomBucketKey, roomLimit, windowMs, code, message),
      ]);
    }
    throw err;
  }
}

export function resetRateLimitsForTests(): void {
  rateBuckets.clear();
  activeConcurrency.clear();
}

function getAllowedBrowserOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  try {
    allowed.add(new URL(getSiteUrl()).origin);
  } catch {
    // ignore
  }
  if (process.env.NODE_ENV !== "production") {
    try {
      const reqUrl = new URL(req.url);
      if (
        reqUrl.hostname === "localhost" ||
        reqUrl.hostname === "127.0.0.1" ||
        process.env.NODE_ENV === "test"
      ) {
        allowed.add(reqUrl.origin);
      }
    } catch {
      // ignore
    }
  }
  return allowed;
}

/**
 * Verifies same-origin browser metadata on cookie-authenticated mutations to prevent CSRF.
 * Explicit token-authenticated API/agent calls (X-Author-Token, X-Host-Token, Authorization: Bearer)
 * are unaffected.
 */
export function assertSameOriginForCookieMutation(
  req: Request,
  options?: { hasExplicitToken?: boolean; requireForCookieSession?: boolean }
): void {
  if (options?.hasExplicitToken && !options?.requireForCookieSession) {
    return;
  }

  const secFetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    throw new ApiError(403, "CSRF_FORBIDDEN", "Cross-site state-changing requests are not allowed.");
  }

  const originHeader = req.headers.get("origin")?.trim();
  if (!originHeader) {
    return;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(originHeader).origin;
  } catch {
    throw new ApiError(403, "CSRF_FORBIDDEN", "Invalid request Origin header.");
  }

  const allowed = getAllowedBrowserOrigins(req);
  if (!allowed.has(parsedOrigin)) {
    throw new ApiError(403, "CSRF_FORBIDDEN", "Cross-origin state-changing requests are not allowed.");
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

const DEFAULT_MAX_JSON_BYTES = 64 * 1024;

export async function readBoundedTextBody(
  req: Request,
  maxBytes: number = DEFAULT_MAX_JSON_BYTES
): Promise<string> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new ApiError(413, "PAYLOAD_TOO_LARGE", `Request body exceeds the ${maxBytes}-byte limit.`);
    }
  }

  if (!req.body) {
    return "";
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError(
          413,
          "PAYLOAD_TOO_LARGE",
          `Request body exceeds the ${maxBytes}-byte limit.`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

export async function parseJsonBody<T extends object>(
  req: Request,
  options?: { maxBytes?: number }
): Promise<T> {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_JSON_BYTES;
  const raw = await readBoundedTextBody(req, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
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
    const headers: Record<string, string> = {};
    if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
      headers["Retry-After"] = String(err.retryAfterSeconds);
    }
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status, headers }
    );
  }
  console.error("[Popflock API error]", err);
  return NextResponse.json(
    { error: "Unexpected server error.", code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
