import { subscribeCacheEvents } from "@/lib/events";
import { handleApiError, resolveRequestAuth } from "@/lib/http";
import { getCacheView } from "@/lib/store";
import { isValidSlug, normalizeSlug } from "@/lib/words";

export const dynamic = "force-dynamic";

interface RouteParams {
  params: Promise<{ slug: string }>;
}

export async function GET(req: Request, { params }: RouteParams) {
  try {
    const { slug: rawSlug } = await params;
    const slug = normalizeSlug(rawSlug);
    if (!isValidSlug(slug)) {
      return new Response("Invalid cache slug", { status: 400 });
    }

    const auth = await resolveRequestAuth(req);
    const access = await getCacheView(slug, auth);
    if (access.status === "not_found") {
      return new Response("Cache not found", { status: 404 });
    }
    if (access.status === "pin_required") {
      return new Response("PIN required", { status: 401 });
    }

    const encoder = new TextEncoder();
    let cleanup: () => void = () => {};

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (req.signal.aborted) {
          try {
            controller.close();
          } catch {
            // already closed
          }
          return;
        }

        let cleanedUp = false;
        let unsubscribe: () => void = () => {};
        let keepAlive: ReturnType<typeof setInterval> | null = null;

        const doCleanup = () => {
          if (cleanedUp) return;
          cleanedUp = true;
          if (keepAlive !== null) {
            clearInterval(keepAlive);
            keepAlive = null;
          }
          unsubscribe();
          req.signal.removeEventListener("abort", doCleanup);
          try {
            controller.close();
          } catch {
            // ignore
          }
        };
        cleanup = doCleanup;

        const send = (event: string, data: unknown) => {
          if (cleanedUp) return;
          try {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
            );
          } catch {
            doCleanup();
          }
        };

        send("connected", { slug, at: new Date().toISOString() });

        unsubscribe = subscribeCacheEvents(slug, (evt) => {
          send("sync", evt);
        });

        keepAlive = setInterval(() => {
          if (cleanedUp) return;
          try {
            controller.enqueue(encoder.encode(": keepalive\n\n"));
          } catch {
            doCleanup();
          }
        }, 20_000);

        req.signal.addEventListener("abort", doCleanup, { once: true });
      },
      cancel() {
        cleanup();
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
  } catch (err) {
    return handleApiError(err);
  }
}
