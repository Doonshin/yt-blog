import Link from "next/link";
import { listDigests } from "@/db";

export const dynamic = "force-dynamic";

export default function DigestListPage() {
  const digests = listDigests();

  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-6 text-2xl font-bold">まとめ</h1>

      {digests.length === 0 ? (
        <div className="rounded-lg border border-dashed border-black/20 px-6 py-16 text-center dark:border-white/20">
          <p className="opacity-70">まとめはまだありません。</p>
          <p className="mt-2 text-sm opacity-50">
            一覧で「まとめて要約」を押し、2本以上の動画を選ぶと作れます。
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-black/10 dark:divide-white/10">
          {digests.map((digest) => (
            <li key={digest.id} className="py-4">
              <Link href={`/digest/${digest.id}`} className="group block">
                <h2 className="font-semibold group-hover:text-[var(--color-accent)]">
                  {digest.title}
                </h2>
                <p className="mt-1 text-sm opacity-60">
                  {(JSON.parse(digest.video_ids) as string[]).length} 本 · {digest.created_at} UTC
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
