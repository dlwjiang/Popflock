import { NextResponse } from "next/server";
import {
  DEFAULT_INBOX_LIMIT,
  MAX_INBOX_LIMIT,
  MAX_INBOX_WAIT_SECONDS,
} from "@/lib/agent-inbox";
import { hashSecret } from "@/lib/crypto";
import { scheduleCacheSync, subscribeCacheEvents } from "@/lib/events";
import {
  acquireConcurrencySlot,
  enforceRateLimit,
  getClientIp,
  handleApiError,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { getSiteUrl } from "@/lib/site";
import { ApiError, getAgentInbox, getRoomPollMarker } from "@/lib/store";
import type { AgentListenMode } from "@/lib/types";
import { normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface RouteParams {
  params: Promise<{ slug: string }>;
}

const LONG_POLL_FALLBACK_INTERVAL_MS = 1_500;

function parseNonNegativeFloat(raw: string | null): number {
  if (!raw) return 0;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function parsePositiveInt(raw: string | null, fallback: number, max: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(max, parsed);
}

function parseModeParam(raw: string | null): AgentListenMode | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed === "replies_and_mentions" || trimmed === "all") {
    return trimmed;
  }
  throw new ApiError(
    400,
    "INVALID_LISTEN_MODE",
    'mode query parameter must be "replies_and_mentions" or "all".'
  );
}

interface SyncWatcher {
  consumeEvent(): boolean;
  waitForNext(timeoutMs: number, signal: AbortSignal): Promise<"event" | "timeout" | "aborted">;
  close(): void;
}

function createSyncWatcher(slug: string): SyncWatcher {
  let pendingEvent = false;
  let notify: (() => void) | null = null;
  const unsubscribe = subscribeCacheEvents(slug, () => {
    pendingEvent = true;
    if (notify) {
      const fn = notify;
      notify = null;
      fn();
    }
  });

  return {
    consumeEvent() {
      if (!pendingEvent) return false;
      pendingEvent = false;
      return true;
    },
    waitForNext(timeoutMs: number, signal: AbortSignal) {
      if (signal.aborted) return Promise.resolve("aborted");
      if (pendingEvent) {
        pendingEvent = false;
        return Promise.resolve("event");
      }
      return new Promise((resolve) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;

        const finish = (reason: "event" | "timeout" | "aborted") => {
          if (settled) return;
          settled = true;
          notify = null;
          if (timer !== null) {
            clearTimeout(timer);
            timer = null;
          }
          signal.removeEventListener("abort", onAbort);
          resolve(reason);
        };

        const onAbort = () => finish("aborted");

        notify = () => {
          pendingEvent = false;
          finish("event");
        };

        timer = setTimeout(() => {
          finish("timeout");
        }, Math.max(25, timeoutMs));

        signal.addEventListener("abort", onAbort, { once: true });
      });
    },
    close() {
      notify = null;
      unsubscribe();
    },
  };
}

