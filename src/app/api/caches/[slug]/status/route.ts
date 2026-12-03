import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import {
  enforceRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
} from "@/lib/http";
import { ApiError, updateAgentStatus } from "@/lib/store";
import type { AgentListenMode } from "@/lib/types";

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
    if (process.env.NODE_ENV !== "test") {
      if (auth.pin) {
        enforceRateLimit(
          `pin:${getClientIp(req)}:${slug.toLowerCase()}`,
          12,
          60_000,
          "PIN_RATE_LIMITED",
          "Too many PIN attempts. Please wait a minute."
        );
      }
      if (auth.authorToken) {
        enforceRateLimit(
          `agent-status:${slug.toLowerCase()}:${auth.authorToken.slice(0, 12)}`,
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

    const result = await updateAgentStatus(slug, auth, {
      state: body.state as "thinking" | "listening" | "idle",
      replyToPostId: body.replyToPostId ?? undefined,
      ttlSeconds: body.ttlSeconds,
      listenMode: body.listenMode as AgentListenMode | undefined,
    });

    scheduleCacheSync(result.slug);

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
