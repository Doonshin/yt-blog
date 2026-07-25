# 引き継ぎ手順（別マシンで動かす）

このファイルは、別の環境でこのプロジェクトを立ち上げ直すための手順書です。
経緯と設計判断は [docs/PROGRESS.md](docs/PROGRESS.md) を参照してください。

---

## 1. これは何か

登録した YouTube チャンネルの動画をサムネイル一覧で表示し、**クリックしたときだけ**記事に変換するセルフホスト型リーダー。複数動画を選んで一本の統合メモにまとめる機能もあります。

**コードは全て書き終わっています。ただし一度も実行検証できていません**（作業マシンのリソース枯渇のため。詳細は §6）。新環境での最初の仕事は動作確認です。

---

## 2. 新環境での起動手順

### 必要なもの

- Node.js 22 以上
- Anthropic API キー — https://console.anthropic.com/settings/keys
- 空きディスク 20GB 以上（`node_modules` + `.next` で 1GB 程度使いますが、余裕が必要）

### 手順

```bash
git clone <repo> && cd yt-blog

# 依存インストール
npm install

# APIキーを設定
cp .env.example .env
$EDITOR .env          # ANTHROPIC_API_KEY=sk-ant-... を記入

# 起動
npm run dev
```

http://localhost:3000 を開きます。

### Docker を使う場合

```bash
cp .env.example .env  # ANTHROPIC_API_KEY を記入
docker compose up
```

Docker イメージには字幕取得のフォールバックである `yt-dlp` が同梱されています。

---

## 3. 最初にやるべき動作確認

この3つを順に通してください。**未検証なので、ここで問題が出る前提で見てください。**

| # | 操作 | 期待する結果 | 失敗したら |
|---|---|---|---|
| 1 | チャンネルタブでURLを登録<br>（`https://www.youtube.com/@example`） | チャンネル名が表示され、一覧にサムネイルが並ぶ | §5「チャンネル登録が失敗する」 |
| 2 | サムネイルをクリック | 数十秒かけて記事が流れるように表示される | §5「記事生成が失敗する」 |
| 3 | 記事中の `[12:34]` をクリック | 動画の該当秒が開く | `src/lib/markdown.ts` の正規表現を確認 |
| 4 | 「まとめて要約」で2本以上選択 | 統合メモが生成される | 単体記事（#2）が通ってから確認 |

### 検証前にビルドを通しておくと安全

```bash
npx tsc --noEmit     # 型チェック（通常数秒）
npm run build        # 本番ビルド（通常1〜2分）
```

**このマシンでは両方ともタイムアウトしました**（環境要因）。新環境で普通に通れば、コードの型は健全です。

---

## 4. ファイルの地図

```
src/
  db/index.ts              SQLite スキーマ + クエリ。ここが唯一の永続化層
  lib/
    youtube.ts             チャンネルID解決 + RSSフィード取得
    transcript.ts          字幕取得（2プロバイダ）★最も壊れやすい
    llm.ts                 Claude 呼び出し。プロンプトはここ
    generate.ts            記事生成の共通ロジック（単体・まとめ両方が使う）
    markdown.ts            Markdown→HTML + タイムスタンプのリンク化
  app/
    page.tsx               一覧（サーバー）
    video/[id]/page.tsx    記事表示（キャッシュがあれば即表示）
    digest/                まとめ一覧・詳細
    channels/page.tsx      チャンネル管理
    api/
      channels/route.ts    チャンネル登録・削除
      sync/route.ts        全チャンネルの新着取得
      articles/[videoId]/  記事生成（NDJSONストリーミング）
      digest/route.ts      まとめ生成
  components/
    VideoGrid.tsx          サムネイル一覧 + 複数選択 + 同期ボタン
    ArticleStream.tsx      ストリーミング受信と逐次レンダリング
    ChannelManager.tsx     チャンネル登録フォーム
```

