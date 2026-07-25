import { listChannels } from "@/db";
import { ChannelManager } from "@/components/ChannelManager";

export const dynamic = "force-dynamic";

export default function ChannelsPage() {
  return <ChannelManager channels={listChannels()} />;
}
