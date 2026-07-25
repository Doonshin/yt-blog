import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export class TranscriptError extends Error {}

export type Segment = { start: number; text: string };

export type Transcript = {
  segments: Segment[];
  language: string;
  /** Which provider produced this — surfaced in the UI so failures are diagnosable. */
  source: "innertube" | "yt-dlp";
};

/** Preferred caption languages, most-wanted first. Falls back to whatever exists. */
const PREFERRED = (process.env.TRANSCRIPT_LANGS ?? "ja,en").split(",").map((s) => s.trim());

/**
 * Two providers, tried in order:
 *
 *   1. innertube — no external binaries, so `docker compose up` just works.
 *      It talks to the same endpoint the YouTube web player uses, which means
 *      it breaks whenever that response shape shifts.
 *   2. yt-dlp — used only if the binary is on PATH. Slower to set up, far more
 *      durable, and maintained by people who track those shifts for a living.
 */
export async function fetchTranscript(videoId: string): Promise<Transcript> {
  const errors: string[] = [];

  try {
    return await fetchViaInnertube(videoId);
  } catch (err) {
    errors.push(`innertube: ${errorMessage(err)}`);
  }

  try {
    return await fetchViaYtDlp(videoId);
  } catch (err) {
    errors.push(`yt-dlp: ${errorMessage(err)}`);
  }

  throw new TranscriptError(
    `No transcript available for ${videoId}. ${errors.join(" / ")}`,
  );
}

// --- provider 1: innertube ---------------------------------------------------

type CaptionTrack = {
  baseUrl: string;
  languageCode: string;
  kind?: string;
};

async function fetchViaInnertube(videoId: string): Promise<Transcript> {
  const res = await fetch("https://www.youtube.com/youtubei/v1/player", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept-language": "en-US,en",
    },
    body: JSON.stringify({
      videoId,
      context: {
        client: {
          clientName: "ANDROID",
          clientVersion: "20.10.38",
          androidSdkVersion: 34,
          hl: "en",
          gl: "US",
        },
      },
    }),
  });
  if (!res.ok) throw new TranscriptError(`player endpoint returned HTTP ${res.status}`);

  const data = (await res.json()) as {
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
    playabilityStatus?: { status?: string; reason?: string };
  };

  const status = data.playabilityStatus?.status;
  if (status && status !== "OK") {
    throw new TranscriptError(`video not playable (${status}: ${data.playabilityStatus?.reason})`);
  }

  const tracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  if (tracks.length === 0) throw new TranscriptError("no caption tracks on this video");

  const track = pickTrack(tracks);
  const capRes = await fetch(`${track.baseUrl}&fmt=json3`, {
    headers: { "accept-language": "en-US,en" },
  });
  if (!capRes.ok) throw new TranscriptError(`caption fetch returned HTTP ${capRes.status}`);

  const segments = parseJson3(await capRes.text());
  if (segments.length === 0) throw new TranscriptError("caption track was empty");

  return { segments, language: track.languageCode, source: "innertube" };
}

function pickTrack(tracks: CaptionTrack[]): CaptionTrack {
  // Manual captions beat auto-generated ones at equal language preference.
  const score = (t: CaptionTrack) => {
    const langRank = PREFERRED.indexOf(t.languageCode);
    return (langRank === -1 ? PREFERRED.length : langRank) * 2 + (t.kind === "asr" ? 1 : 0);
  };
  return [...tracks].sort((a, b) => score(a) - score(b))[0];
}

type Json3 = {
  events?: { tStartMs?: number; segs?: { utf8?: string }[] }[];
};

function parseJson3(raw: string): Segment[] {
  const data = JSON.parse(raw) as Json3;
  const segments: Segment[] = [];
  for (const event of data.events ?? []) {
    const text = (event.segs ?? [])
      .map((s) => s.utf8 ?? "")
      .join("")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || text === "\n") continue;
    segments.push({ start: (event.tStartMs ?? 0) / 1000, text });
  }
  return segments;
}

// --- provider 2: yt-dlp ------------------------------------------------------

async function fetchViaYtDlp(videoId: string): Promise<Transcript> {
  const dir = await mkdtemp(join(tmpdir(), "yt-blog-"));
  try {
    await execFileAsync(
      "yt-dlp",
      [
        "--skip-download",
        "--write-subs",
        "--write-auto-subs",
        "--sub-langs",
        `${PREFERRED.join(",")},en,-live_chat`,
        "--sub-format",
        "json3",
        "-o",
        join(dir, "%(id)s"),
        `https://www.youtube.com/watch?v=${videoId}`,
      ],
      { timeout: 120_000 },
    );

    const files = (await readdir(dir)).filter((f) => f.endsWith(".json3"));
    if (files.length === 0) throw new TranscriptError("yt-dlp wrote no subtitle file");

    const chosen = pickSubtitleFile(files);
    const segments = parseJson3(await readFile(join(dir, chosen), "utf8"));
    if (segments.length === 0) throw new TranscriptError("subtitle file was empty");

    // Filenames look like "<id>.<lang>.json3".
    const language = chosen.split(".").at(-2) ?? "unknown";
    return { segments, language, source: "yt-dlp" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function pickSubtitleFile(files: string[]): string {
  for (const lang of PREFERRED) {
    const hit = files.find((f) => f.includes(`.${lang}.`));
    if (hit) return hit;
  }
  return files[0];
}

// --- formatting --------------------------------------------------------------

export function formatTimestamp(seconds: number): string {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * Flatten segments into timestamped lines for the prompt.
 *
 * The timestamps are the whole point: they're what lets the model cite a spot
 * in the video, which is how the article stays a companion to the video rather
 * than a replacement for it.
 */
export function toPromptText(transcript: Transcript, intervalSeconds = 20): string {
  const lines: string[] = [];
  let bucketStart = -Infinity;
  let buffer: string[] = [];

  const flush = () => {
    if (buffer.length === 0) return;
    lines.push(`[${formatTimestamp(bucketStart)}] ${buffer.join(" ")}`);
    buffer = [];
  };

  for (const seg of transcript.segments) {
    if (seg.start - bucketStart >= intervalSeconds) {
      flush();
      bucketStart = seg.start;
    }
    buffer.push(seg.text);
  }
  flush();

  return lines.join("\n");
}

function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
