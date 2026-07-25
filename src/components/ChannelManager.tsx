"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Channel } from "@/db";

export function ChannelManager({ channels }: { channels: Channel[] }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "登録に失敗しました");
      setMessage(`「${data.title}」を登録しました（動画 ${data.inserted} 件）`);
      setUrl("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(channel: Channel) {
    if (!confirm(`「${channel.title}」と、その動画・記事をすべて削除します。よろしいですか？`)) {
      return;
    }
    await fetch(`/api/channels?id=${channel.id}`, { method: "DELETE" });
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-2 text-2xl font-bold">チャンネル</h1>
      <p className="mb-6 text-sm opacity-60">
        URL・ハンドル（@name）・チャンネル ID のいずれでも登録できます。API キーは不要で、公開 RSS
        フィードから新着を取得します。
      </p>

      <form onSubmit={add} className="mb-4 flex gap-2">
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.youtube.com/@example"
          className="flex-1 rounded-md border border-black/15 bg-transparent px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)] dark:border-white/20"
        />
        <button
          type="submit"
          disabled={busy || !url.trim()}
          className="rounded-md bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "登録中…" : "登録"}
        </button>
      </form>

      {message && <p className="mb-4 text-sm text-green-700 dark:text-green-400">{message}</p>}
      {error && (
        <p className="mb-4 rounded-md bg-red-500/10 px-4 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      {channels.length === 0 ? (
        <p className="py-10 text-center text-sm opacity-50">まだ登録がありません。</p>
      ) : (
        <ul className="divide-y divide-black/10 dark:divide-white/10">
          {channels.map((channel) => (
            <li key={channel.id} className="flex items-center gap-3 py-3">
              {channel.thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={channel.thumbnail} alt="" className="h-9 w-9 rounded-full" />
              ) : (
                <div className="h-9 w-9 rounded-full bg-black/10 dark:bg-white/10" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{channel.title}</p>
                <p className="truncate text-xs opacity-50">{channel.id}</p>
              </div>
              <button
                onClick={() => remove(channel)}
                className="text-sm opacity-50 hover:text-red-600 hover:opacity-100"
              >
                削除
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
