"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { renderArticle } from "@/lib/markdown";

type Phase = "connecting" | "thinking" | "writing" | "done" | "error";

/**
 * Drives on-demand generation: POST, then render the Markdown as it arrives.
 *
 * The article is only generated when someone actually opens the video, so this
 * component is the moment the cost is incurred — and the moment the user is
 * staring at an empty page, which is why partial output goes on screen
 * immediately instead of waiting for the full response.
 */
export function ArticleStream({ videoId }: { videoId: string }) {
  const [markdown, setMarkdown] = useState("");
  const [phase, setPhase] = useState<Phase>("connecting");
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const router = useRouter();

  useEffect(() => {
    // React 18+ strict mode mounts effects twice in dev; a second POST would
    // pay for the same article again.
    if (started.current) return;
    started.current = true;

    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch(`/api/articles/${videoId}`, {
          method: "POST",
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const detail = await res.text().catch(() => "");
          throw new Error(detail || `生成に失敗しました (HTTP ${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          // The route emits newline-delimited JSON events.
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const event = JSON.parse(line) as
              | { type: "thinking" }
              | { type: "text"; text: string }
              | { type: "done" }
              | { type: "error"; message: string };

            if (event.type === "thinking") setPhase("thinking");
            else if (event.type === "text") {
              setPhase("writing");
              setMarkdown((prev) => prev + event.text);
            } else if (event.type === "error") throw new Error(event.message);
            else if (event.type === "done") setPhase("done");
          }
        }

        setPhase((p) => (p === "error" ? p : "done"));
        router.refresh();
      } catch (err) {
        if (controller.signal.aborted) return;
        setPhase("error");
        setError(err instanceof Error ? err.message : String(err));
      }
    })();

    return () => controller.abort();
  }, [videoId, router]);

  if (phase === "error") {
    return (
      <div className="rounded-lg bg-red-500/10 px-5 py-4">
        <p className="font-medium text-red-700 dark:text-red-300">記事を生成できませんでした</p>
        <p className="mt-1 text-sm text-red-700/80 dark:text-red-300/80">{error}</p>
        <button
          onClick={() => window.location.reload()}
          className="mt-3 rounded-md border border-red-500/40 px-3 py-1.5 text-sm text-red-700 dark:text-red-300"
        >
          もう一度試す
        </button>
      </div>
    );
  }

  return (
    <div>
      {markdown === "" && <Placeholder phase={phase} />}
      <article
        className="prose-article"
        dangerouslySetInnerHTML={{ __html: renderArticle(markdown, videoId) }}
      />
      {phase !== "done" && markdown !== "" && (
        <span className="inline-block h-5 w-2 animate-pulse bg-current align-middle" />
      )}
    </div>
  );
}

function Placeholder({ phase }: { phase: Phase }) {
  const label =
    phase === "thinking" ? "構成を考えています…" : "字幕を取得して記事を書いています…";
  return (
    <div>
      <p className="mb-6 text-sm opacity-60">{label}</p>
      <div className="space-y-3">
        {[..."0123456"].map((k, i) => (
          <div
            key={k}
            className="h-4 animate-pulse rounded bg-black/10 dark:bg-white/10"
            style={{ width: `${[92, 78, 96, 60, 88, 70, 84][i]}%` }}
          />
        ))}
      </div>
    </div>
  );
}
