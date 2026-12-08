import { NextResponse } from "next/server";
import { handleApiError, resolveRequestAuth, withPinAttemptGuard } from "@/lib/http";
import { isValidAttachmentId, readCacheMedia } from "@/lib/media-store";
import { ApiError, resolveMediaAttachment } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string; id: string }>;
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const { slug, id } = await params;
    if (!isValidAttachmentId(id)) {
      throw new ApiError(404, "MEDIA_NOT_FOUND", "Attachment not found.");
    }

    const auth = await resolveRequestAuth(req);
    const url = new URL(req.url);
    const mediaToken = url.searchParams.get("mt");

    const { slug: canonicalSlug, attachment, isPrivate } = await withPinAttemptGuard(
      req,
      slug,
      auth.pin,
      () => resolveMediaAttachment(slug, id, auth, mediaToken)
    );

    const bytes = await readCacheMedia(canonicalSlug, attachment.id, attachment.mime);
    if (!bytes) {
      throw new ApiError(404, "MEDIA_NOT_FOUND", "Attachment file not found.");
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": attachment.mime,
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": isPrivate
          ? "private, no-store"
          : "public, max-age=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
