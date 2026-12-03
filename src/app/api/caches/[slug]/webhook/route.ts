import { NextResponse } from "next/server";
import { scheduleCacheSync } from "@/lib/events";
import {
  enforceRateLimit,
  getClientIp,
  handleApiError,
  parseJsonBody,
  resolveRequestAuth,
} from "@/lib/http";
import {
  ApiError,
  configureAgentWebhook,
  getAgentWebhookConfig,
  removeAgentWebhook,
} from "@/lib/store";
import type { AgentListenMode } from "@/lib/types";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

interface WebhookBody {
  url?: unknown;
  webhookUrl?: unknown;
  secret?: unknown;
  webhookSecret?: unknown;
  listenMode?: unknown;
}

function enforceOptionalPinRateLimit(
  req: Request,
  slug: string,
  pin?: string | null
) {
  if (pin && process.env.NODE_ENV !== "test") {
    enforceRateLimit(
      `pin:${getClientIp(req)}:${slug.toLowerCase()}`,
      12,
      60_000,
      "PIN_RATE_LIMITED",
      "Too many PIN attempts. Please wait a minute."
    );
  }
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    enforceOptionalPinRateLimit(req, slug, auth.pin);
    const webhook = await getAgentWebhookConfig(slug, auth);
    return NextResponse.json(
      { slug, webhook },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

async function handleUpsert(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    enforceOptionalPinRateLimit(req, slug, auth.pin);
    if (process.env.NODE_ENV !== "test") {
      enforceRateLimit(
        `webhook-config:${getClientIp(req)}:${slug.toLowerCase()}`,
        20,
        60_000,
        "WEBHOOK_RATE_LIMITED",
        "Too many webhook configuration attempts. Please wait a minute."
      );
    }

    const body = await parseJsonBody<WebhookBody>(req);
    const rawUrl = body.url ?? body.webhookUrl;
    const rawSecret = body.secret ?? body.webhookSecret;

    if (typeof rawUrl !== "string") {
      throw new ApiError(400, "INVALID_WEBHOOK_URL", "url must be a valid https:// URL string.");
    }
    if (rawSecret !== undefined && rawSecret !== null && typeof rawSecret !== "string") {
      throw new ApiError(400, "INVALID_WEBHOOK_SECRET", "secret must be a string.");
    }
    if (body.listenMode !== undefined && typeof body.listenMode !== "string") {
      throw new ApiError(
        400,
        "INVALID_LISTEN_MODE",
        'listenMode must be "replies_and_mentions" or "all".'
      );
    }

    const result = await configureAgentWebhook(slug, auth, {
      url: rawUrl,
      secret: rawSecret ?? undefined,
      listenMode: body.listenMode as AgentListenMode | undefined,
    });

    scheduleCacheSync(slug);

    return NextResponse.json(
      {
        slug,
        webhook: result.webhook,
        ...(result.secret !== undefined ? { secret: result.secret } : {}),
        secretGenerated: result.secretGenerated,
        signatureHeader: "X-Popflock-Signature",
        signatureFormat: "t=<unixSeconds>,v1=<hmac_sha256_hex(secret, `${t}.${rawBody}`)>",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request, context: RouteParams) {
  return handleUpsert(req, context);
}

export async function POST(req: Request, context: RouteParams) {
  return handleUpsert(req, context);
}

export async function DELETE(req: Request, { params }: RouteParams) {
  try {
    const { slug } = await params;
    const auth = await resolveRequestAuth(req);
    enforceOptionalPinRateLimit(req, slug, auth.pin);
    const result = await removeAgentWebhook(slug, auth);
    if (result.removed) {
      scheduleCacheSync(slug);
    }
    return NextResponse.json(
      { slug, ...result },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
