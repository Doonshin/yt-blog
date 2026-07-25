import Anthropic from "@anthropic-ai/sdk";

/**
 * Opus 5 by default. Cost scales with what you actually read, not with what
 * your channels upload, so the expensive-model default is affordable here —
 * override with ANTHROPIC_MODEL if you disagree.
 */
export const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-opus-5";

/** `low` | `medium` | `high` | `xhigh` | `max`. Summarization does not need depth. */
const EFFORT = (process.env.ANTHROPIC_EFFORT ?? "medium") as
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

let client: Anthropic | null = null;

export function getClient(): Anthropic {
  if (!client) client = new Anthropic();
  return client;
}

export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

const ARTICLE_SYSTEM = `あなたは YouTube 動画の文字起こしを、読み応えのある日本語のブログ記事に変換する編集者です。

出力ルール:
- Markdown のみを出力する。前置き・後書き・「以下が記事です」のような文言は書かない。
- 構成は次の順:
  1. # 見出し（動画タイトルの丸写しではなく、内容を表す見出し）
  2. 3行以内の要約（箇条書きではなく短い段落）
  3. ## で区切った本文セクション（内容に応じて3〜7個）
  4. ## 要点 — 箇条書きで5個以内
  5. 話者が明確な行動を提示している場合のみ ## アクション
- 重要な主張・数値・固有名詞が出てくる箇所には必ず [m:ss] 形式のタイムスタンプを本文中に置く。
  文字起こし中の [m:ss] マーカーをそのまま引用すること。捏造しない。
- 文字起こしにない情報を足さない。話者が言っていないことを推測で書かない。
- 自動字幕の誤認識と思われる箇所は、文脈から自然な表記に直してよい。
- 読了時間 5〜10 分程度。動画が短ければそれに応じて短くする。
- 「この動画では」「話者は」のような要約臭い言い回しを避け、内容そのものを書く。`;

const DIGEST_SYSTEM = `あなたは複数の記事を横断して一本の統合メモにまとめる編集者です。

出力ルール:
- Markdown のみを出力する。前置きは書かない。
- 構成は次の順:
  1. # 見出し（扱った話題を表すもの）
  2. ## 全体の主旨 — 短い段落
  3. ## 共通していた主張 — 箇条書き
  4. ## 食い違っていた点 — 箇条書き。無ければ「特になし」と書く
  5. ## 各動画固有の情報 — 動画ごとに小見出しを立てて要点だけ
- すべての項目について、由来する動画を (動画1) のような番号で示す。番号は入力に付与されたものを使う。
- 入力にない情報を足さない。無理に共通点を作らない。`;

export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "thinking" }
  | { type: "done"; body: string };

/**
 * Stream an article. Yields text deltas so the page can render as it arrives —
 * a long video takes tens of seconds end to end, and showing nothing for that
 * long reads as a broken page.
 */
export async function* streamArticle(input: {
  title: string;
  channelTitle: string;
  publishedAt: string;
  transcript: string;
}): AsyncGenerator<StreamEvent> {
  const stream = getClient().messages.stream({
    model: MODEL,
    max_tokens: 16000,
    system: ARTICLE_SYSTEM,
    output_config: { effort: EFFORT },
    messages: [
      {
        role: "user",
        content: `チャンネル: ${input.channelTitle}
動画タイトル: ${input.title}
公開日: ${input.publishedAt}

以下は自動字幕を含む文字起こしです。行頭の [m:ss] はその発言の開始時刻です。

---
${input.transcript}
---

この動画の記事を書いてください。`,
      },
    ],
  });

  let announcedThinking = false;
  let body = "";

  for await (const event of stream) {
    if (event.type === "content_block_start" && event.content_block.type === "thinking") {
      if (!announcedThinking) {
        announcedThinking = true;
        yield { type: "thinking" };
      }
    }
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      body += event.delta.text;
      yield { type: "text", text: event.delta.text };
    }
  }

  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") {
    throw new Error("The model declined to generate an article for this video.");
  }
  yield { type: "done", body: body.trim() };
}

/**
 * Synthesize several articles into one note.
 *
 * Deliberately takes the generated articles rather than raw transcripts: five
 * hour-long videos of raw captions is a few hundred thousand tokens, while five
 * articles is a few thousand — and it makes the single-video feature a
 * building block for this one instead of a parallel code path.
 */
export async function generateDigest(
  articles: { title: string; channelTitle: string; body: string }[],
): Promise<string> {
  const numbered = articles
    .map(
      (a, i) =>
        `## 動画${i + 1}: ${a.title}（${a.channelTitle}）\n\n${a.body}`,
    )
    .join("\n\n---\n\n");

  const stream = getClient().messages.stream({
    model: MODEL,
    max_tokens: 16000,
    system: DIGEST_SYSTEM,
    output_config: { effort: EFFORT },
    messages: [
      {
        role: "user",
        content: `以下は ${articles.length} 本の動画から生成した記事です。これらを横断して統合メモを作ってください。\n\n${numbered}`,
      },
    ],
  });

  const final = await stream.finalMessage();
  if (final.stop_reason === "refusal") {
    throw new Error("The model declined to generate this digest.");
  }
  return final.content
    .filter((block): block is Anthropic.TextBlock => block.type === "text")
    .map((block) => block.text)
    .join("")
    .trim();
}
