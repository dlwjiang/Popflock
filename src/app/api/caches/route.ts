import { NextResponse } from "next/server";
import {
  assertSameOriginForCookieMutation,
  enforceDistributedRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
} from "@/lib/http";
import { ApiError, createCache, getUserProfile, type CreateCacheInput } from "@/lib/store";
import { getAuthenticatedUser } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    assertSameOriginForCookieMutation(req);

    if (process.env.NODE_ENV !== "test") {
      await enforceDistributedRateLimit(
        `create:${getClientIp(req)}`,
        20,
        60_000,
        "CREATE_RATE_LIMITED",
        "Too many flocks created recently. Please wait a moment and try again."
      );
    }

    const body = await parseJsonBody<CreateCacheInput>(req);
    if (body.slug !== undefined && body.slug !== null && typeof body.slug !== "string") {
      throw new ApiError(400, "INVALID_SLUG", "slug must be a string.");
    }
    if (
      body.wordCount !== undefined &&
      body.wordCount !== 2 &&
      body.wordCount !== 12
    ) {
      throw new ApiError(400, "INVALID_WORD_COUNT", "wordCount must be 2 or 12.");
    }
    if (body.prompt !== undefined && typeof body.prompt !== "string") {
      throw new ApiError(400, "INVALID_PROMPT", "prompt must be a string.");
    }
    if (body.pollTitle !== undefined && typeof body.pollTitle !== "string") {
      throw new ApiError(400, "INVALID_POLL_TITLE", "pollTitle must be a string.");
    }
    if (body.pin !== undefined && body.pin !== null && typeof body.pin !== "string") {
      throw new ApiError(400, "INVALID_PIN", "pin must be a string or null.");
    }
    if (body.displayName !== undefined && typeof body.displayName !== "string") {
      throw new ApiError(400, "INVALID_NAME", "displayName must be a string.");
    }
    if (
      body.avatarId !== undefined &&
      body.avatarId !== null &&
      typeof body.avatarId !== "string"
    ) {
      throw new ApiError(400, "INVALID_AVATAR", "avatarId must be a string or null.");
    }

    const user = await getAuthenticatedUser();
    const profile = user ? await getUserProfile(user.id) : null;

    const result = await createCache({
      slug: typeof body.slug === "string" && body.slug.trim() ? body.slug : undefined,
      wordCount: body.wordCount === 12 ? 12 : 2,
      prompt: body.prompt,
      pollTitle: body.pollTitle,
      pollOptions: Array.isArray(body.pollOptions)
        ? body.pollOptions.filter((v): v is string => typeof v === "string")
        : undefined,
      pin: body.pin ?? undefined,
      ttlHours: typeof body.ttlHours === "number" ? body.ttlHours : undefined,
      permanent: body.permanent === true,
      displayName:
        body.displayName?.trim() ||
        profile?.displayName?.trim() ||
        user?.displayName ||
        undefined,
      avatarId:
        typeof body.avatarId === "string" && body.avatarId.trim()
          ? body.avatarId
          : profile?.avatarId ?? undefined,
      isAgent: body.isAgent === true,
      votingEnabled: typeof body.votingEnabled === "boolean" ? body.votingEnabled : undefined,
      ownerUserId: user?.id ?? null,
    });

    const res = NextResponse.json(result, { status: 201 });
    res.headers.set("X-Author-Token", result.authorToken);
    res.headers.set("X-Host-Token", result.hostToken);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
