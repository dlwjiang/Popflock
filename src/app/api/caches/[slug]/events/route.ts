import { subscribeCacheEvents } from "@/lib/events";
import { extractAuthFromRequest } from "@/lib/http";
import { getCacheView } from "@/lib/store";
import { isValidSlug, normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function GET(req: Request, { params }: RouteParams) {
  const { slug: rawSlug } = await params;
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlug(slug)) {
    return new Response("Invalid cache slug", { status: 400 });
  }

  const auth = extractAuthFromRequest(req);
  const access = await getCacheView(slug, auth);
  if (access.status === "not_found") {
    return new Response("Cache not found", { status: 404 });
  }
  if (access.status === "pin_required") {
    return new Response("PIN required", { status: 401 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // stream already closed
        }
      };

      send("connected", { slug, at: new Date().toISOString() });

      const unsubscribe = subscribeCacheEvents(slug, (evt) => {
        send("sync", evt);
      });

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
        } catch {
          clearInterval(keepAlive);
        }
      }, 20_000);

      const cleanup = () => {
        clearInterval(keepAlive);
        unsubscribe();
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      req.signal.addEventListener("abort", cleanup, { once: true });
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
