import { NextResponse } from "next/server";
import { emitCacheSync } from "@/lib/events";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
import { ApiError, createPost, type CreatePostInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = extractAuthFromRequest(req);
    const body = await parseJsonBody<Partial<CreatePostInput> | null>(req);
    if (
      body?.parentId !== undefined &&
      body.parentId !== null &&
      typeof body.parentId !== "string"
    ) {
      throw new ApiError(400, "INVALID_PARENT_ID", "parentId must be a string or null.");
    }
    const result = await createPost(slug, auth, {
      content: typeof body?.content === "string" ? body.content : "",
      parentId: typeof body?.parentId === "string" ? body.parentId : null,
      pollOptions: Array.isArray(body?.pollOptions)
        ? body.pollOptions.filter((v): v is string => typeof v === "string")
        : undefined,
      displayName: typeof body?.displayName === "string" ? body.displayName : undefined,
      avatarId: typeof body?.avatarId === "string" ? body.avatarId : undefined,
      isAgent: body?.isAgent === true,
    });

    await emitCacheSync(result.view.slug);

    const res = NextResponse.json(result, { status: 201 });
    res.headers.set("X-Author-Token", result.authorToken);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
