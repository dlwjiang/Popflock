import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import { handleApiError, parseJsonBody, resolveRequestAuth } from "@/lib/http";
import { ApiError, toggleVote } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    const body = await parseJsonBody<{ targetSlotId?: unknown }>(req);

    if (typeof body.targetSlotId !== "string" || !body.targetSlotId.trim()) {
      throw new ApiError(400, "MISSING_TARGET", "targetSlotId must be a non-empty string.");
    }

    const view = await toggleVote(slug, auth, body.targetSlotId.trim());
    scheduleCacheSync(view.slug);

    return NextResponse.json({ view }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
