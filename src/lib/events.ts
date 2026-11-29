import { EventEmitter } from "events";
import type { CacheSyncEvent } from "./types";

declare global {
  var __geocacheEmitter: EventEmitter | undefined;
}

const emitter = globalThis.__geocacheEmitter ?? new EventEmitter();
emitter.setMaxListeners(200);
globalThis.__geocacheEmitter = emitter;

export function subscribeCacheEvents(
  slug: string,
  listener: (event: CacheSyncEvent) => void
): () => void {
  const channel = `cache:${slug}`;
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}

/**
 * Emits a bare, non-sensitive sync invalidation pulse (never leaks slot IDs,
 * mutation reasons, PINs, or Blind Mode content):
 * 1. Locally to in-process SSE subscribers
 * 2. Via Supabase Realtime HTTP Broadcast when configured
 */
export async function emitCacheSync(slug: string): Promise<void> {
  const event: CacheSyncEvent = {
    type: "sync",
    slug,
    updatedAt: new Date().toISOString(),
  };

  emitter.emit(`cache:${slug}`, event);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) return;

  const baseUrl = supabaseUrl.replace(/\/+$/, "");
  const topic = `geocache:${slug}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    apikey: serviceKey,
  };
  // Legacy service_role JWTs expect Authorization: Bearer; newer opaque
  // sb_secret_... keys are authenticated via the apikey header alone.
  if (!serviceKey.startsWith("sb_")) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }

  try {
    // Primary: Realtime v2 single-event HTTP Broadcast endpoint (matches supabase-js httpSend)
    const v2Url = `${baseUrl}/realtime/v1/api/broadcast/${encodeURIComponent(topic)}/events/sync`;
    const res = await fetch(v2Url, {
      method: "POST",
      headers,
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(2500),
    });

    if (res.ok) return;

    // Fallback: batch broadcast endpoint for older Realtime servers
    const batchUrl = `${baseUrl}/realtime/v1/api/broadcast`;
    await fetch(batchUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        messages: [
          {
            topic,
            event: "sync",
            payload: event,
            private: false,
          },
        ],
      }),
      signal: AbortSignal.timeout(2500),
    });
  } catch {
    // Best-effort realtime notification; clients also gracefully sync via WebSocket & poll.
  }
}
