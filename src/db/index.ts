import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const DB_PATH = resolve(process.env.DATABASE_PATH ?? "./data/yt-blog.db");

mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS channel (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  thumbnail   TEXT,
  source      TEXT NOT NULL DEFAULT 'rss',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS video (
  id           TEXT PRIMARY KEY,
  channel_id   TEXT NOT NULL REFERENCES channel(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  thumbnail    TEXT NOT NULL,
  published_at TEXT NOT NULL,
  description  TEXT
);
CREATE INDEX IF NOT EXISTS video_published_idx ON video(published_at DESC);
CREATE INDEX IF NOT EXISTS video_channel_idx   ON video(channel_id);

CREATE TABLE IF NOT EXISTS article (
  video_id   TEXT PRIMARY KEY REFERENCES video(id) ON DELETE CASCADE,
  status     TEXT NOT NULL,            -- generating | done | failed
  body       TEXT,
  error      TEXT,
  model      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS digest (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  video_ids  TEXT NOT NULL,            -- JSON array
  model      TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

export type Channel = {
  id: string;
  title: string;
  thumbnail: string | null;
  source: string;
  created_at: string;
};

export type Video = {
  id: string;
  channel_id: string;
  title: string;
  thumbnail: string;
  published_at: string;
  description: string | null;
};

export type ArticleStatus = "generating" | "done" | "failed";

export type Article = {
  video_id: string;
  status: ArticleStatus;
  body: string | null;
  error: string | null;
  model: string | null;
  created_at: string;
};

export type Digest = {
  id: number;
  title: string;
  body: string;
  video_ids: string;
  model: string | null;
  created_at: string;
};

export type VideoWithMeta = Video & {
  channel_title: string;
  article_status: ArticleStatus | null;
};

/** Videos for the grid, newest first. Carries article status so the UI can badge them. */
export function listVideos(opts: { channelId?: string; limit?: number } = {}): VideoWithMeta[] {
  const limit = opts.limit ?? 120;
  const where = opts.channelId ? "WHERE v.channel_id = ?" : "";
  const params = opts.channelId ? [opts.channelId, limit] : [limit];
  return db
    .prepare(
      `SELECT v.*, c.title AS channel_title, a.status AS article_status
         FROM video v
         JOIN channel c ON c.id = v.channel_id
         LEFT JOIN article a ON a.video_id = v.id
         ${where}
        ORDER BY v.published_at DESC
        LIMIT ?`,
    )
    .all(...params) as VideoWithMeta[];
}

export function getVideo(id: string): VideoWithMeta | undefined {
  return db
    .prepare(
      `SELECT v.*, c.title AS channel_title, a.status AS article_status
         FROM video v
         JOIN channel c ON c.id = v.channel_id
         LEFT JOIN article a ON a.video_id = v.id
        WHERE v.id = ?`,
    )
    .get(id) as VideoWithMeta | undefined;
}

export function listChannels(): Channel[] {
  return db.prepare(`SELECT * FROM channel ORDER BY title`).all() as Channel[];
}

export function upsertChannel(c: Omit<Channel, "created_at">): void {
  db.prepare(
    `INSERT INTO channel (id, title, thumbnail, source) VALUES (@id, @title, @thumbnail, @source)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, thumbnail = excluded.thumbnail`,
  ).run(c);
}

export function deleteChannel(id: string): void {
  db.prepare(`DELETE FROM channel WHERE id = ?`).run(id);
}

/** Insert only — never overwrite, so a re-sync doesn't churn existing rows. */
export function insertVideos(videos: Video[]): number {
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO video (id, channel_id, title, thumbnail, published_at, description)
     VALUES (@id, @channel_id, @title, @thumbnail, @published_at, @description)`,
  );
  const tx = db.transaction((rows: Video[]) => {
    let inserted = 0;
    for (const row of rows) inserted += stmt.run(row).changes;
    return inserted;
  });
  return tx(videos);
}

export function getArticle(videoId: string): Article | undefined {
  return db.prepare(`SELECT * FROM article WHERE video_id = ?`).get(videoId) as Article | undefined;
}

export function getArticles(videoIds: string[]): Article[] {
  if (videoIds.length === 0) return [];
  const holes = videoIds.map(() => "?").join(",");
  return db
    .prepare(`SELECT * FROM article WHERE video_id IN (${holes})`)
    .all(...videoIds) as Article[];
}

export function markArticleGenerating(videoId: string): void {
  db.prepare(
    `INSERT INTO article (video_id, status, body, error, created_at)
     VALUES (?, 'generating', NULL, NULL, datetime('now'))
     ON CONFLICT(video_id) DO UPDATE SET
       status = 'generating', body = NULL, error = NULL, created_at = datetime('now')`,
  ).run(videoId);
}

export function finishArticle(videoId: string, body: string, model: string): void {
  db.prepare(
    `UPDATE article SET status = 'done', body = ?, error = NULL, model = ? WHERE video_id = ?`,
  ).run(body, model, videoId);
}

export function failArticle(videoId: string, error: string): void {
  db.prepare(`UPDATE article SET status = 'failed', error = ? WHERE video_id = ?`).run(
    error,
    videoId,
  );
}

export function insertDigest(d: {
  title: string;
  body: string;
  videoIds: string[];
  model: string;
}): number {
  const info = db
    .prepare(`INSERT INTO digest (title, body, video_ids, model) VALUES (?, ?, ?, ?)`)
    .run(d.title, d.body, JSON.stringify(d.videoIds), d.model);
  return Number(info.lastInsertRowid);
}

export function listDigests(): Digest[] {
  return db.prepare(`SELECT * FROM digest ORDER BY created_at DESC LIMIT 50`).all() as Digest[];
}

export function getDigest(id: number): Digest | undefined {
  return db.prepare(`SELECT * FROM digest WHERE id = ?`).get(id) as Digest | undefined;
}
