import { NextResponse } from "next/server";
import { emitCacheSync } from "@/lib/events";
import { formatCacheAsMarkdown, formatCacheAsPlainText } from "@/lib/formatters";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
import { getCacheView, updateSlot, type UpdateSlotInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = extractAuthFromRequest(req);
    const result = await getCacheView(slug, auth);

    if (result.status === "not_found") {
      return NextResponse.json(
        { error: "Cache not found or expired.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }

    if (result.status === "pin_required") {
      return NextResponse.json(
        {
          error: "This cache is protected by a PIN.",
          code: "PIN_REQUIRED",
          slug: result.slug,
          hasPin: true,
        },
        { status: 401 }
      );
    }

    const url = new URL(req.url);
    const formatParam = url.searchParams.get("format")?.toLowerCase();
    const accept = req.headers.get("accept")?.toLowerCase() ?? "";

    if (formatParam === "md" || (!formatParam && accept.includes("text/markdown"))) {
      return new NextResponse(formatCacheAsMarkdown(result.view), {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    if (formatParam === "txt" || (!formatParam && accept.includes("text/plain"))) {
      return new NextResponse(formatCacheAsPlainText(result.view), {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }

    return NextResponse.json(result.view, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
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
    const auth = extractAuthFromRequest(req);
    const body = await parseJsonBody<UpdateSlotInput & { name?: string }>(req);

    const result = await updateSlot(slug, auth, {
      displayName: body.displayName ?? body.name,
      avatarId:
        body.avatarId === null || typeof body.avatarId === "string"
          ? body.avatarId
          : undefined,
      content: body.content,
      isAgent: body.isAgent,
      append: body.append,
      postId: body.postId,
    });

    await emitCacheSync(result.view.slug);

    const res = NextResponse.json(result, { status: result.created ? 201 : 200 });
    res.headers.set("X-Author-Token", result.authorToken);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
