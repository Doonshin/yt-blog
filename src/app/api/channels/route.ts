import { deleteChannel, insertVideos, listChannels, upsertChannel } from "@/db";
import { fetchChannelFeed, fetchChannelThumbnail, resolveChannelId } from "@/lib/youtube";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  return Response.json({ channels: listChannels() });
}

/** Register a channel from a URL, handle, or bare id — then pull its feed once. */
export async function POST(req: Request) {
  let input: string;
  try {
    ({ url: input } = (await req.json()) as { url: string });
  } catch {
    return Response.json({ error: "リクエストの形式が不正です。" }, { status: 400 });
  }

  if (!input?.trim()) {
    return Response.json({ error: "チャンネルの URL を入力してください。" }, { status: 400 });
  }

  try {
    const channelId = await resolveChannelId(input);
    const feed = await fetchChannelFeed(channelId);
    const thumbnail = await fetchChannelThumbnail(channelId);

    upsertChannel({
      id: channelId,
      title: feed.channelTitle,
      thumbnail,
      source: "rss",
    });
    const inserted = insertVideos(feed.videos);

    return Response.json({ channelId, title: feed.channelTitle, inserted });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json({ error: "id が必要です。" }, { status: 400 });
  deleteChannel(id);
  return Response.json({ ok: true });
}
