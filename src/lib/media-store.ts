import { randomUUID } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  MAX_ATTACHMENTS_PER_POST,
  MAX_MEDIA_BYTES,
  type AllowedImageMime,
  type SlotAttachment,
} from "./types";

export const MEDIA_BUCKET = "flock-media";
const ATTACHMENT_ID_REGEX = /^[a-z0-9-]{8,64}$/i;

const MIME_TO_EXT: Record<AllowedImageMime, string> = {
  "image/webp": "webp",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
};

export function isAllowedImageMime(mime: string): mime is AllowedImageMime {
  return Object.hasOwn(MIME_TO_EXT, mime);
}

export function extensionForMime(mime: AllowedImageMime): string {
  return MIME_TO_EXT[mime];
}

/**
 * Inspects leading magic bytes so uploaded files cannot spoof HTML/SVG as an image.
 */
export function detectImageMimeFromMagicBytes(buf: Buffer): AllowedImageMime | null {
  if (buf.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }

  // GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return "image/gif";
  }

  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }

  return null;
}

export function isValidAttachmentId(id: string): boolean {
  return ATTACHMENT_ID_REGEX.test(id);
}

export function sanitizeAttachments(raw: unknown): SlotAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: SlotAttachment[] = [];
  const seen = new Set<string>();

  for (const item of raw) {
    if (out.length >= MAX_ATTACHMENTS_PER_POST) break;
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (obj.kind !== "image") continue;
    if (typeof obj.id !== "string" || !isValidAttachmentId(obj.id)) continue;
    if (seen.has(obj.id)) continue;
    if (typeof obj.mime !== "string" || !isAllowedImageMime(obj.mime)) continue;

    const clean: SlotAttachment = {
      id: obj.id,
      kind: "image",
      mime: obj.mime,
    };

    if (
      typeof obj.width === "number" &&
      Number.isFinite(obj.width) &&
      obj.width > 0 &&
      obj.width <= 16_384
    ) {
      clean.width = Math.round(obj.width);
    }
    if (
      typeof obj.height === "number" &&
      Number.isFinite(obj.height) &&
      obj.height > 0 &&
      obj.height <= 16_384
    ) {
      clean.height = Math.round(obj.height);
    }
    if (
      typeof obj.sizeBytes === "number" &&
      Number.isFinite(obj.sizeBytes) &&
      obj.sizeBytes > 0 &&
      obj.sizeBytes <= MAX_MEDIA_BYTES
    ) {
      clean.sizeBytes = Math.round(obj.sizeBytes);
    }
    if (typeof obj.alt === "string") {
      const trimmed = obj.alt.trim().slice(0, 200);
      if (trimmed) clean.alt = trimmed;
    }

    seen.add(clean.id);
    out.push(clean);
  }

  return out;
}

export { buildAttachmentMediaPath } from "./media-url";

function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

let cachedStorageClient: SupabaseClient | null = null;
let bucketEnsured = false;

function getSupabaseStorageClient(): SupabaseClient {
  if (cachedStorageClient) return cachedStorageClient;
  cachedStorageClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  return cachedStorageClient;
}

async function ensureSupabaseBucket(client: SupabaseClient): Promise<void> {
  if (bucketEnsured) return;
  const { error } = await client.storage.createBucket(MEDIA_BUCKET, {
    public: false,
    fileSizeLimit: MAX_MEDIA_BYTES,
    allowedMimeTypes: Object.keys(MIME_TO_EXT),
  });
  if (
    !error ||
    /already exists/i.test(error.message) ||
    error.message.includes("Duplicate")
  ) {
    bucketEnsured = true;
  }
}

function getLocalMediaRoot(): string {
  if (process.env.GEOCACHE_MEDIA_DIR?.trim()) {
    return path.resolve(process.env.GEOCACHE_MEDIA_DIR.trim());
  }
  const storePath =
    process.env.GEOCACHE_LOCAL_STORE_PATH?.trim() ||
    process.env.GEOCACHE_DATA_FILE?.trim();
  if (storePath) {
    return `${path.resolve(storePath)}.media`;
  }
  return path.join(process.cwd(), ".geocache-media");
}

function buildObjectKey(slug: string, attachmentId: string, mime: AllowedImageMime): string {
  return `${slug}/${attachmentId}.${extensionForMime(mime)}`;
}

