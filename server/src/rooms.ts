// Rooms: live state in memory for speed, every change also written to SQLite so a
// restart doesn't lose rooms.
import { and, eq, lt } from 'drizzle-orm';
import type { ControlMode, PresenceEntry, PublicRoom, RoomAction, RoomState, VideoInfo } from '@playkaro/shared';
import { SYNC } from './config.js';
import { db } from './db/index.js';
import { rooms, type RoomRow } from './db/schema.js';
import { randomId } from './util.js';
import { getVideo, setDurationIfMissing } from './videos.js';

export interface Member {
  clientId: string;
  name: string;
  isHost: boolean;
  buffering: boolean;
  driftMs: number | null;
  lastReport: number;
}

export interface LiveRoom {
  id: string;
  video: VideoInfo;
  hostClientId: string;
  controlMode: ControlMode;
  duration: number | null;
  state: RoomState;
  /** socket id -> member */
  members: Map<string, Member>;
  emptyTimer: NodeJS.Timeout | null;
  lastActive: number;
}

export interface Actor {
  name: string | null;
  clientId: string | null;
}

export const SYSTEM: Actor = { name: 'PlayKaro', clientId: null };

const live = new Map<string, LiveRoom>();

function fromRow(row: RoomRow, video: VideoInfo): LiveRoom {
  return {
    id: row.id,
    video,
    hostClientId: row.hostClientId,
    controlMode: row.controlMode,
    duration: video.durationS,
    state: {
      playing: row.playing,
      position: row.position,
      updatedAt: row.stateUpdatedAt,
      version: row.version,
      by: row.lastBy,
      byId: row.lastById,
      action: row.lastAction,
    },
    members: new Map(),
    emptyTimer: null,
    lastActive: row.lastActiveAt,
  };
}

export function createRoom(video: VideoInfo, hostClientId: string): LiveRoom {
  let id: string;
  do id = randomId(6);
  while (db.select({ id: rooms.id }).from(rooms).where(eq(rooms.id, id)).get());

  const now = Date.now();
  db.insert(rooms).values({ id, videoId: video.id, hostClientId, stateUpdatedAt: now, createdAt: now, lastActiveAt: now }).run();
  const row = db.select().from(rooms).where(eq(rooms.id, id)).get()!;
  const room = fromRow(row, video);
  live.set(id, room);
  return room;
}

/** Open room by id, from memory or (after a restart) from the database. */
export function getRoom(id: string): LiveRoom | null {
  const cached = live.get(id);
  if (cached) return cached;
  const row = db.select().from(rooms).where(and(eq(rooms.id, id), eq(rooms.status, 'open'))).get();
  if (!row) return null;
  const video = getVideo(row.videoId);
  if (!video) return null;
  const room = fromRow(row, video);
  live.set(id, room);
  return room;
}

export const liveRooms = (): IterableIterator<LiveRoom> => live.values();

/** Where the room timeline is at server time `at` (ms). */
export function positionAt(room: LiveRoom, at = Date.now()): number {
  const s = room.state;
  let p = s.playing ? s.position + (at - s.updatedAt) / 1000 : s.position;
  if (room.duration) p = Math.min(p, room.duration);
  return Math.max(0, p);
}

/** Accept a change: bump the version, stamp the time, save. Caller broadcasts. */
export function applyState(
  room: LiveRoom,
  patch: Partial<Pick<RoomState, 'playing' | 'position'>>,
  by: Actor,
  action: RoomAction,
): RoomState {
  const now = Date.now();
  room.state = {
    ...room.state,
    ...patch,
    updatedAt: now,
    version: room.state.version + 1,
    by: by.name,
    byId: by.clientId,
    action,
  };
  room.lastActive = now;
  db.update(rooms).set({
    playing: room.state.playing,
    position: room.state.position,
    stateUpdatedAt: now,
    version: room.state.version,
    lastAction: action,
    lastBy: by.name,
    lastById: by.clientId,
    lastActiveAt: now,
  }).where(eq(rooms.id, room.id)).run();
  return room.state;
}

export function setControlMode(room: LiveRoom, mode: ControlMode): void {
  room.controlMode = mode;
  db.update(rooms).set({ controlMode: mode }).where(eq(rooms.id, room.id)).run();
}

export function setDuration(room: LiveRoom, duration: number): void {
  room.duration = duration;
  setDurationIfMissing(room.video.id, duration);
}

/** Heartbeat while people are watching, so a restart knows where the room was. */
export function touch(room: LiveRoom): void {
  room.lastActive = Date.now();
  db.update(rooms).set({ lastActiveAt: room.lastActive }).where(eq(rooms.id, room.id)).run();
}

export function publicRoom(room: LiveRoom): PublicRoom {
  return { id: room.id, video: room.video, controlMode: room.controlMode, duration: room.duration };
}

export function presence(room: LiveRoom): PresenceEntry[] {
  const now = Date.now();
  return [...room.members.entries()].map(([id, m]) => ({
    id,
    clientId: m.clientId,
    name: m.name,
    isHost: m.isHost,
    buffering: m.buffering,
    driftMs: m.driftMs,
    stale: now - m.lastReport > 6000,
  }));
}

/** Server start: rooms that were playing when it stopped are paused where they were. */
export function recoverAfterRestart(): number {
  const playing = db.select().from(rooms).where(and(eq(rooms.status, 'open'), eq(rooms.playing, true))).all();
  const now = Date.now();
  for (const r of playing) {
    const position = r.position + Math.max(0, r.lastActiveAt - r.stateUpdatedAt) / 1000;
    db.update(rooms).set({
      playing: false,
      position,
      stateUpdatedAt: now,
      version: r.version + 1,
      lastAction: 'auto-pause',
      lastBy: SYSTEM.name,
      lastById: null,
    }).where(eq(rooms.id, r.id)).run();
  }
  return playing.length;
}

/** Close rooms nobody has used for a long time. */
export function closeIdleRooms(): void {
  const cutoff = Date.now() - SYNC.ROOM_IDLE_MS;
  for (const [id, room] of live) {
    if (room.members.size === 0 && room.lastActive < cutoff) live.delete(id);
  }
  db.update(rooms).set({ status: 'closed' })
    .where(and(eq(rooms.status, 'open'), lt(rooms.lastActiveAt, cutoff))).run();
}
