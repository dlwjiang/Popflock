import { subscribeCacheEvents } from "@/lib/events";
import {
  acquireConcurrencySlot,
  enforceRateLimit,
  getClientIp,
  handleApiError,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { getCacheView } from "@/lib/store";
import { isValidSlug, normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

const MAX_SSE_LIFETIME_MS = 5 * 60_000;

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function GET(req: Request, { params }: RouteParams) {
  let releaseIpSlot: (() => void) | null = null;
  let releaseRoomSlot: (() => void) | null = null;
  const releaseSlots = () => {
    releaseRoomSlot?.();
    releaseRoomSlot = null;
    releaseIpSlot?.();
    releaseIpSlot = null;
  };

  try {
    const { slug: rawSlug } = await params;
    const slug = normalizeSlug(rawSlug);
    if (!isValidSlug(slug)) {
      return new Response("Invalid cache slug", { status: 400 });
    }

    const ip = getClientIp(req);
    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(`sse:ip:${ip}`, 30, 60_000);
    }

    const auth = await resolveRequestAuth(req);
    const access = await withPinAttemptGuard(
      req,
      slug,
      auth.pin,
      () => getCacheView(slug, auth),
      { isRejectedResult: (viewResult) => viewResult.status === "pin_required" }
    );
    if (access.status === "not_found") {
      return new Response("Cache not found", { status: 404 });
    }
    if (access.status === "pin_required") {
      return new Response("PIN required", { status: 401 });
    }

    releaseIpSlot = acquireConcurrencySlot(`sse:ip:${ip}`, 15);
    releaseRoomSlot = acquireConcurrencySlot(`sse:room:${slug}`, 150);

    const encoder = new TextEncoder();
    let cleanup: () => void = releaseSlots;
    let flushPendingSync: ((controller: ReadableStreamDefaultController<Uint8Array>) => void) | null =
      null;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (req.signal.aborted) {
          releaseSlots();
          try {
            controller.close();
          } catch {
            // already closed
          }
          return;
        }

        let cleanedUp = false;
        let unsubscribe: () => void = () => {};
        let keepAlive: ReturnType<typeof setInterval> | null = null;
        let maxLifetimeTimer: ReturnType<typeof setTimeout> | null = null;
        let pendingSyncEvent: unknown = null;
        let hasPendingSync = false;
        let backpressuredSinceMs: number | null = null;
        const MAX_BACKPRESSURE_MS = 60_000;

        const doCleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          hasPendingSync = false;
          pendingSyncEvent = null;
          flushPendingSync = null;
          if (keepAlive !== null) {
            clearInterval(keepAlive);
            keepAlive = null;
          }
          if (maxLifetimeTimer !== null) {
            clearTimeout(maxLifetimeTimer);
            maxLifetimeTimer = null;
          }
          unsubscribe();
          releaseSlots();
          req.signal.removeEventListener("abort", doCleanup);
          try {
            controller.close();
          } catch {
            // ignore
          }
        };
        cleanup = doCleanup;

        const isBackpressured = (ctrl: ReadableStreamDefaultController<Uint8Array>): boolean =>
          typeof ctrl.desiredSize === "number" && ctrl.desiredSize <= 0;

        const enqueueFrame = (
          ctrl: ReadableStreamDefaultController<Uint8Array>,
          payload: string
        ): boolean => {
          if (cleanedUp) return false;
          try {
            ctrl.enqueue(encoder.encode(payload));
            backpressuredSinceMs = null;
            return true;
          } catch {
            doCleanup();
            return false;
          }
        };

        const sendSync = (evt: unknown) => {
          if (cleanedUp) return;
          // Under backpressure, coalesce arbitrary bursts into a single pending sync invalidation.
          if (isBackpressured(controller)) {
            pendingSyncEvent = evt;
            hasPendingSync = true;
            const now = Date.now();
            if (backpressuredSinceMs === null) {
              backpressuredSinceMs = now;
            } else if (now - backpressuredSinceMs > MAX_BACKPRESSURE_MS) {
              doCleanup();
            }
            return;
          }
          enqueueFrame(controller, `event: sync\ndata: ${JSON.stringify(evt)}\n\n`);
        };

        flushPendingSync = (ctrl) => {
          if (cleanedUp || !hasPendingSync || isBackpressured(ctrl)) return;
          const evt = pendingSyncEvent;
          hasPendingSync = false;
          pendingSyncEvent = null;
          enqueueFrame(ctrl, `event: sync\ndata: ${JSON.stringify(evt)}\n\n`);
        };

        enqueueFrame(
          controller,
          `event: connected\ndata: ${JSON.stringify({ slug, at: new Date().toISOString() })}\n\n`
        );

        unsubscribe = subscribeCacheEvents(slug, sendSync);

        keepAlive = setInterval(() => {
          if (cleanedUp) return;
          // Skip keepalive frames when the consumer buffer is already full; close if stalled too long.
          if (isBackpressured(controller)) {
            const now = Date.now();
            if (backpressuredSinceMs === null) {
              backpressuredSinceMs = now;
            } else if (now - backpressuredSinceMs > MAX_BACKPRESSURE_MS) {
              doCleanup();
            }
            return;
          }
          enqueueFrame(controller, ": keepalive\n\n");
        }, 20_000);

        maxLifetimeTimer = setTimeout(() => {
          doCleanup();
        }, MAX_SSE_LIFETIME_MS);

        req.signal.addEventListener("abort", doCleanup, { once: true });
      },
      pull(controller) {
        flushPendingSync?.(controller);
      },
      cancel() {
        cleanup();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    releaseSlots();
    return handleApiError(err);
  }
}