export async function uploadCacheMedia(
  slug: string,
  buffer: Buffer,
  options?: { width?: number; height?: number; alt?: string }
): Promise<SlotAttachment> {
  if (buffer.length === 0) {
    throw new Error("EMPTY_MEDIA");
  }
  if (buffer.length > MAX_MEDIA_BYTES) {
    throw new Error("MEDIA_TOO_LARGE");
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  if (!detectedMime) {
    throw new Error("UNSUPPORTED_MEDIA_TYPE");
  }

  const id = randomUUID();
  const key = buildObjectKey(slug, id, detectedMime);

  if (isSupabaseConfigured()) {
    const client = getSupabaseStorageClient();
    await ensureSupabaseBucket(client);
    let { error } = await client.storage.from(MEDIA_BUCKET).upload(key, buffer, {
      contentType: detectedMime,
      upsert: false,
      cacheControl: "3600",
    });
    if (error && /bucket.*not found/i.test(error.message)) {
      bucketEnsured = false;
      await ensureSupabaseBucket(client);
      const retry = await client.storage.from(MEDIA_BUCKET).upload(key, buffer, {
        contentType: detectedMime,
        upsert: false,
        cacheControl: "3600",
      });
      error = retry.error;
    }
    if (error) {
      throw new Error(`STORAGE_UPLOAD_FAILED: ${error.message}`);
    }
  } else {
    const filePath = path.join(getLocalMediaRoot(), key);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, buffer);
  }

  const attachment: SlotAttachment = {
    id,
    kind: "image",
    mime: detectedMime,
    sizeBytes: buffer.length,
  };
  if (options?.width && options.width > 0 && options.width <= 16_384) {
    attachment.width = Math.round(options.width);
  }
  if (options?.height && options.height > 0 && options.height <= 16_384) {
    attachment.height = Math.round(options.height);
  }
  if (options?.alt?.trim()) {
    attachment.alt = options.alt.trim().slice(0, 200);
  }
  return attachment;
}

export async function readCacheMedia(
  slug: string,
  attachmentId: string,
  mime: AllowedImageMime
): Promise<Buffer | null> {
  if (!isValidAttachmentId(attachmentId)) return null;
  const key = buildObjectKey(slug, attachmentId, mime);

  if (isSupabaseConfigured()) {
    const client = getSupabaseStorageClient();
    const { data, error } = await client.storage.from(MEDIA_BUCKET).download(key);
    if (error || !data) return null;
    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  const filePath = path.join(getLocalMediaRoot(), key);
  try {
    return await fs.readFile(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

export async function deleteCacheMediaFolder(slug: string): Promise<void> {
  try {
    if (isSupabaseConfigured()) {
      const client = getSupabaseStorageClient();
      const pageSize = 1000;
      const allPaths: string[] = [];
      let offset = 0;

      while (true) {
        const { data, error } = await client.storage.from(MEDIA_BUCKET).list(slug, {
          limit: pageSize,
          offset,
        });
        if (error || !data || data.length === 0) break;
        for (const entry of data) {
          if (entry.name) {
            allPaths.push(`${slug}/${entry.name}`);
          }
        }
        if (data.length < pageSize) break;
        offset += data.length;
      }

      for (let i = 0; i < allPaths.length; i += 500) {
        const chunk = allPaths.slice(i, i + 500);
        if (chunk.length > 0) {
          await client.storage.from(MEDIA_BUCKET).remove(chunk);
        }
      }
      return;
    }

    const dirPath = path.join(getLocalMediaRoot(), slug);
    await fs.rm(dirPath, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup so room deletion never fails if storage is unreachable.
  }
}

export async function deleteCacheMediaAttachments(
  slug: string,
  attachments: SlotAttachment[]
): Promise<void> {
  if (!slug || attachments.length === 0) return;

  const keys: string[] = [];
  const seen = new Set<string>();
  for (const att of attachments) {
    if (!att || !isValidAttachmentId(att.id) || !isAllowedImageMime(att.mime)) continue;
    const key = buildObjectKey(slug, att.id, att.mime);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  if (keys.length === 0) return;

  try {
    if (isSupabaseConfigured()) {
      const client = getSupabaseStorageClient();
      await client.storage.from(MEDIA_BUCKET).remove(keys);
      return;
    }

    const root = getLocalMediaRoot();
    await Promise.all(
      keys.map((key) => fs.rm(path.join(root, key), { force: true }).catch(() => {}))
    );
  } catch {
    // Best-effort cleanup so account erasure never fails if storage is unreachable.
  }
}
