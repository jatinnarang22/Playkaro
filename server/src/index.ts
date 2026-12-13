import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { Server } from 'socket.io';
import type {
  ApiError, CreateRoomRequest, CreateRoomResponse, InfoResponse, RoomResponse, VideosResponse,
} from '@playkaro/shared';
import { CLIENT_DIST, DB_FILE, PORT, SYNC, VIDEO_DIR } from './config.js';
import { runMigrations } from './db/index.js';
import { closeIdleRooms, createRoom, getRoom, publicRoom, recoverAfterRestart } from './rooms.js';
import { type IO, registerSocketHandlers } from './socket.js';
import { cleanPartialUploads, handleUpload } from './upload.js';
import { canUpload, lanIps } from './util.js';
import { getVideo, listVideos, scanFolder } from './videos.js';

// ------------------------------------------------------------------ startup

runMigrations();
cleanPartialUploads();
const recovered = recoverAfterRestart();
const found = await scanFolder();

const app = express();
const server = http.createServer(app);
const io: IO = new Server(server);

app.use(express.json({ limit: '10kb' }));

// ------------------------------------------------------------------ API

app.get('/api/info', (req, res: Response<InfoResponse>) => {
  res.json({ lanIps: lanIps(), canUpload: canUpload(req) });
});

app.get('/api/videos', async (_req, res: Response<VideosResponse>) => {
  await scanFolder(); // picks up files copied into videos/ by hand
  res.json({ videos: listVideos() });
});

app.put('/api/upload', handleUpload);

app.post('/api/rooms', (req: Request<unknown, unknown, Partial<CreateRoomRequest>>, res: Response<CreateRoomResponse | ApiError>) => {
  const { videoId, clientId } = req.body ?? {};
  const video = typeof videoId === 'string' ? getVideo(videoId) : null;
  if (!video) return void res.status(400).json({ error: 'Ye video library mein nahi hai.' });
  if (typeof clientId !== 'string' || clientId.length < 8) return void res.status(400).json({ error: 'clientId missing' });
  const room = createRoom(video, clientId);
  console.log(`[room ${room.id}] created for "${video.title}"`);
  res.json({ roomId: room.id });
});

app.get('/api/rooms/:id', (req, res: Response<RoomResponse | ApiError>) => {
  const room = getRoom(req.params.id);
  if (!room) return void res.status(404).json({ error: 'Room nahi mila ya band ho chuka hai. Naya room banao.' });
  res.json({ room: publicRoom(room) });
});

app.use('/api', (_req, res: Response<ApiError>) => {
  res.status(404).json({ error: 'Not found' });
});

// Video files. express.static supports HTTP Range requests, so the player can seek.
app.use('/media', express.static(VIDEO_DIR, { index: false, dotfiles: 'deny', maxAge: '1h' }));

// ------------------------------------------------------------------ React app

const hasBuild = fs.existsSync(path.join(CLIENT_DIST, 'index.html'));
if (hasBuild) {
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
  // Any other path (e.g. /room/abc123) is a page of the React app.
  app.get('/{*page}', (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
} else {
  app.get('/', (_req, res) => {
    res.type('text').send('PlayKaro API chal raha hai. Dev mode mein app http://localhost:5173 par hai (npm run dev).');
  });
}

registerSocketHandlers(io);
setInterval(closeIdleRooms, 10 * 60 * 1000);

server.listen(PORT, '0.0.0.0', () => {
  const appPort = hasBuild ? PORT : 5173;
  const count = listVideos().length;
  console.log('\n  PlayKaro server chal raha hai\n');
  console.log(`  App (is laptop par):  http://localhost:${appPort}${hasBuild ? '' : '   ← Vite dev server'}`);
  for (const ip of lanIps()) console.log(`  Phone par:            http://${ip}:${appPort}   (same Wi-Fi)`);
  console.log(`\n  Database:  ${DB_FILE}`);
  console.log(`  Videos:    ${VIDEO_DIR}  (${count} video${count === 1 ? '' : 's'}${found ? `, ${found} naye mile` : ''})`);
  if (recovered) console.log(`  ${recovered} room restart se pehle chal rahe the — unhe wahin pause kar diya.`);
  console.log(`  Sync:      auto-pause ${SYNC.EMPTY_GRACE_MS / 1000}s, rate limit ${SYNC.RATE_LIMIT_MAX}/${SYNC.RATE_LIMIT_WINDOW_MS / 1000}s\n`);
});
