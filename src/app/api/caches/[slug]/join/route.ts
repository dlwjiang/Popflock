import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import {
  assertSameOriginForCookieMutation,
  enforceRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveAuthenticatedIdentityDefaults,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { ApiError, joinCache, type JoinCacheInput } from "@/lib/store";
import { normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.authorToken || auth.hostToken),
    });

    if (process.env.NODE_ENV !== "test") {
      const ip = getClientIp(req);
      const canonical = normalizeSlug(slug) || slug.trim().toLowerCase();
      enforceRateLimit(`join:ip:${ip}`, 60, 60_000);
      enforceRateLimit(`join:room:${canonical}`, 120, 60_000);
    }

    let body: JoinCacheInput & { name?: string } = {};
    try {
      body = await parseJsonBody<JoinCacheInput & { name?: string }>(req);
    } catch (err) {
      if (err instanceof ApiError && err.status === 413) {
        throw err;
      }
      body = {};
    }

    if (
      process.env.NODE_ENV !== "test" &&
      typeof body.webhookUrl === "string" &&
      body.webhookUrl.trim().length > 0
    ) {
      enforceRateLimit(`webhook-cfg:ip:${getClientIp(req)}`, 20, 60_000);
    }

    const rawDisplayName = body.displayName ?? body.name;
    if (rawDisplayName !== undefined && typeof rawDisplayName !== "string") {
      throw new ApiError(400, "INVALID_NAME", "displayName must be a string.");
    }
    if (body.avatarId !== undefined && typeof body.avatarId !== "string") {
      throw new ApiError(400, "INVALID_AVATAR", "avatarId must be a string.");
    }
    if (
      body.webhookUrl !== undefined &&
      body.webhookUrl !== null &&
      typeof body.webhookUrl !== "string"
    ) {
      throw new ApiError(400, "INVALID_WEBHOOK_URL", "webhookUrl must be a string.");
    }
    if (
      body.webhookSecret !== undefined &&
      body.webhookSecret !== null &&
      typeof body.webhookSecret !== "string"
    ) {
      throw new ApiError(400, "INVALID_WEBHOOK_SECRET", "webhookSecret must be a string.");
    }
    if (body.listenMode !== undefined && typeof body.listenMode !== "string") {
      throw new ApiError(
        400,
        "INVALID_LISTEN_MODE",
        'listenMode must be "replies_and_mentions" or "all".'
      );
    }

    const defaults = await resolveAuthenticatedIdentityDefaults(
      auth,
      rawDisplayName,
      body.avatarId
    );

    const result = await withPinAttemptGuard(req, slug, auth.pin, () =>
      joinCache(slug, auth, {
        displayName: defaults.displayName,
        avatarId: typeof defaults.avatarId === "string" ? defaults.avatarId : undefined,
        isAgent: body.isAgent === true,
        webhookUrl: body.webhookUrl,
        webhookSecret: body.webhookSecret,
        listenMode: body.listenMode,
      })
    );

    scheduleCacheSync(result.view.slug);

    const res = NextResponse.json(result, { status: 200 });
    res.headers.set("X-Author-Token", result.authorToken);
    if (result._agentWarning) {
      res.headers.set(
        "X-Popflock-Warning",
        result._agentWarning.replace(/[^\x20-\x7e]/g, " ")
      );
    }
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
