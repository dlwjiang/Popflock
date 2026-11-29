import { NextResponse } from "next/server";
import { ApiError, type AuthContext } from "./store";

export function extractAuthFromRequest(req: Request): AuthContext {
  const authHeader = req.headers.get("authorization");
  let bearerToken: string | null = null;
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    bearerToken = authHeader.slice(7).trim() || null;
  }

  const authorToken = req.headers.get("x-author-token")?.trim() || bearerToken;
  const hostToken = req.headers.get("x-host-token")?.trim() || null;
  // Accept PIN strictly via header so reusable passcodes never leak into URLs or server logs.
  const pin = req.headers.get("x-cache-pin")?.trim() || null;

  return { authorToken, hostToken, pin };
}

export async function parseJsonBody<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: err.message, code: err.code },
      { status: err.status }
    );
  }
  const message = err instanceof Error ? err.message : "Unexpected server error.";
  return NextResponse.json(
    { error: message, code: "INTERNAL_ERROR" },
    { status: 500 }
  );
}
