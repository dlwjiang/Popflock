import { NextResponse } from "next/server";
import { emitCacheSync } from "@/lib/events";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
import { updateSlot, type UpdateSlotInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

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
