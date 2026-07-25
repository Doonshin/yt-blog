import Link from "next/link";
import { notFound } from "next/navigation";
import { getDigest, getVideo } from "@/db";
import { renderMarkdown } from "@/lib/markdown";

export const dynamic = "force-dynamic";

export default async function DigestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const digest = getDigest(Number(id));
  if (!digest) notFound();

  const videoIds = JSON.parse(digest.video_ids) as string[];
  const videos = videoIds.map(getVideo);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/digest" className="text-sm opacity-60 hover:opacity-100">
        ← まとめ一覧
      </Link>

      <article
        className="prose-article mt-6"
        dangerouslySetInnerHTML={{ __html: renderMarkdown(digest.body) }}
      />

      <section className="mt-12 border-t border-black/10 pt-6 dark:border-white/10">
        <h2 className="mb-3 text-sm font-semibold opacity-70">元になった動画</h2>
        <ol className="space-y-2 text-sm">
          {videos.map((video, i) =>
            video ? (
              <li key={video.id}>
                <span className="opacity-50">動画{i + 1}: </span>
                <Link href={`/video/${video.id}`} className="text-[var(--color-accent)] hover:underline">
                  {video.title}
                </Link>
                <span className="opacity-50"> — {video.channel_title}</span>
              </li>
            ) : (
              <li key={videoIds[i]} className="opacity-50">
                動画{i + 1}: (削除済み)
              </li>
            ),
          )}
        </ol>
        <p className="mt-6 text-xs opacity-50">
          {digest.model} で生成 · {digest.created_at} UTC
        </p>
      </section>
    </div>
  );
}
