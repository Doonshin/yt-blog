import { XMLParser } from "fast-xml-parser";
import type { Video } from "@/db";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export class YouTubeError extends Error {}

/**
 * Turn whatever the user pasted into a canonical UC... channel id.
 *
 * Accepts a bare id, /channel/UC..., /@handle, /c/name, /user/name, or a video
 * URL. Everything except the bare-id case needs one page fetch to read the
 * channelId out of the HTML — that keeps registration working with no API key,
 * which is the whole point of the manual path.
 */
export async function resolveChannelId(input: string): Promise<string> {
  const raw = input.trim();
  if (/^UC[\w-]{22}$/.test(raw)) return raw;

  const channelMatch = raw.match(/channel\/(UC[\w-]{22})/);
  if (channelMatch) return channelMatch[1];

  const url = toChannelPageUrl(raw);
  const res = await fetch(url, { headers: { "user-agent": UA, "accept-language": "en" } });
  if (!res.ok) throw new YouTubeError(`Could not load ${url} (HTTP ${res.status})`);

  const html = await res.text();
  const found =
    html.match(/"channelId":"(UC[\w-]{22})"/)?.[1] ??
    html.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ??
    html.match(/channel\/(UC[\w-]{22})/)?.[1];

  if (!found) throw new YouTubeError("Could not find a channel id on that page.");
  return found;
}

function toChannelPageUrl(raw: string): string {
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  if (raw.startsWith("@")) return `https://www.youtube.com/${raw}`;
  return `https://www.youtube.com/@${raw}`;
}

export type FeedResult = {
  channelId: string;
  channelTitle: string;
  videos: Video[];
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
});

/**
 * Read a channel's latest uploads from the public RSS feed.
 *
 * The feed carries the ~15 most recent videos and needs no API key or quota,
 * which is why it's the default ingest path. The Data API can go deeper but
 * costs a Google Cloud project to set up.
 */
export async function fetchChannelFeed(channelId: string): Promise<FeedResult> {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`, {
    headers: { "user-agent": UA },
  });
  if (!res.ok) throw new YouTubeError(`Feed fetch failed for ${channelId} (HTTP ${res.status})`);

  const feed = parser.parse(await res.text())?.feed;
  if (!feed) throw new YouTubeError("Feed was not valid XML.");

  const channelTitle = String(feed.title ?? channelId);
  const entries = asArray(feed.entry);

  const videos: Video[] = entries.flatMap((entry): Video[] => {
    const id = entry?.videoId;
    if (!id) return [];
    const group = entry["group"] ?? {};
    return [
      {
        id: String(id),
        channel_id: channelId,
        title: String(entry.title ?? "(untitled)"),
        thumbnail:
          group?.thumbnail?.["@_url"] ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        published_at: new Date(entry.published ?? Date.now()).toISOString(),
        description: group?.description ? String(group.description) : null,
      },
    ];
  });

  return { channelId, channelTitle, videos };
}

export async function fetchChannelThumbnail(channelId: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.youtube.com/channel/${channelId}`, {
      headers: { "user-agent": UA, "accept-language": "en" },
    });
    if (!res.ok) return null;
    const html = await res.text();
    return html.match(/"avatar":\{"thumbnails":\[\{"url":"([^"]+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function asArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

export function watchUrl(videoId: string, seconds?: number): string {
  const base = `https://www.youtube.com/watch?v=${videoId}`;
  return seconds === undefined ? base : `${base}&t=${Math.floor(seconds)}s`;
}
