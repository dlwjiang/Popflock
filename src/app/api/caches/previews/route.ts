import { NextResponse } from "next/server";
import { enforceRateLimit, getClientIp, handleApiError } from "@/lib/http";
import { getCachePreviews } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `previews:${getClientIp(req)}`,
        60,
        60_000,
        "RATE_LIMITED",
        "Too many preview requests. Please wait a moment."
      );
    }

    const url = new URL(req.url);
    const raw = url.searchParams.get("slugs") ?? "";
    const slugs = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const previews = await getCachePreviews(slugs);
    return NextResponse.json(
      { previews },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
