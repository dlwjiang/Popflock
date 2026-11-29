import { NextResponse } from "next/server";
import { emitCacheSync } from "@/lib/events";
import { extractAuthFromRequest, handleApiError, parseJsonBody } from "@/lib/http";
import { updateHostSettings, type HostPatchInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function PATCH(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = extractAuthFromRequest(req);
    const body = await parseJsonBody<HostPatchInput>(req);

    const view = await updateHostSettings(slug, auth, body);
    await emitCacheSync(view.slug);

    return NextResponse.json({ view }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
