/**
 * Client-safe URL builder for room media attachments.
 * Kept separate from `media-store.ts` so client components never pull in Node `fs`/`path`.
 */
export function buildAttachmentMediaPath(
  slug: string,
  attachmentId: string,
  mediaToken?: string
): string {
  const base = `/api/caches/${encodeURIComponent(slug)}/media/${encodeURIComponent(attachmentId)}`;
  return mediaToken ? `${base}?mt=${encodeURIComponent(mediaToken)}` : base;
}
