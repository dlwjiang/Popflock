import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import {
  assertSameOriginForCookieMutation,
  handleApiError,
  resolveRequestAuth,
} from "@/lib/http";
import { claimCacheHost } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

/**
 * POST /api/caches/:slug/claim
 * Links an anonymous host's flock to the currently signed-in account.
 * Requires both an active Supabase Auth session AND a valid X-Host-Token header.
 */
export async function POST(req: Request, { params }: RouteParams) {
  try {
    assertSameOriginForCookieMutation(req, { requireForCookieSession: true });
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    const result = await claimCacheHost(slug, auth);
    if (result.claimed) {
      scheduleCacheSync(result.view.slug);
    }
    return NextResponse.json(result, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
