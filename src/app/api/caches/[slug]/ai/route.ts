import { NextResponse } from "next/server";
import { isAiConfigured, runAiOrganize } from "@/lib/ai";
import { emitCacheSync } from "@/lib/events";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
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
    const { slug } = await params;
    const auth = extractAuthFromRequest(req);
    const body = await parseJsonBody<{
      mode?: AiOrganizeMode;
      customPrompt?: string;
      pinResult?: boolean;
      locale?: "en" | "zh";
    }>(req);

    const mode: AiOrganizeMode =
      body.mode && ALLOWED_MODES.has(body.mode) ? body.mode : "organize";
    const locale: "en" | "zh" = body.locale === "zh" ? "zh" : "en";

    const cacheResult = await getCacheView(slug, auth);
    if (cacheResult.status === "not_found") {
      throw new ApiError(404, "NOT_FOUND", "Cache not found or expired.");
    }
    if (cacheResult.status === "pin_required") {
      throw new ApiError(401, "PIN_REQUIRED", "Valid PIN required.");
    }

    // Require room membership (joined participant or host) before spending live GPT credits
    if (isAiConfigured() && !cacheResult.view.isHost && !cacheResult.view.mySlotId) {
      throw new ApiError(
        403,
        "JOIN_REQUIRED",
        "Join the cache before running AI Organize."
      );
    }

    const preHiddenCount = cacheResult.view.hiddenCount;
    const summary = await runAiOrganize(
      cacheResult.view,
      mode,
      body.customPrompt,
      locale
    );

    let updatedView = cacheResult.view;
    let didPin = false;
    if (body.pinResult && cacheResult.view.isHost) {
      // Re-verify visibility state hasn't changed while the AI request was in flight
      const fresh = await getCacheView(slug, auth);
      if (
        fresh.status === "ok" &&
        !fresh.view.isBlind &&
        fresh.view.hiddenCount === preHiddenCount
      ) {
        updatedView = await updateHostSettings(slug, auth, {
          pinnedAiSummary: summary,
        });
        didPin = true;
        await emitCacheSync(updatedView.slug);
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
