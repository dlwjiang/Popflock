import { NextResponse } from "next/server";
import { buildRoomAgentGuideJson, resolveRequestOrigin } from "@/lib/agent-guide";
import { scheduleCacheSync } from "@/lib/events";
import { formatCacheAsMarkdown, formatCacheAsPlainText } from "@/lib/formatters";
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
import { hashSecret } from "@/lib/crypto";
import { ApiError, deleteCache, getCacheView, updateSlot, type UpdateSlotInput } from "@/lib/store";

export const dynamic = "force-dynamic";

const NOINDEX_ROBOTS_TAG = "noindex, nofollow, noarchive";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    const result = await withPinAttemptGuard(
      req,
      slug,
      auth.pin,
      () => getCacheView(slug, auth),
      { isRejectedResult: (viewResult) => viewResult.status === "pin_required" }
    );

    if (result.status === "not_found") {
      return NextResponse.json(
        { error: "Flock not found.", code: "NOT_FOUND" },
        {
          status: 404,
          headers: {
            "X-Robots-Tag": NOINDEX_ROBOTS_TAG,
          },
        }
      );
    }

    const origin = resolveRequestOrigin(req);

    if (result.status === "pin_required") {
      return NextResponse.json(
        {
          error: "This flock is protected by a PIN.",
          code: "PIN_REQUIRED",
          slug: result.slug,
          hasPin: true,
          hint: 'Include header "X-Cache-Pin: <PIN>" on all read and write requests.',
          docs: `${origin}/llms.txt`,
        },
        {
          status: 401,
          headers: {
            Link: `</llms.txt>; rel="help"; type="text/markdown"`,
            "X-Robots-Tag": NOINDEX_ROBOTS_TAG,
          },
        }
      );
    }

    const url = new URL(req.url);
    const formatParam = url.searchParams.get("format")?.toLowerCase();
    const accept = req.headers.get("accept")?.toLowerCase() ?? "";
    const acceptsJson = accept.includes("application/json");
    const discoveryLink = [
      `</${result.view.slug}.md>; rel="alternate"; type="text/markdown"`,
      `</${result.view.slug}.json>; rel="alternate"; type="application/json"`,
      `</llms.txt>; rel="help"; type="text/markdown"`,
    ].join(", ");

    if (
      formatParam === "md" ||
      (!formatParam && !acceptsJson && accept.includes("text/markdown"))
    ) {
      return new NextResponse(
        formatCacheAsMarkdown(result.view, { agentGuideOrigin: origin }),
        {
          status: 200,
          headers: {
            "Content-Type": "text/markdown; charset=utf-8",
            "Cache-Control": "no-store",
            Vary: "Accept",
            Link: discoveryLink,
            "X-Robots-Tag": NOINDEX_ROBOTS_TAG,
          },
        }
      );
    }

    if (
      formatParam === "txt" ||
      (!formatParam && !acceptsJson && accept.includes("text/plain"))
    ) {
      return new NextResponse(formatCacheAsPlainText(result.view), {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          Vary: "Accept",
          Link: discoveryLink,
          "X-Robots-Tag": NOINDEX_ROBOTS_TAG,
        },
      });
    }

    const jsonPayload =
      formatParam === "json"
        ? {
            ...result.view,
            _agent: buildRoomAgentGuideJson({
              origin,
              slug: result.view.slug,
              hasPin: result.view.hasPin,
              isFrozen: result.view.isFrozen,
            }),
          }
        : result.view;

    return NextResponse.json(jsonPayload, {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
        Vary: "Accept",
        Link: discoveryLink,
        "X-Robots-Tag": NOINDEX_ROBOTS_TAG,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Convenience alias for PUT /api/caches/[slug]/slot so CLI/agents can directly
 * PUT /api/caches/amber-otter with { name, avatarId, content, isAgent, append, postId }.
 */
export async function PUT(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.authorToken || auth.hostToken),
    });

    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(`slot:ip:${getClientIp(req)}`, 60, 60_000);
      if (auth.authorToken) {
        enforceRateLimit(`slot:tok:${hashSecret(auth.authorToken).slice(0, 16)}`, 30, 60_000);
      }
    }

    const body = await parseJsonBody<UpdateSlotInput & { name?: string }>(req);

    const rawDisplayName = body.displayName ?? body.name;
    if (rawDisplayName !== undefined && typeof rawDisplayName !== "string") {
      throw new ApiError(400, "INVALID_NAME", "displayName must be a string.");
    }
    if (body.content !== undefined && typeof body.content !== "string") {
      throw new ApiError(400, "INVALID_CONTENT", "content must be a string.");
    }
    if (body.postId !== undefined && typeof body.postId !== "string") {
      throw new ApiError(400, "INVALID_POST_ID", "postId must be a string.");
    }
    if (
      body.avatarId !== undefined &&
      body.avatarId !== null &&
      typeof body.avatarId !== "string"
    ) {
      throw new ApiError(400, "INVALID_AVATAR", "avatarId must be a string or null.");
    }

    const defaults =
      !auth.authorToken
        ? await resolveAuthenticatedIdentityDefaults(auth, rawDisplayName, body.avatarId)
        : { displayName: rawDisplayName, avatarId: body.avatarId };

    const result = await withPinAttemptGuard(req, slug, auth.pin, () =>
      updateSlot(slug, auth, {
        displayName: defaults.displayName,
        avatarId: defaults.avatarId,
        content: body.content,
        isAgent: typeof body.isAgent === "boolean" ? body.isAgent : undefined,
        append: body.append === true,
        postId: body.postId,
      })
    );

    scheduleCacheSync(result.view.slug);

    const res = NextResponse.json(result, { status: result.created ? 201 : 200 });
    res.headers.set("X-Author-Token", result.authorToken);
    res.headers.set("X-Robots-Tag", NOINDEX_ROBOTS_TAG);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.hostToken),
    });
    const result = await deleteCache(slug, auth);
    scheduleCacheSync(result.slug);
    return NextResponse.json(
      { deleted: true, slug: result.slug },
      {
        status: 200,
        headers: {
          "X-Robots-Tag": NOINDEX_ROBOTS_TAG,
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
