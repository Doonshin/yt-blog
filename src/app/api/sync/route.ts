import { insertVideos, listChannels, upsertChannel } from "@/db";
import { fetchChannelFeed } from "@/lib/youtube";

export const runtime = "nodejs";
export const maxDuration = 120;

/** Pull each registered channel's RSS feed and insert anything new. */
export async function POST() {
  const channels = listChannels();
  let inserted = 0;
  const failures: string[] = [];

  const results = await Promise.allSettled(
    channels.map(async (channel) => {
      const feed = await fetchChannelFeed(channel.id);
      upsertChannel({
        id: channel.id,
        title: feed.channelTitle,
        thumbnail: channel.thumbnail,
        source: channel.source,
      });
      return insertVideos(feed.videos);
    }),
  );

  results.forEach((result, i) => {
    if (result.status === "fulfilled") inserted += result.value;
    else failures.push(`${channels[i].title}: ${String(result.reason)}`);
  });

  return Response.json({ inserted, channels: channels.length, failures });
}
