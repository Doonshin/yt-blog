import Link from "next/link";
import { notFound } from "next/navigation";
import { getArticle, getVideo } from "@/db";
import { renderArticle } from "@/lib/markdown";
import { watchUrl } from "@/lib/youtube";
import { ArticleStream } from "@/components/ArticleStream";

export const dynamic = "force-dynamic";

export default async function VideoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const video = getVideo(id);
  if (!video) notFound();

  const article = getArticle(id);
  const cached = article?.status === "done" && article.body;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/" className="text-sm opacity-60 hover:opacity-100">
        ← 一覧に戻る
      </Link>

      <div className="mt-4 mb-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm opacity-70">
        <span>{video.channel_title}</span>
        <span>·</span>
        <span>{new Date(video.published_at).toLocaleDateString("ja-JP")}</span>
        <span>·</span>
        <a
          href={watchUrl(video.id)}
          target="_blank"
          rel="noreferrer"
          className="text-[var(--color-accent)] hover:underline"
        >
          YouTube で見る
        </a>
      </div>

      {cached ? (
        <>
          <article
            className="prose-article"
            dangerouslySetInnerHTML={{ __html: renderArticle(article.body!, video.id) }}
          />
          <p className="mt-12 border-t border-black/10 pt-4 text-xs opacity-50 dark:border-white/10">
            {article.model} で生成 · {article.created_at} UTC
          </p>
        </>
      ) : (
        <ArticleStream videoId={video.id} />
      )}
    </div>
  );
}
