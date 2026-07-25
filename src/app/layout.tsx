import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "yt-blog",
  description: "登録チャンネルの動画を、押したときだけ記事にするセルフホスト型リーダー",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ja">
      <body className="min-h-screen antialiased">
        <header className="border-b border-black/10 dark:border-white/10">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-4">
            <Link href="/" className="text-lg font-bold tracking-tight">
              yt-blog
            </Link>
            <nav className="flex items-center gap-5 text-sm">
              <Link href="/" className="opacity-70 hover:opacity-100">
                動画
              </Link>
              <Link href="/digest" className="opacity-70 hover:opacity-100">
                まとめ
              </Link>
              <Link href="/channels" className="opacity-70 hover:opacity-100">
                チャンネル
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
      </body>
    </html>
  );
}
