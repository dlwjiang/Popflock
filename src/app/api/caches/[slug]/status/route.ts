import { NextResponse } from "next/server";
import { hashSecret } from "@/lib/crypto";
import { scheduleCacheSync } from "@/lib/events";
import {
  assertSameOriginForCookieMutation,
  enforceRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { ApiError, updateAgentStatus } from "@/lib/store";
import type { AgentListenMode } from "@/lib/types";
import { normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

interface StatusBody {
  state?: unknown;
  replyToPostId?: unknown;
  ttlSeconds?: unknown;
  listenMode?: unknown;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.authorToken || auth.hostToken),
    });
    if (process.env.NODE_ENV !== "test") {
      const canonical = normalizeSlug(slug) || slug.trim().toLowerCase();
      enforceRateLimit(`agent-status:ip:${getClientIp(req)}`, 120, 60_000, "STATUS_RATE_LIMITED");
      if (auth.authorToken) {
        enforceRateLimit(
          `agent-status:${canonical}:${hashSecret(auth.authorToken).slice(0, 16)}`,
          60,
          60_000,
          "STATUS_RATE_LIMITED",
          "Too many status updates. Please slow down."
        );
      }
    }

    const body = await parseJsonBody<StatusBody>(req);
    if (typeof body.state !== "string") {
      throw new ApiError(
        400,
        "INVALID_AGENT_STATUS",
        'state must be "thinking", "listening", or "idle".'
      );
    }
    if (
      body.replyToPostId !== undefined &&
      body.replyToPostId !== null &&
      typeof body.replyToPostId !== "string"
    ) {
      throw new ApiError(400, "INVALID_POST_ID", "replyToPostId must be a string or null.");
    }
    if (body.ttlSeconds !== undefined && typeof body.ttlSeconds !== "number") {
      throw new ApiError(400, "INVALID_TTL", "ttlSeconds must be a number.");
    }
    if (body.listenMode !== undefined && typeof body.listenMode !== "string") {
      throw new ApiError(
        400,
        "INVALID_LISTEN_MODE",
        'listenMode must be "replies_and_mentions" or "all".'
      );
    }

    const replyToPostId = body.replyToPostId ?? undefined;
    const ttlSeconds = body.ttlSeconds;
    const state = body.state as "thinking" | "listening" | "idle";
    const listenMode = body.listenMode as AgentListenMode | undefined;

    const result = await withPinAttemptGuard(req, slug, auth.pin, () =>
      updateAgentStatus(slug, auth, {
        state,
        replyToPostId,
        ttlSeconds,
        listenMode,
      })
    );

    scheduleCacheSync(result.slug);

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
