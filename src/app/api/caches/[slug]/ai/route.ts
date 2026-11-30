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
import { ApiError, getCacheView, updateHostSettings } from "@/lib/store";
import type { AiOrganizeMode } from "@/lib/types";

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

    const cacheResult = await getCacheView(slug, auth);
    if (cacheResult.status === "not_found") {
      throw new ApiError(404, "NOT_FOUND", "Flock not found.");
    }
    if (cacheResult.status === "pin_required") {
      throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
    }

    // Require flock membership (joined participant or host) before spending live GPT credits.
    // On frozen flocks where new viewers can't join, gracefully fall back to the local outline.
    const isMember = cacheResult.view.isHost || Boolean(cacheResult.view.mySlotId);
    let forceFallback = false;
    if (isAiConfigured() && !isMember) {
      if (cacheResult.view.isFrozen) {
        forceFallback = true;
      } else {
        throw new ApiError(
          403,
          "JOIN_REQUIRED",
          "Join the flock before running AI Recap."
        );
      }
    }

    const preHiddenCount = cacheResult.view.hiddenCount;
    const summary = await runAiOrganize(
      cacheResult.view,
      mode,
      body.customPrompt,
      locale,
      { forceFallback }
    );

    let updatedView = cacheResult.view;
    let didPin = false;
    if (body.pinResult && cacheResult.view.isHost) {
      // Re-verify visibility state hasn't changed while the AI request was in flight
      const fresh = await getCacheView(slug, auth);
      if (
        fresh.status === "ok" &&
        fresh.view.hiddenCount === preHiddenCount
      ) {
        updatedView = await updateHostSettings(slug, auth, {
          pinnedAiSummary: summary,
        });
        didPin = true;
        scheduleCacheSync(updatedView.slug);
      }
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
