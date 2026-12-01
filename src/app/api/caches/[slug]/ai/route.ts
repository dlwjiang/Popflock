import { NextResponse } from "next/server";
import { isAiConfigured, runAiOrganize } from "@/lib/ai";
import { scheduleCacheSync } from "@/lib/events";
import {
  enforceRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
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

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `ai:${getClientIp(req)}`,
        15,
        60_000,
        "AI_RATE_LIMITED",
        "Too many AI Recap requests. Please wait a minute and try again."
      );
    }

    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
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

    const cacheResult = await getCacheView(slug, auth, { freshPlan: true });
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

    const preHiddenCount = cacheResult.view.hiddenCount;
    const aiLimit = cacheResult.view.aiCallsLimit;
    let consumedCall = false;
    let latestAiCallsUsed = cacheResult.view.aiCallsUsed ?? 0;

    if (isAiConfigured() && aiLimit !== null) {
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
      if (consumedCall) {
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
      // Re-verify visibility state hasn't changed while the AI request was in flight
      const fresh = await getCacheView(slug, auth);
      if (
        fresh.status === "ok" &&
        fresh.view.hiddenCount === preHiddenCount
      ) {
        const existingRecaps = fresh.view.aiRecaps ?? (fresh.view.pinnedAiSummary ? [fresh.view.pinnedAiSummary] : []);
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
