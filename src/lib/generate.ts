import {
  failArticle,
  finishArticle,
  getArticle,
  getVideo,
  markArticleGenerating,
  type VideoWithMeta,
} from "@/db";
import { fetchTranscript, toPromptText } from "./transcript";
import { MODEL, streamArticle, type StreamEvent } from "./llm";

export class GenerationError extends Error {}

/**
 * Generate an article, yielding progress events and persisting the result.
 *
 * Shared by the streaming route and the digest builder so both paths write the
 * same rows and hit the same cache — a digest over videos you've already read
 * costs nothing extra.
 */
export async function* generateArticle(videoId: string): AsyncGenerator<StreamEvent> {
  const video = getVideo(videoId);
  if (!video) throw new GenerationError(`Unknown video: ${videoId}`);

  markArticleGenerating(videoId);

  try {
    const transcript = await fetchTranscript(videoId);
    let body = "";

    for await (const event of streamArticle(articleInput(video, transcript))) {
      if (event.type === "done") body = event.body;
      yield event;
    }

    if (!body.trim()) throw new GenerationError("The model returned an empty article.");
    finishArticle(videoId, body, MODEL);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    failArticle(videoId, message);
    throw err;
  }
}

/** Return the cached article, generating it first if it isn't there yet. */
export async function ensureArticle(videoId: string): Promise<string> {
  const existing = getArticle(videoId);
  if (existing?.status === "done" && existing.body) return existing.body;

  let body = "";
  for await (const event of generateArticle(videoId)) {
    if (event.type === "done") body = event.body;
  }
  return body;
}

function articleInput(
  video: VideoWithMeta,
  transcript: Awaited<ReturnType<typeof fetchTranscript>>,
) {
  return {
    title: video.title,
    channelTitle: video.channel_title,
    publishedAt: new Date(video.published_at).toLocaleDateString("ja-JP"),
    transcript: toPromptText(transcript),
  };
}
