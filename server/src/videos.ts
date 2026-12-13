// Video library: files live in videos/, their details live in the database.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { desc, eq, isNull, and } from 'drizzle-orm';
import type { VideoInfo } from '@playkaro/shared';
import { VIDEO_DIR, VIDEO_EXT } from './config.js';
import { db } from './db/index.js';
import { videos, type VideoRow } from './db/schema.js';
import { randomId } from './util.js';

fs.mkdirSync(VIDEO_DIR, { recursive: true });

export function toVideoInfo(row: VideoRow): VideoInfo {
  return {
    id: row.id,
    title: row.title,
    fileName: row.fileName,
    url: `/media/${encodeURIComponent(row.fileName)}`,
    sizeBytes: row.sizeBytes,
    durationS: row.durationS,
    warnings: row.warnings,
    createdAt: row.createdAt,
  };
}

const fileExists = (fileName: string) => fs.existsSync(path.join(VIDEO_DIR, fileName));

/** Library, newest first. Rows whose file was deleted from the folder are hidden. */
export function listVideos(): VideoInfo[] {
  return db.select().from(videos).orderBy(desc(videos.createdAt)).all()
    .filter((r) => fileExists(r.fileName))
    .map(toVideoInfo);
}

export function getVideo(id: string): VideoInfo | null {
  const row = db.select().from(videos).where(eq(videos.id, id)).get();
  return row && fileExists(row.fileName) ? toVideoInfo(row) : null;
}

export function setDurationIfMissing(id: string, durationS: number): void {
  db.update(videos).set({ durationS }).where(and(eq(videos.id, id), isNull(videos.durationS))).run();
}

// ------------------------------------------------------------------ ffprobe

interface ProbeStream { codec_type?: string; codec_name?: string; pix_fmt?: string }
interface ProbeResult { streams: ProbeStream[]; duration: number | null }

/** Uses ffprobe when it is installed; returns null otherwise (the checks are then skipped). */
export function probe(file: string): Promise<ProbeResult | null> {
  return new Promise((resolve) => {
    execFile(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,pix_fmt', '-of', 'json', file],
      { timeout: 20_000 },
      (err, stdout) => {
        if (err) return resolve(null);
        try {
          const json = JSON.parse(stdout) as { streams?: ProbeStream[]; format?: { duration?: string } };
          const d = Number(json.format?.duration);
          resolve({ streams: json.streams ?? [], duration: Number.isFinite(d) && d > 0 ? d : null });
        } catch {
          resolve(null);
        }
      },
    );
  });
}

export function codecWarnings(result: ProbeResult | null, fileName: string): string[] {
  if (!result) return [];
  const warnings: string[] = [];
  const v = result.streams.find((s) => s.codec_type === 'video');
  const audio = result.streams.filter((s) => s.codec_type === 'audio');

  if (!v) warnings.push('Is file mein video track nahi mila.');
  else if (v.codec_name === 'hevc') warnings.push('Video HEVC (x265) hai: Mac/iPhone par chalega, lekin kai Android phones aur Windows browsers par nahi.');
  else if (!['h264', 'vp8', 'vp9', 'av1'].includes(v.codec_name ?? '')) warnings.push(`Video codec "${v.codec_name}" browsers mein nahi chalta.`);
  else if (v.codec_name === 'h264' && v.pix_fmt && !['yuv420p', 'yuvj420p'].includes(v.pix_fmt)) warnings.push(`Video ${v.pix_fmt} (10-bit) hai: browsers mein nahi chalega.`);

  const a = audio[0];
  if (a && !['aac', 'mp3', 'opus', 'vorbis'].includes(a.codec_name ?? '')) warnings.push(`Audio "${a.codec_name}" hai: browser mein awaaz nahi aayegi.`);
  if (audio.length > 1) warnings.push(`${audio.length} audio tracks hain; browser sirf pehla chalayega.`);

  if (warnings.length) {
    const out = `${path.parse(fileName).name}-fixed.mp4`;
    warnings.push(`Theek karne ke liye: ffmpeg -i "${fileName}" -map 0:v:0 -map 0:a:0 -c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p -c:a aac -b:a 128k -ac 2 -movflags +faststart "${out}"`);
  }
  return warnings;
}

// ------------------------------------------------------------------ adding files

/** Register a file that is already in videos/. */
export async function addVideoFile(fileName: string, source: 'upload' | 'folder'): Promise<VideoInfo> {
  const full = path.join(VIDEO_DIR, fileName);
  const { size } = fs.statSync(full);
  const probed = await probe(full);
  const row: VideoRow = {
    id: randomId(10),
    fileName,
    title: path.parse(fileName).name,
    sizeBytes: size,
    durationS: probed?.duration ?? null,
    warnings: codecWarnings(probed, fileName),
    source,
    createdAt: Date.now(),
  };
  db.insert(videos).values(row).run();
  return toVideoInfo(row);
}

let scanning: Promise<number> | null = null;

/** Pick up files copied into videos/ by hand (and the bundled test clip).
 *  Calls that overlap share one scan, so a file is never added twice. */
export function scanFolder(): Promise<number> {
  if (!scanning) {
    scanning = scan().finally(() => { scanning = null; });
  }
  return scanning;
}

async function scan(): Promise<number> {
  const known = new Set(db.select({ f: videos.fileName }).from(videos).all().map((r) => r.f));
  const files = fs.readdirSync(VIDEO_DIR)
    .filter((f) => !f.startsWith('.') && VIDEO_EXT.has(path.extname(f).toLowerCase()) && !known.has(f));
  for (const f of files) await addVideoFile(f, 'folder');
  return files.length;
}
