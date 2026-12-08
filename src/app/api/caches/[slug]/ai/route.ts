import { NextResponse } from "next/server";
import { isAiConfigured, runAiOrganize } from "@/lib/ai";
import { scheduleCacheSync } from "@/lib/events";
import {
  assertSameOriginForCookieMutation,
  enforceDistributedRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { FREE_AI_CALLS_PER_FLOCK } from "@/lib/plans";
import { packAiRecaps } from "@/lib/recaps";
import {
  ApiError,
  consumeCacheAiCall,
  getCacheView,
  refundCacheAiCall,
  updateHostSettings,
} from "@/lib/store";
import type { AiOrganizeMode, PublicCacheView } from "@/lib/types";

export const dynamic = "force-dynamic";

const ALLOWED_MODES = new Set<AiOrganizeMode>([
  "organize",
  "summary",
  "actions",
  "handoff",
]);

const DAY_WINDOW_MS = 24 * 60 * 60 * 1000;
const ANON_DAILY_AI_CAP = 25;
const PRO_DAILY_AI_CAP = 200;
const DEFAULT_GLOBAL_DAILY_AI_CAP = 2000;

const REFUNDABLE_AI_ERROR_CODES = new Set([
  "AI_UNAVAILABLE",
  "AI_RATE_LIMITED",
  "AI_UPSTREAM_REJECTED",
]);

interface RouteParams {
  params: Promise<{ slug: string }>;
}

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getGlobalDailyAiCap(): number {
  const raw = Number.parseInt(process.env.POPFLOCK_DAILY_AI_CAP ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_GLOBAL_DAILY_AI_CAP;
}

function getAnonDailyAiCap(): number {
  const raw = Number.parseInt(process.env.POPFLOCK_ANON_DAILY_AI_CAP ?? "", 10);
  return Number.isFinite(raw) && raw > 0 ? raw : ANON_DAILY_AI_CAP;
}

function captureVisibleSlotSnapshot(view: PublicCacheView): Map<string, string> {
  const snapshot = new Map<string, string>();
  for (const slot of view.slots) {
    if (slot.isPublished && !slot.isHidden && !slot.isMasked) {
      snapshot.set(slot.id, slot.content);
    }
  }
  return snapshot;
}

function isPreIncludedContentStillVisible(
  freshView: PublicCacheView,
  preSnapshot: ReadonlyMap<string, string>
): boolean {
  const freshById = new Map(freshView.slots.map((slot) => [slot.id, slot]));
  for (const [slotId, originalContent] of preSnapshot) {
    const freshSlot = freshById.get(slotId);
    if (
      !freshSlot ||
      !freshSlot.isPublished ||
      freshSlot.isHidden ||
      freshSlot.isMasked ||
      freshSlot.content !== originalContent
    ) {
      return false;
    }
  }
  return true;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.authorToken || auth.hostToken),
    });

    const ip = getClientIp(req);
    const enforceCaps =
      process.env.NODE_ENV !== "test" ||
      process.env.POPFLOCK_ENFORCE_AI_CAPS_IN_TEST === "1";

    if (enforceCaps) {
      await enforceDistributedRateLimit(
        `ai:min:${ip}`,
        15,
        60_000,
        "AI_RATE_LIMITED",
        "Too many AI Recap requests. Please wait a minute and try again."
      );
    }

    const body = await parseJsonBody<{
      mode?: AiOrganizeMode;
      customPrompt?: unknown;
      pinResult?: boolean;
      locale?: "en" | "zh";
    }>(req);

    if (body.customPrompt !== undefined && typeof body.customPrompt !== "string") {
      throw new ApiError(400, "INVALID_PROMPT", "customPrompt must be a string.");
    }

    const mode: AiOrganizeMode =
      body.mode && ALLOWED_MODES.has(body.mode) ? body.mode : "organize";
    const locale: "en" | "zh" = body.locale === "zh" ? "zh" : "en";

    const cacheResult = await withPinAttemptGuard(
      req,
      slug,
      auth.pin,
      () => getCacheView(slug, auth, { freshPlan: true }),
      { isRejectedResult: (res) => res.status === "pin_required" }
    );
    if (cacheResult.status === "not_found") {
      throw new ApiError(404, "NOT_FOUND", "Flock not found.");
    }
    if (cacheResult.status === "pin_required") {
      throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
    }

    // AI Recaps are host-only; every generated recap is published publicly at the top of the flock.
    if (!cacheResult.view.isHost) {
      throw new ApiError(
        403,
        "HOST_REQUIRED",
        "Only the host can generate AI Recaps."
      );
    }

    const aiConfigured = isAiConfigured();
    if (aiConfigured && enforceCaps) {
      const dayKey = getUtcDayKey();
      if (auth.userId) {
        await enforceDistributedRateLimit(
          `ai:day:${dayKey}:user:${auth.userId}`,
          PRO_DAILY_AI_CAP,
          DAY_WINDOW_MS,
          "AI_DAILY_LIMIT_REACHED",
          "Daily AI Recap fair-use limit reached for this account. Please try again tomorrow."
        );
      } else {
        await enforceDistributedRateLimit(
          `ai:day:${dayKey}:anon:${ip}`,
          getAnonDailyAiCap(),
          DAY_WINDOW_MS,
          "AI_DAILY_LIMIT_REACHED",
          "Daily guest AI limit reached on this network — sign in free to continue."
        );
      }
      await enforceDistributedRateLimit(
        `ai:day:${dayKey}:global`,
        getGlobalDailyAiCap(),
        DAY_WINDOW_MS,
        "AI_CAPACITY_LIMIT",
        "Popflock AI Recap is temporarily at daily capacity. Please try again tomorrow."
      );
    }

    const preVisibleSnapshot = captureVisibleSlotSnapshot(cacheResult.view);
    const aiLimit = cacheResult.view.aiCallsLimit;
    let consumedCall = false;
    let latestAiCallsUsed = cacheResult.view.aiCallsUsed ?? 0;

    if (aiConfigured && aiLimit !== null) {
      const quota = await consumeCacheAiCall(slug, aiLimit);
      if (!quota.allowed) {
        throw new ApiError(
          402,
          "AI_LIMIT_REACHED",
          `This flock has used all ${FREE_AI_CALLS_PER_FLOCK} free AI Recaps. Upgrade to Popflock Pro for unlimited AI Recaps.`
        );
      }
      consumedCall = true;
      latestAiCallsUsed = quota.aiCallCount;
    }

    let summary;
    try {
      summary = await runAiOrganize(
        cacheResult.view,
        mode,
        body.customPrompt,
        locale
      );
    } catch (err) {
      // Only refund when the request failed before billable generation (pre-dispatch or explicit 4xx rejection).
      // Do not refund on timeouts or ambiguous 5xx failures where OpenAI may have already billed tokens.
      if (
        consumedCall &&
        err instanceof ApiError &&
        REFUNDABLE_AI_ERROR_CODES.has(err.code)
      ) {
        await refundCacheAiCall(slug).catch(() => {});
      }
      throw err;
    }

    if (consumedCall && summary.isFallback) {
      latestAiCallsUsed = await refundCacheAiCall(slug).catch(() => latestAiCallsUsed);
      consumedCall = false;
    }

    let updatedView: PublicCacheView = {
      ...cacheResult.view,
      aiCallsUsed: latestAiCallsUsed,
    };

    // Publish every host-generated recap publicly to the top of the flock (prepend to history)
    // unless explicitly requested not to persist.
    const shouldPublish = body.pinResult !== false;
    let didPin = false;
    if (shouldPublish) {
      // Re-verify that none of the posts included in the AI input were hidden, edited, or erased while in flight.
      const fresh = await getCacheView(slug, auth);
      if (
        fresh.status === "ok" &&
        isPreIncludedContentStillVisible(fresh.view, preVisibleSnapshot)
      ) {
        const existingRecaps =
          fresh.view.aiRecaps ??
          (fresh.view.pinnedAiSummary ? [fresh.view.pinnedAiSummary] : []);
        const packed = packAiRecaps([summary, ...existingRecaps]);
        updatedView = await updateHostSettings(slug, auth, {
          pinnedAiSummary: packed,
        });
        didPin = true;
        scheduleCacheSync(updatedView.slug);
      }
    } else if (consumedCall) {
      scheduleCacheSync(updatedView.slug);
    }

    return NextResponse.json(
      {
        summary,
        pinned: didPin,
        view: updatedView,
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
