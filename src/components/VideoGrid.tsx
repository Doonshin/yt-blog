"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Channel, VideoWithMeta } from "@/db";

const STATUS_LABEL: Record<string, string> = {
  done: "記事あり",
  generating: "生成中",
  failed: "失敗",
};

export function VideoGrid({
  videos,
  channels,
  activeChannelId,
}: {
  videos: VideoWithMeta[];
  channels: Channel[];
  activeChannelId?: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function sync() {
    setBusy("新着を取得中…");
    setError(null);
    try {
      const res = await fetch("/api/sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "同期に失敗しました");
      setBusy(`新着 ${data.inserted} 件`);
      startTransition(() => router.refresh());
      setTimeout(() => setBusy(null), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  }

  async function makeDigest() {
    if (selected.size < 2) {
      setError("まとめるには2本以上選んでください。");
      return;
    }
    setBusy(`${selected.size}本を要約中…（未生成の記事はここで作られます）`);
    setError(null);
    try {
      const res = await fetch("/api/digest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ videoIds: [...selected] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "まとめの生成に失敗しました");
      router.push(`/digest/${data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <ChannelFilter channels={channels} activeChannelId={activeChannelId} />
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => {
              setSelecting((s) => !s);
              setSelected(new Set());
              setError(null);
            }}
            className="rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
          >
            {selecting ? "選択をやめる" : "まとめて要約"}
          </button>
          <button
            onClick={sync}
            disabled={busy !== null}
            className="rounded-md border border-black/15 px-3 py-1.5 text-sm hover:bg-black/5 disabled:opacity-50 dark:border-white/20 dark:hover:bg-white/10"
          >
            新着を取得
          </button>
        </div>
      </div>

      {selecting && (
        <div className="mb-5 flex items-center gap-3 rounded-lg bg-black/5 px-4 py-3 text-sm dark:bg-white/10">
          <span>{selected.size} 本を選択中</span>
          <button
            onClick={makeDigest}
            disabled={selected.size < 2 || busy !== null}
            className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 font-medium text-white disabled:opacity-40"
          >
            まとめを作る
          </button>
        </div>
      )}

      {busy && <p className="mb-4 text-sm opacity-70">{busy}</p>}
      {error && (
        <p className="mb-4 rounded-md bg-red-500/10 px-4 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      {videos.length === 0 ? (
        <EmptyState hasChannels={channels.length > 0} />
      ) : (
        <ul className="grid grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {videos.map((video) => (
            <li key={video.id}>
              <VideoCard
                video={video}
                selecting={selecting}
                selected={selected.has(video.id)}
                onToggle={() => toggle(video.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function VideoCard({
  video,
  selecting,
  selected,
  onToggle,
}: {
  video: VideoWithMeta;
  selecting: boolean;
  selected: boolean;
  onToggle: () => void;
}) {
  const inner = (
    <>
      <div
        className={`relative aspect-video overflow-hidden rounded-lg bg-black/10 dark:bg-white/10 ${
          selected ? "ring-3 ring-[var(--color-accent)]" : ""
        }`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={video.thumbnail}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition group-hover:scale-[1.03]"
        />
        {video.article_status && (
          <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">
            {STATUS_LABEL[video.article_status] ?? video.article_status}
          </span>
        )}
      </div>
      <h2 className="mt-3 line-clamp-2 font-semibold leading-snug">{video.title}</h2>
      <p className="mt-1 text-sm opacity-60">
        {video.channel_title} · {new Date(video.published_at).toLocaleDateString("ja-JP")}
      </p>
    </>
  );

  if (selecting) {
    return (
      <button onClick={onToggle} className="group block w-full text-left">
        {inner}
      </button>
    );
  }
  return (
    <Link href={`/video/${video.id}`} className="group block">
      {inner}
    </Link>
  );
}

function ChannelFilter({
  channels,
  activeChannelId,
}: {
  channels: Channel[];
  activeChannelId?: string;
}) {
  if (channels.length === 0) return <div />;
  return (
    <div className="flex flex-wrap gap-2">
      <FilterChip href="/" active={!activeChannelId} label="すべて" />
      {channels.map((c) => (
        <FilterChip
          key={c.id}
          href={`/?channel=${c.id}`}
          active={activeChannelId === c.id}
          label={c.title}
        />
      ))}
    </div>
  );
}

function FilterChip({ href, active, label }: { href: string; active: boolean; label: string }) {
  return (
    <Link
      href={href}
      className={`rounded-full px-3 py-1 text-sm ${
        active
          ? "bg-[var(--color-accent)] text-white"
          : "border border-black/15 hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10"
      }`}
    >
      {label}
    </Link>
  );
}

function EmptyState({ hasChannels }: { hasChannels: boolean }) {
  return (
    <div className="rounded-lg border border-dashed border-black/20 px-6 py-16 text-center dark:border-white/20">
      <p className="opacity-70">
        {hasChannels
          ? "動画がまだありません。「新着を取得」を押してください。"
          : "チャンネルがまだ登録されていません。"}
      </p>
      {!hasChannels && (
        <Link
          href="/channels"
          className="mt-4 inline-block rounded-md bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white"
        >
          チャンネルを登録する
        </Link>
      )}
    </div>
  );
}
