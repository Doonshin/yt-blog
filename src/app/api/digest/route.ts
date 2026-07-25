import { getVideo, insertDigest } from "@/db";
import { ensureArticle } from "@/lib/generate";
import { generateDigest, hasApiKey, MODEL } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 600;

/**
 * Summarize several videos into one note.
 *
 * Runs on the generated articles, not the raw transcripts — five hour-long
 * videos of captions would be a few hundred thousand tokens, five articles is
 * a few thousand. Any video without an article yet gets one here, and it lands
 * in the cache for when you open it directly.
 */
export async function POST(req: Request) {
  if (!hasApiKey()) {
    return Response.json({ error: "ANTHROPIC_API_KEY が設定されていません。" }, { status: 500 });
  }

  let videoIds: string[];
  try {
    ({ videoIds } = (await req.json()) as { videoIds: string[] });
  } catch {
    return Response.json({ error: "リクエストの形式が不正です。" }, { status: 400 });
  }

  if (!Array.isArray(videoIds) || videoIds.length < 2) {
    return Response.json({ error: "2本以上の動画を指定してください。" }, { status: 400 });
  }
  if (videoIds.length > 10) {
    return Response.json({ error: "一度にまとめられるのは10本までです。" }, { status: 400 });
  }

  const videos = videoIds.map(getVideo);
  const missing = videoIds.filter((_, i) => !videos[i]);
  if (missing.length > 0) {
    return Response.json({ error: `未登録の動画があります: ${missing.join(", ")}` }, { status: 400 });
  }

  try {
    // Sequential on purpose: parallel generation would fan out into concurrent
    // Anthropic requests and multiply the rate-limit surface for a feature
    // that's already the slow path.
    const articles = [];
    for (const [i, videoId] of videoIds.entries()) {
      const body = await ensureArticle(videoId);
      articles.push({
        title: videos[i]!.title,
        channelTitle: videos[i]!.channel_title,
        body,
      });
    }

    const body = await generateDigest(articles);
    const title = body.match(/^#\s+(.+)$/m)?.[1] ?? `${articles.length}本のまとめ`;
    const id = insertDigest({ title, body, videoIds, model: MODEL });

    return Response.json({ id, title });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
