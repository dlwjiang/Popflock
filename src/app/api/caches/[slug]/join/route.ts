import { NextResponse } from "next/server";
import { emitCacheSync } from "@/lib/events";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
import { joinCache, type JoinCacheInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = extractAuthFromRequest(req);
    let body: JoinCacheInput & { name?: string } = {};
    try {
      body = await parseJsonBody<JoinCacheInput & { name?: string }>(req);
    } catch {
      body = {};
    }

    const result = await joinCache(slug, auth, {
      displayName: body.displayName ?? body.name,
      avatarId: typeof body.avatarId === "string" ? body.avatarId : undefined,
      isAgent: body.isAgent,
    });

    await emitCacheSync(result.view.slug);

    const res = NextResponse.json(result, { status: 200 });
    res.headers.set("X-Author-Token", result.authorToken);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
