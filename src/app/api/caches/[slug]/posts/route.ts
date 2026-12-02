import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import { sanitizeAttachments } from "@/lib/media-store";
import {
  handleApiError,
  parseJsonBody,
  resolveAuthenticatedIdentityDefaults,
  resolveRequestAuth,
} from "@/lib/http";
import { ApiError, createPost, type CreatePostInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    const body = await parseJsonBody<Partial<CreatePostInput>>(req);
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

    const defaults = await resolveAuthenticatedIdentityDefaults(
      auth,
      body.displayName,
      body.avatarId
    );

    const sanitizedAttachments =
      body.attachments !== undefined ? sanitizeAttachments(body.attachments) : undefined;

    const result = await createPost(slug, auth, {
      content: typeof body.content === "string" ? body.content : "",
      parentId: typeof body.parentId === "string" ? body.parentId : null,
      pollOptions: Array.isArray(body.pollOptions)
        ? body.pollOptions.filter((v): v is string => typeof v === "string")
        : undefined,
      attachments: sanitizedAttachments,
      displayName: defaults.displayName,
      avatarId: typeof defaults.avatarId === "string" ? defaults.avatarId : undefined,
      isAgent: body.isAgent === true,
    });

    scheduleCacheSync(result.view.slug);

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
