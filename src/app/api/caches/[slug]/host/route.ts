import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import {
  assertSameOriginForCookieMutation,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
} from "@/lib/http";
import { deleteCache, updateHostSettings, type HostPatchInput } from "@/lib/store";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function PATCH(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.hostToken),
    });
    const body = await parseJsonBody<HostPatchInput>(req);

    const view = await updateHostSettings(slug, auth, body);
    scheduleCacheSync(view.slug);

    return NextResponse.json({ view }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    assertSameOriginForCookieMutation(req, {
      hasExplicitToken: Boolean(auth.hostToken),
    });

    const result = await deleteCache(slug, auth);
    scheduleCacheSync(result.slug);

    return NextResponse.json({ deleted: true, slug: result.slug }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
