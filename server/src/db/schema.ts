import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Video library. A row per playable file in the videos folder. */
export const videos = sqliteTable('videos', {
  id: text('id').primaryKey(),
  fileName: text('file_name').notNull().unique(),
  title: text('title').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  durationS: real('duration_s'),
  /** codec problems found by ffprobe (empty when fine or when ffprobe is missing) */
  warnings: text('warnings', { mode: 'json' }).$type<string[]>().notNull(),
  /** 'upload' = came through the browser, 'folder' = copied into videos/ by hand */
  source: text('source', { enum: ['upload', 'folder'] }).notNull(),
  createdAt: integer('created_at').notNull(),
});

/** Rooms and their shared playback state. Saved on every change, so rooms survive a restart. */
export const rooms = sqliteTable('rooms', {
  id: text('id').primaryKey(),
  videoId: text('video_id').notNull().references(() => videos.id),
  hostClientId: text('host_client_id').notNull(),
  controlMode: text('control_mode', { enum: ['all', 'host'] }).notNull().default('all'),
  status: text('status', { enum: ['open', 'closed'] }).notNull().default('open'),
  playing: integer('playing', { mode: 'boolean' }).notNull().default(false),
  position: real('position').notNull().default(0),
  stateUpdatedAt: integer('state_updated_at').notNull(),
  version: integer('version').notNull().default(0),
  lastAction: text('last_action', { enum: ['play', 'pause', 'seek', 'auto-pause', 'ended'] }),
  lastBy: text('last_by'),
  lastById: text('last_by_id'),
  createdAt: integer('created_at').notNull(),
  /** updated every few seconds while people are watching; used to recover after a restart */
  lastActiveAt: integer('last_active_at').notNull(),
});

/** Every viewer reports its position every 2 s. Used for NFR-02 (sync accuracy). */
export const driftSamples = sqliteTable(
  'drift_samples',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    roomId: text('room_id').notNull(),
    viewer: text('viewer').notNull(),
    at: integer('at').notNull(),
    playing: integer('playing', { mode: 'boolean' }).notNull(),
    expectedS: real('expected_s').notNull(),
    reportedS: real('reported_s').notNull(),
    driftMs: integer('drift_ms').notNull(),
    buffering: integer('buffering', { mode: 'boolean' }).notNull(),
    sinceChangeS: real('since_change_s').notNull(),
    version: integer('version').notNull(),
    rttMs: integer('rtt_ms'),
  },
  (t) => [index('drift_samples_room_at_idx').on(t.roomId, t.at)],
);

export type VideoRow = typeof videos.$inferSelect;
export type RoomRow = typeof rooms.$inferSelect;
