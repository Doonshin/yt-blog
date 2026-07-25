import { getArticle } from "@/db";
import { generateArticle } from "@/lib/generate";
import { hasApiKey } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Generate one article, streaming newline-delimited JSON events.
 *
 * NDJSON rather than SSE: the client is a plain fetch reader, not an
 * EventSource, and SSE cannot POST.
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ videoId: string }> },
) {
  const { videoId } = await params;

  if (!hasApiKey()) {
    return new Response("ANTHROPIC_API_KEY が設定されていません。.env を確認してください。", {
      status: 500,
    });
  }

  const cached = getArticle(videoId);
  if (cached?.status === "done" && cached.body) {
    return jsonLines([{ type: "text", text: cached.body }, { type: "done" }]);
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) =>
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      try {
        for await (const event of generateArticle(videoId)) {
          // `done` carries the full body, which the client already has from
          // the deltas — send the bare signal instead of duplicating it.
          send(event.type === "done" ? { type: "done" } : event);
        }
      } catch (err) {
        send({ type: "error", message: err instanceof Error ? err.message : String(err) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    },
  });
}

function jsonLines(events: unknown[]): Response {
  const body = events.map((e) => `${JSON.stringify(e)}\n`).join("");
  return new Response(body, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