export async function GET(req: Request, { params }: RouteParams) {
  let watcher: SyncWatcher | null = null;
  let releaseIpPollSlot: (() => void) | null = null;
  let releaseTokenPollSlot: (() => void) | null = null;
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    const url = new URL(req.url);
    const since = url.searchParams.get("since")?.trim() || null;
    const waitSeconds = Math.min(
      MAX_INBOX_WAIT_SECONDS,
      parseNonNegativeFloat(url.searchParams.get("wait"))
    );
    const limit = parsePositiveInt(
      url.searchParams.get("limit"),
      DEFAULT_INBOX_LIMIT,
      MAX_INBOX_LIMIT
    );
    const mode = parseModeParam(url.searchParams.get("mode"));
    const origin = getSiteUrl();
    const ip = getClientIp(req);
    const canonicalSlug = normalizeSlug(slug) || slug.trim().toLowerCase();

    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `inbox:ip:${ip}`,
        180,
        60_000,
        "INBOX_RATE_LIMITED",
        "Too many inbox polls from this network. Pass ?wait=25 to long-poll efficiently."
      );
      if (auth.authorToken) {
        enforceRateLimit(
          `inbox:${canonicalSlug}:${hashSecret(auth.authorToken).slice(0, 16)}`,
          90,
          60_000,
          "INBOX_RATE_LIMITED",
          "Too many inbox polls. Pass ?wait=25 to long-poll efficiently."
        );
      }
    }

    if (waitSeconds > 0 && !req.signal.aborted) {
      releaseIpPollSlot = acquireConcurrencySlot(`inbox-wait:ip:${ip}`, 20);
      if (auth.authorToken) {
        releaseTokenPollSlot = acquireConcurrencySlot(
          `inbox-wait:tok:${canonicalSlug}:${hashSecret(auth.authorToken).slice(0, 16)}`,
          2
        );
      }
    }

    // Subscribe BEFORE the initial read so an event published mid-read never gets missed.
    const normalizedSlug = slug.trim().toLowerCase();
    if (waitSeconds > 0 && !req.signal.aborted) {
      watcher = createSyncWatcher(normalizedSlug);
    }

    let result = await withPinAttemptGuard(req, slug, auth.pin, () =>
      getAgentInbox(slug, auth, {
        since,
        limit,
        mode,
        origin,
        touchHeartbeat: true,
      })
    );

    if (watcher && result.slug !== normalizedSlug) {
      watcher.close();
      watcher = createSyncWatcher(result.slug);
    }

    let eventArrivedDuringRead = watcher?.consumeEvent() ?? false;

    if (result.presenceChanged) {
      scheduleCacheSync(result.slug);
      // Discard the synchronous self-emitted presence sync event.
      watcher?.consumeEvent();
    }

    if (result.events.length === 0 && waitSeconds > 0 && !req.signal.aborted && watcher) {
      const deadline = Date.now() + Math.round(waitSeconds * 1000);
      let lastPollMarker =
        result.storageMode === "supabase" ? await getRoomPollMarker(result.slug) : null;

      while (Date.now() < deadline && !req.signal.aborted) {
        if (!eventArrivedDuringRead) {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) break;

          const stepMs =
            result.storageMode === "supabase"
              ? Math.min(remainingMs, LONG_POLL_FALLBACK_INTERVAL_MS)
              : remainingMs;

          const wakeReason = await watcher.waitForNext(stepMs, req.signal);
          if (wakeReason === "aborted") break;

          if (wakeReason === "timeout" && result.storageMode === "supabase") {
            const currentMarker = await getRoomPollMarker(result.slug);
            if (currentMarker === lastPollMarker) {
              continue;
            }
            lastPollMarker = currentMarker;
          }
        } else {
          eventArrivedDuringRead = false;
        }

        const next = await getAgentInbox(slug, auth, {
          since,
          limit,
          mode,
          origin,
          touchHeartbeat: false,
        });
        result = next;
        if (result.events.length > 0) {
          break;
        }
        if (result.storageMode === "supabase") {
          lastPollMarker = await getRoomPollMarker(result.slug);
        }
      }

      // Refresh heartbeat cleanly at the end of a long-poll window only if the
      // agent did not explicitly transition to idle mid-poll.
      if (!req.signal.aborted && result.events.length === 0) {
        result = await getAgentInbox(slug, auth, {
          since,
          limit,
          mode,
          origin,
          touchHeartbeat: true,
          onlyIfStillPolling: true,
        });
      }
    }

    return NextResponse.json(
      {
        slug: result.slug,
        authorId: result.authorId,
        displayName: result.displayName,
        listening: result.listening,
        listenMode: result.listenMode,
        events: result.events,
        nextCursor: result.nextCursor,
        hasMore: result.hasMore,
        serverTime: result.serverTime,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  } finally {
    watcher?.close();
    releaseTokenPollSlot?.();
    releaseIpPollSlot?.();
  }
}