データは `data/yt-blog.db`（SQLite）に入ります。消せば初期化されます。

---

## 5. 詰まりやすい箇所

### 記事生成が失敗する（最有力）

`src/lib/transcript.ts` が原因である可能性が高いです。ここは YouTube が公式に提供していない経路を使っています。

```bash
brew install yt-dlp    # フォールバック経路を有効化
```

`yt-dlp` が PATH にあれば、innertube 経路が壊れていても自動でそちらに切り替わります。**これで直らない場合は字幕自体が存在しない動画**の可能性があるので、別の動画で試してください。

デバッグ時は生成エラーが `article.error` カラムに残ります。

```bash
sqlite3 data/yt-blog.db "SELECT video_id, status, error FROM article WHERE status='failed';"
```

### チャンネル登録が失敗する

`resolveChannelId()` が YouTube のページHTMLから `channelId` を正規表現で抜いています。HTML構造が変わると壊れます。

回避策として、チャンネルIDを直接入力すれば正規表現を経由しません。`UC` で始まる24文字の文字列です（チャンネルページのソースを `channelId` で検索すれば見つかります）。

### `better-sqlite3` のビルドに失敗する

ネイティブモジュールです。Node のバージョンを変えた場合は再ビルドが必要です。

```bash
npm rebuild better-sqlite3
```

### 記事が英語で出る / 日本語で出したい

プロンプトは `src/lib/llm.ts` の `ARTICLE_SYSTEM` と `DIGEST_SYSTEM` にあります。日本語で書いてあるので日本語で出るはずですが、字幕の言語に引きずられる場合は明示的に指示を足してください。

字幕の優先言語は `.env` の `TRANSCRIPT_LANGS`（既定 `ja,en`）で変えられます。

---

## 6. 前の環境で何が起きたか

**コードの問題ではありません。** 新環境では再現しないはずですが、同じ罠を踏まないための記録です。

| 症状 | 原因 | 対処 |
|---|---|---|
| `npm install` が `ETIMEDOUT` で失敗 | ディスク100%使用（残り285MB） | キャッシュ削除で3GB確保 |
| `package-lock.json` が108バイトに破損 | 上記の書き込み失敗 | ロックファイル削除して再インストール |
| SDK に `output_config` が無く型エラー | `^0.68.0` はマイナー固定なので古い版が入っていた | `^0.115.0` に修正済み |
| ビルドワーカーが SIGKILL | スワップ 4.6GB/6GB 使用のメモリ圧迫 | 未解決 |
| `tsc --noEmit` が7分でタイムアウト | Spotlight再インデックス(47%CPU) + iCloud同期(46%CPU)、ロードアベレージ8〜10 | 未解決 |

**新環境では `npm install` → `npm run build` が普通に通ることを最初に確認してください。** ここが通れば環境は健全です。

---

## 7. 次にやること

### すぐ

- [ ] `npm run build` が通ることを確認
- [ ] §3 の動作確認4項目を通す
- [ ] 字幕取得が実際に動くか確認（innertube / yt-dlp のどちらが使われたかは生成時のエラーメッセージで分かる）

### 動いたら

- [ ] READMEの1画面目に貼るデモGIFを撮る（30秒程度、「サムネイルを押す→記事が流れ出す」が映っていれば十分）
- [ ] GitHub に公開

```bash
git init && git add -A && git commit -m "Initial commit"
gh repo create yt-blog --public --source=. --push
```

### v2以降に送ってあるもの

意図的に v1 から外しています。理由は「蓄積があって初めて意味を持つ機能」だからで、記事が10本の段階では価値がゼロだからです。

- 検索（記事が50本を超えてから。埋め込みは既存記事を一括処理すればよい）
- ナレッジグラフ、クロス創作者比較、AIチューター、タイムライン
- OAuth連携による登録チャンネルの一括インポート
- 過去動画の遡り取得（RSSは直近15本程度しか返さない）
