// Browser upload. The file arrives as the raw request body and is written to disk as it
// streams in (no buffering in memory), so multi-GB movies are fine.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type { ApiError, UploadResponse } from '@playkaro/shared';
import { MAX_UPLOAD_BYTES, VIDEO_DIR, VIDEO_EXT } from './config.js';
import { canUpload } from './util.js';
import { addVideoFile } from './videos.js';

/** Keep letters of any language, digits, space and . _ - */
function cleanFileBase(name: string): string {
  return name.normalize('NFC')
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s-]+$/g, '')
    .slice(0, 120) || 'video';
}

function uniqueName(base: string, ext: string): string {
  let name = `${base}${ext}`;
  for (let i = 2; fs.existsSync(path.join(VIDEO_DIR, name)); i++) name = `${base}-${i}${ext}`;
  return name;
}

/** Remove half-written files left by a crash. */
export function cleanPartialUploads(): void {
  for (const f of fs.readdirSync(VIDEO_DIR)) {
    if (f.startsWith('.upload-') && f.endsWith('.part')) fs.rmSync(path.join(VIDEO_DIR, f), { force: true });
  }
}

export function handleUpload(req: Request, res: Response<UploadResponse | ApiError>): void {
  if (!canUpload(req)) {
    res.status(403).json({ error: 'Upload sirf usi laptop se hota hai jahan server chal raha hai.' });
    return;
  }
  const original = String(req.query.name ?? '');
  const ext = path.extname(original).toLowerCase();
  if (!VIDEO_EXT.has(ext)) {
    res.status(400).json({ error: `Sirf .mp4, .m4v ya .webm. "${ext || 'bina extension'}" browser mein nahi chalta — pehle FFmpeg se MP4 banao.` });
    return;
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
    res.status(413).json({ error: `File ${Math.round(MAX_UPLOAD_BYTES / 1024 ** 3)} GB se badi hai.` });
    return;
  }

  const tmp = path.join(VIDEO_DIR, `.upload-${crypto.randomBytes(6).toString('hex')}.part`);
  const out = fs.createWriteStream(tmp);
  let bytes = 0;
  let failed = false;

  const fail = (status: number, error: string) => {
    if (failed) return;
    failed = true;
    req.unpipe(out);
    out.destroy();
    fs.rm(tmp, { force: true }, () => {});
    if (!res.headersSent) res.status(status).json({ error });
  };

  req.on('data', (chunk: Buffer) => {
    bytes += chunk.length;
    if (bytes > MAX_UPLOAD_BYTES) fail(413, 'File bahut badi hai.');
  });
  req.on('close', () => {
    if (!req.complete) fail(499, 'Upload beech mein ruk gaya.');
  });
  out.on('error', (e: NodeJS.ErrnoException) => fail(500, `Disk par likh nahi paaye: ${e.code ?? e.message}`));

  out.on('finish', async () => {
    if (failed) return;
    if (!bytes) return fail(400, 'File khaali hai.');
    const fileName = uniqueName(cleanFileBase(path.basename(original, path.extname(original))), ext);
    try {
      fs.renameSync(tmp, path.join(VIDEO_DIR, fileName));
      const video = await addVideoFile(fileName, 'upload');
      console.log(`[upload] ${fileName} (${(bytes / 1024 ** 2).toFixed(1)} MB)${video.warnings.length ? ' — codec warning' : ''}`);
      res.json({ video });
    } catch (e) {
      fail(500, `File save nahi hui: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`);
    }
  });

  req.pipe(out);
}
