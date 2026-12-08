import { NextResponse } from "next/server";
import {
  assertSameOriginForCookieMutation,
  enforceDistributedRateLimit,
  getClientIp,
  handleApiError,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { detectImageMimeFromMagicBytes, uploadCacheMedia } from "@/lib/media-store";
import { normalizeSlug } from "@/lib/words";
import { ApiError, assertCanUploadMedia, recordMediaUpload } from "@/lib/store";
import { MAX_MEDIA_BYTES } from "@/lib/types";

export const dynamic = "force-dynamic";

const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

interface RouteParams {
  params: Promise<{ slug: string }>;
}

function parseOptionalInt(value: FormDataEntryValue | string | null): number | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

async function readBoundedBinaryBody(req: Request, maxBytes: number): Promise<Buffer> {
  const declaredLength = Number.parseInt(req.headers.get("content-length") ?? "", 10);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ApiError(
      413,
      "MEDIA_TOO_LARGE",
      `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
    );
  }

  if (!req.body) {
    const ab = await req.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new ApiError(
        413,
        "MEDIA_TOO_LARGE",
        `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
      );
    }
    return Buffer.from(ab);
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError(
          413,
          "MEDIA_TOO_LARGE",
          `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.authorToken || auth.hostToken),
    });

    const canonicalKeySlug = normalizeSlug(slug) || slug.toLowerCase();
    if (process.env.NODE_ENV !== "test") {
      const ip = getClientIp(req);
      await enforceDistributedRateLimit(
        `media:ip:${ip}`,
        30,
        60_000,
        "MEDIA_RATE_LIMITED",
        "Too many screenshot uploads. Please wait a moment and try again."
      );
      await enforceDistributedRateLimit(
        `media:${ip}:${canonicalKeySlug}`,
        24,
        60_000,
        "MEDIA_RATE_LIMITED",
        "Too many screenshot uploads. Please wait a moment and try again."
      );
    }

    // 1) Pre-auth room check (catches 404, 401 PIN_REQUIRED, 423 ROOM_FROZEN) before reading body.
    const preCheck = await withPinAttemptGuard(req, slug, auth.pin, () =>
      assertCanUploadMedia(slug, auth, { requireParticipant: false })
    );

    // 2) Bounded body read + MIME / magic-byte validation.
    const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";
    let buffer: Buffer;
    let width: number | undefined;
    let height: number | undefined;
    let alt: string | undefined;

    if (contentType.includes("multipart/form-data")) {
      const declaredLength = Number.parseInt(req.headers.get("content-length") ?? "", 10);
      if (
        Number.isFinite(declaredLength) &&
        declaredLength > MAX_MEDIA_BYTES + MULTIPART_OVERHEAD_BYTES
      ) {
        throw new ApiError(
          413,
          "MEDIA_TOO_LARGE",
          `Screenshot exceeds the ${Math.round(MAX_MEDIA_BYTES / (1024 * 1024))} MB limit.`
        );
      }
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
      buffer = await readBoundedBinaryBody(req, MAX_MEDIA_BYTES);
      if (buffer.byteLength === 0) {
        throw new ApiError(400, "EMPTY_MEDIA", "Uploaded image body is empty.");
      }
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

    if (!detectImageMimeFromMagicBytes(buffer)) {
      throw new ApiError(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Only PNG, JPEG, WebP, and GIF images are supported."
      );
    }

    // 3) Require joined participant identity + enforce per-room media quota.
    const verified = await assertCanUploadMedia(preCheck.slug, auth, {
      requireParticipant: true,
      sizeBytes: buffer.byteLength,
    });

    // 4) Persist object and record ownership metadata.
    try {
      const attachment = await uploadCacheMedia(verified.slug, buffer, {
        width,
        height,
        alt,
      });
      if (verified.uploaderTokenHash) {
        await recordMediaUpload({
          id: attachment.id,
          cacheSlug: verified.slug,
          uploaderTokenHash: verified.uploaderTokenHash,
          mime: attachment.mime,
          sizeBytes: attachment.sizeBytes ?? buffer.byteLength,
          slotId: null,
          createdAt: new Date().toISOString(),
        });
      }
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
