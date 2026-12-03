import { NextResponse } from "next/server";
import { enforceRateLimit, handleApiError } from "@/lib/http";
import { ApiError, exportUserData } from "@/lib/store";
import { getAuthenticatedUser } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      throw new ApiError(401, "AUTH_REQUIRED", "Sign in to export your account data.");
    }

    enforceRateLimit(
      `account-export:${user.id}`,
      10,
      60_000,
      "RATE_LIMITED",
      "Too many export requests. Please wait a minute and try again."
    );

    const data = await exportUserData(user.id);
    const payload = {
      ...data,
      account: {
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        provider: user.provider,
      },
      notice:
        "This export contains personal data associated with your signed-in Popflock account (GDPR Articles 15 & 20). Room credentials stored only in your browser localStorage can be exported separately from Privacy Settings.",
    };

    const dateStamp = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="popflock-data-export-${dateStamp}.json"`,
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
