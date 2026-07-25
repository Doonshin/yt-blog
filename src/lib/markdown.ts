import { marked } from "marked";

marked.setOptions({ gfm: true, breaks: false });

// Local copy rather than an import from ./youtube — this module runs in the
// browser too, and that one pulls in the XML parser.
function watchUrl(videoId: string, seconds: number): string {
  return `https://www.youtube.com/watch?v=${videoId}&t=${Math.floor(seconds)}s`;
}

const TIMESTAMP = /\[(\d{1,2}:\d{2}(?::\d{2})?)\](?!\()/g;

function toSeconds(stamp: string): number {
  const parts = stamp.split(":").map(Number);
  return parts.length === 3
    ? parts[0] * 3600 + parts[1] * 60 + parts[2]
    : parts[0] * 60 + parts[1];
}

/**
 * Render model-authored Markdown, turning bare [m:ss] into deep links.
 *
 * `<` is escaped first: marked passes raw HTML straight through, and the body
 * is model output derived from third-party captions, so nothing in it should
 * be able to inject markup.
 */
export function renderArticle(markdown: string, videoId: string): string {
  const linked = markdown
    .replace(/</g, "&lt;")
    .replace(TIMESTAMP, (_match, stamp: string) => `[${stamp}](${watchUrl(videoId, toSeconds(stamp))})`);
  return marked.parse(linked, { async: false });
}

/** Same, without timestamp linking — digests span several videos. */
export function renderMarkdown(markdown: string): string {
  return marked.parse(markdown.replace(/</g, "&lt;"), { async: false });
}
