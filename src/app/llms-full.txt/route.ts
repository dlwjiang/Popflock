import { NextResponse } from "next/server";
import { buildSiteLlmsFullTxt, resolveRequestOrigin } from "@/lib/agent-guide";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const origin = resolveRequestOrigin(req);
  return new NextResponse(buildSiteLlmsFullTxt(origin), {
    status: 200,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
