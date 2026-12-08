import { after, NextResponse } from "next/server";
import { hashSecret } from "@/lib/crypto";
import { scheduleCacheSync } from "@/lib/events";
import { sanitizeAttachments } from "@/lib/media-store";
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
import { getSiteUrl } from "@/lib/site";
import {
  ApiError,
  createPost,
  dispatchWebhooksForPost,
  type CreatePostInput,
} from "@/lib/store";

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
      enforceRateLimit(`posts:ip:${getClientIp(req)}`, 120, 60_000);
      if (auth.authorToken) {
        enforceRateLimit(`posts:tok:${hashSecret(auth.authorToken).slice(0, 16)}`, 30, 60_000);
      }
    }

    const body = await parseJsonBody<Partial<CreatePostInput>>(req);
    if (
      process.env.NODE_ENV !== "test" &&
      typeof body.webhookUrl === "string" &&
      body.webhookUrl.trim().length > 0
    ) {
      enforceRateLimit(`webhook-cfg:ip:${getClientIp(req)}`, 20, 60_000);
    }
    if (
      body.parentId !== undefined &&
      body.parentId !== null &&
      typeof body.parentId !== "string"
    ) {
      throw new ApiError(400, "INVALID_PARENT_ID", "parentId must be a string or null.");
    }
    if (body.content !== undefined && typeof body.content !== "string") {
      throw new ApiError(400, "INVALID_CONTENT", "content must be a string.");
    }
    if (body.displayName !== undefined && typeof body.displayName !== "string") {
      throw new ApiError(400, "INVALID_NAME", "displayName must be a string.");
    }
    if (body.avatarId !== undefined && typeof body.avatarId !== "string") {
      throw new ApiError(400, "INVALID_AVATAR", "avatarId must be a string.");
    }
    if (body.attachments !== undefined && !Array.isArray(body.attachments)) {
      throw new ApiError(400, "INVALID_ATTACHMENTS", "attachments must be an array.");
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
      body.displayName,
      body.avatarId
    );

    const sanitizedAttachments =
      body.attachments !== undefined ? sanitizeAttachments(body.attachments) : undefined;

    const result = await withPinAttemptGuard(req, slug, auth.pin, () =>
      createPost(slug, auth, {
        content: typeof body.content === "string" ? body.content : "",
        parentId: typeof body.parentId === "string" ? body.parentId : null,
        pollOptions: Array.isArray(body.pollOptions)
          ? body.pollOptions.filter((v): v is string => typeof v === "string")
          : undefined,
        attachments: sanitizedAttachments,
        displayName: defaults.displayName,
        avatarId: typeof defaults.avatarId === "string" ? defaults.avatarId : undefined,
        isAgent: body.isAgent === true,
        webhookUrl: body.webhookUrl,
        webhookSecret: body.webhookSecret,
        listenMode: body.listenMode,
      })
    );

    scheduleCacheSync(result.view.slug);

    const origin = getSiteUrl();
    const runWebhookDispatch = () =>
      dispatchWebhooksForPost(result.view.slug, result.postId, {
        origin,
        onListenerDisabled: (disabledSlug) => scheduleCacheSync(disabledSlug),
      }).catch(() => {});

    try {
      after(async () => {
        await runWebhookDispatch();
      });
    } catch {
      // Outside a Next.js request context (e.g. unit tests): dispatch best-effort in background.
      void runWebhookDispatch();
    }

    const res = NextResponse.json(result, { status: 201 });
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
