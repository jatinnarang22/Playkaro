import path from 'node:path';
import { fileURLToPath } from 'node:url';

// This file lives in server/src (dev) or server/dist (built): one level below server/.
const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');
export const ROOT = path.resolve(SERVER_ROOT, '..');

export const PORT = Number(process.env.PORT) || 3000;
export const VIDEO_DIR = path.resolve(process.env.VIDEO_DIR || path.join(ROOT, 'videos'));
export const DB_FILE = path.resolve(process.env.DB_FILE || path.join(ROOT, 'data', 'playkaro.db'));
export const MIGRATIONS_DIR = path.join(SERVER_ROOT, 'drizzle');
export const CLIENT_DIST = path.join(ROOT, 'client', 'dist');

export const VIDEO_EXT = new Set(['.mp4', '.m4v', '.webm']);
export const MAX_UPLOAD_BYTES = Number(process.env.MAX_UPLOAD_GB || 20) * 1024 ** 3;
/** Uploads are accepted only from the machine the server runs on, so nobody else on the
 *  Wi-Fi can fill the disk. ALLOW_LAN_UPLOAD=1 lifts that. */
export const ALLOW_LAN_UPLOAD = process.env.ALLOW_LAN_UPLOAD === '1';

export const SYNC = {
  /** commands per viewer per window */
  RATE_LIMIT_MAX: 10,
  RATE_LIMIT_WINDOW_MS: 10_000,
  /** presence broadcast + end-of-video check */
  PRESENCE_EVERY_MS: 2_000,
  /** if nobody is back within this time, the room pauses where everyone left */
  EMPTY_GRACE_MS: 10_000,
  /** forget rooms nobody has used for this long */
  ROOM_IDLE_MS: 6 * 60 * 60 * 1000,
} as const;
