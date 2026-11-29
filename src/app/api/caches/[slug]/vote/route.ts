import { NextResponse } from "next/server";
import { emitCacheSync } from "@/lib/events";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
import { ApiError, toggleVote } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = extractAuthFromRequest(req);
    const body = await parseJsonBody<{ targetSlotId?: string }>(req);

    if (!body.targetSlotId?.trim()) {
      throw new ApiError(400, "MISSING_TARGET", "targetSlotId is required.");
    }

    const view = await toggleVote(slug, auth, body.targetSlotId.trim());
    await emitCacheSync(view.slug);

    return NextResponse.json({ view }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
