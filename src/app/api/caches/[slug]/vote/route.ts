import { NextResponse } from "next/server";
import { hashSecret } from "@/lib/crypto";
import { scheduleCacheSync } from "@/lib/events";
import {
  assertSameOriginForCookieMutation,
  enforceRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
  withPinAttemptGuard,
} from "@/lib/http";
import { ApiError, toggleVote } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function POST(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.authorToken || auth.hostToken),
    });

    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(`vote:ip:${getClientIp(req)}`, 120, 60_000);
      if (auth.authorToken) {
        enforceRateLimit(`vote:tok:${hashSecret(auth.authorToken).slice(0, 16)}`, 60, 60_000);
      }
    }

    const body = await parseJsonBody<{ targetSlotId?: unknown }>(req);

    if (typeof body.targetSlotId !== "string" || !body.targetSlotId.trim()) {
      throw new ApiError(400, "MISSING_TARGET", "targetSlotId must be a non-empty string.");
    }

    const view = await withPinAttemptGuard(req, slug, auth.pin, () =>
      toggleVote(slug, auth, (body.targetSlotId as string).trim())
    );
    scheduleCacheSync(view.slug);

    return NextResponse.json({ view }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
