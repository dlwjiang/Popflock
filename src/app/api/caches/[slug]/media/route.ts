import { NextResponse } from "next/server";
import {
  enforceRateLimit,
  getClientIp,
  handleApiError,
  resolveRequestAuth,
} from "@/lib/http";
import { uploadCacheMedia } from "@/lib/media-store";
import { ApiError, assertCanUploadMedia } from "@/lib/store";
import { MAX_MEDIA_BYTES } from "@/lib/types";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

function parseOptionalInt(value: FormDataEntryValue | string | null): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);

    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `media:${getClientIp(req)}:${slug.toLowerCase()}`,
        24,
        60_000,
        "MEDIA_RATE_LIMITED",
        "Too many screenshot uploads. Please wait a moment and try again."
      );
    }

    const { slug: canonicalSlug } = await assertCanUploadMedia(slug, auth);

    const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";
    let buffer: Buffer;
    let width: number | undefined;
    let height: number | undefined;
    let alt: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      let formData: FormData;
      try {
        formData = await req.formData();
      } catch {
        throw new ApiError(400, "INVALID_FORM_DATA", "Expected multipart/form-data with a file field.");
      }

      const file = formData.get("file");
      if (!(file instanceof Blob)) {
        throw new ApiError(400, "MISSING_FILE", "Attach an image in the 'file' form field.");
      }
      if (file.size === 0) {
        throw new ApiError(400, "EMPTY_MEDIA", "Uploaded file is empty.");
      }
      if (file.size > MAX_MEDIA_BYTES) {
        throw new ApiError(
          413,
          "MEDIA_TOO_LARGE",
          `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
        );
      }
      buffer = Buffer.from(await file.arrayBuffer());
      width = parseOptionalInt(formData.get("width"));
      height = parseOptionalInt(formData.get("height"));
      const rawAlt = formData.get("alt");
      if (typeof rawAlt === "string" && rawAlt.trim()) {
        alt = rawAlt.trim().slice(0, 200);
      }
    } else if (contentType.startsWith("image/")) {
      const arrayBuffer = await req.arrayBuffer();
      if (arrayBuffer.byteLength === 0) {
        throw new ApiError(400, "EMPTY_MEDIA", "Uploaded image body is empty.");
      }
      if (arrayBuffer.byteLength > MAX_MEDIA_BYTES) {
        throw new ApiError(
          413,
          "MEDIA_TOO_LARGE",
          `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
        );
      }
      buffer = Buffer.from(arrayBuffer);
      const url = new URL(req.url);
      width = parseOptionalInt(url.searchParams.get("width"));
      height = parseOptionalInt(url.searchParams.get("height"));
      alt = url.searchParams.get("alt")?.trim().slice(0, 200) || undefined;
    } else {
      throw new ApiError(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Upload screenshots via multipart/form-data or a raw image/* request body."
      );
    }

    try {
      const attachment = await uploadCacheMedia(canonicalSlug, buffer, {
        width,
        height,
        alt,
      });
      return NextResponse.json({ attachment }, { status: 201 });
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === "EMPTY_MEDIA") {
          throw new ApiError(400, "EMPTY_MEDIA", "Uploaded image is empty.");
        }
        if (err.message === "MEDIA_TOO_LARGE") {
          throw new ApiError(
            413,
            "MEDIA_TOO_LARGE",
            `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
          );
        }
        if (err.message === "UNSUPPORTED_MEDIA_TYPE") {
          throw new ApiError(
            415,
            "UNSUPPORTED_MEDIA_TYPE",
            "Only PNG, JPEG, WebP, and GIF images are supported."
          );
        }
      }
      throw err;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
