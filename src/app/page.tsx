import { listChannels, listVideos } from "@/db";
import { VideoGrid } from "@/components/VideoGrid";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ channel?: string }>;
}) {
  const { channel } = await searchParams;
  const channels = listChannels();
  const videos = listVideos({ channelId: channel });

  return <VideoGrid videos={videos} channels={channels} activeChannelId={channel} />;
}
