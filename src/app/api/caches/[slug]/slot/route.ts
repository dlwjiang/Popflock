import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import {
  handleApiError,
  parseJsonBody,
  resolveAuthenticatedIdentityDefaults,
  resolveRequestAuth,
} from "@/lib/http";
import { ApiError, updateSlot, type UpdateSlotInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function PUT(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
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

    const result = await updateSlot(slug, auth, {
      displayName: defaults.displayName,
      avatarId: defaults.avatarId,
      content: body.content,
      isAgent: typeof body.isAgent === "boolean" ? body.isAgent : undefined,
      append: body.append === true,
      postId: body.postId,
    });

    scheduleCacheSync(result.view.slug);

    const res = NextResponse.json(result, { status: result.created ? 201 : 200 });
    res.headers.set("X-Author-Token", result.authorToken);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
