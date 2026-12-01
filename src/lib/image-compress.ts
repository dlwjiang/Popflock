"use client";

import { MAX_MEDIA_BYTES, type AllowedImageMime } from "./types";

export interface PendingScreenshot {
  localId: string;
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  mime: AllowedImageMime;
  sizeBytes: number;
  alt?: string;
}

const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 0.84;
const JPEG_QUALITY = 0.86;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

function makeLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `shot-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Downscales screenshots to <=1600px on the longest edge, strips EXIF via canvas
 * re-encoding, and compresses to WebP (with JPEG fallback). Keeps small GIFs intact.
 */
export async function compressScreenshot(file: File | Blob): Promise<PendingScreenshot> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(sourceUrl);
    const naturalWidth = img.naturalWidth || img.width || 1;
    const naturalHeight = img.naturalHeight || img.height || 1;

    // Preserve small GIFs (potentially animated) without flattening frames.
    if (file.type === "image/gif" && file.size <= MAX_MEDIA_BYTES) {
      return {
        localId: makeLocalId(),
        blob: file,
        previewUrl: sourceUrl,
        width: naturalWidth,
        height: naturalHeight,
        mime: "image/gif",
        sizeBytes: file.size,
      };
    }

    const scale = Math.min(1, MAX_DIMENSION / Math.max(naturalWidth, naturalHeight));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable.");
    }
    ctx.drawImage(img, 0, 0, width, height);

    let blob = await canvasToBlob(canvas, "image/webp", WEBP_QUALITY);
    let mime: AllowedImageMime = "image/webp";

    if (!blob || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", JPEG_QUALITY);
      mime = "image/jpeg";
    }

    // If still somehow over the limit, re-encode at lower quality.
    if (blob && blob.size > MAX_MEDIA_BYTES) {
      const tighter = await canvasToBlob(canvas, "image/jpeg", 0.72);
      if (tighter && tighter.size < blob.size) {
        blob = tighter;
        mime = "image/jpeg";
      }
    }

    if (!blob || blob.size === 0) {
      throw new Error("Could not encode screenshot.");
    }
    if (blob.size > MAX_MEDIA_BYTES) {
      throw new Error("Screenshot is too large even after compression (max 3 MB).");
    }

    URL.revokeObjectURL(sourceUrl);
    return {
      localId: makeLocalId(),
      blob,
      previewUrl: URL.createObjectURL(blob),
      width,
      height,
      mime,
      sizeBytes: blob.size,
    };
  } catch (err) {
    URL.revokeObjectURL(sourceUrl);
    throw err;
  }
}

export function extractImageFilesFromDataTransfer(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files: File[] = [];
  if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  } else if (dt.files && dt.files.length > 0) {
    for (const f of Array.from(dt.files)) {
      if (f.type.startsWith("image/")) files.push(f);
    }
  }
  return files;
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
