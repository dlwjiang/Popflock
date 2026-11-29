import { NextResponse } from "next/server";
import { handleApiError, parseJsonBody } from "@/lib/http";
import { createCache, type CreateCacheInput } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await parseJsonBody<CreateCacheInput>(req);
    const result = await createCache({
      prompt: body.prompt,
      pollOptions: Array.isArray(body.pollOptions)
        ? body.pollOptions.filter((v): v is string => typeof v === "string")
        : undefined,
      pin: body.pin,
      ttlHours: body.ttlHours,
      displayName: body.displayName,
      avatarId: typeof body.avatarId === "string" ? body.avatarId : undefined,
      isAgent: body.isAgent,
      isBlind: body.isBlind,
      votingEnabled: body.votingEnabled,
      maxVotesPerAuthor: body.maxVotesPerAuthor,
    });

    const res = NextResponse.json(result, { status: 201 });
    res.headers.set("X-Author-Token", result.authorToken);
    res.headers.set("X-Host-Token", result.hostToken);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
