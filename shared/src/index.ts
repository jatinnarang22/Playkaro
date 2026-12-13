// Contract between the React client and the Node server.
// Type-only: import with `import type { ... } from '@playkaro/shared'`.

// ------------------------------------------------------------------ room state

export type RoomAction = 'play' | 'pause' | 'seek' | 'auto-pause' | 'ended';
export type ControlMode = 'all' | 'host';

/** The one shared timeline of a room. While playing, the room is at
 *  position + (serverNow - updatedAt) / 1000 seconds. */
export interface RoomState {
  playing: boolean;
  /** seconds */
  position: number;
  /** server clock, ms since epoch */
  updatedAt: number;
  /** goes up by one on every accepted command; clients ignore older versions */
  version: number;
  /** display name of whoever caused the last change */
  by: string | null;
  /** clientId of whoever caused the last change (null for the system) */
  byId: string | null;
  action: RoomAction | null;
}

export interface VideoInfo {
  id: string;
  title: string;
  fileName: string;
  /** where the browser streams it from */
  url: string;
  sizeBytes: number;
  durationS: number | null;
  /** codec problems found by ffprobe, if it is installed */
  warnings: string[];
  createdAt: number;
}

export interface PublicRoom {
  id: string;
  video: VideoInfo;
  controlMode: ControlMode;
  duration: number | null;
}

export interface PresenceEntry {
  /** socket id */
  id: string;
  clientId: string;
  name: string;
  isHost: boolean;
  buffering: boolean;
  /** this viewer's distance from the room timeline, ms (+ ahead, − behind) */
  driftMs: number | null;
  /** no report for a while: slow or frozen connection */
  stale: boolean;
}

// ------------------------------------------------------------------ socket events

export interface JoinPayload {
  roomId: string;
  clientId: string;
  name: string;
}

export type JoinResult =
  | { ok: true; room: PublicRoom; state: RoomState; isHost: boolean; you: string }
  | { ok: false; error: string };

export interface ControlPayload {
  action: 'play' | 'pause' | 'seek';
  position?: number;
}

export interface ControlResult {
  ok: boolean;
  noop?: boolean;
  error?: string;
  /** always the room's current state, so the sender can confirm or roll back */
  state?: RoomState;
}

export interface ReportPayload {
  /** where this player is, seconds */
  position: number;
  /** server-clock time the position was read, ms */
  at: number;
  buffering: boolean;
  rtt: number | null;
}

export interface SimpleResult {
  ok: boolean;
  error?: string;
}

export interface ServerToClientEvents {
  state: (state: RoomState) => void;
  room: (room: PublicRoom) => void;
  presence: (people: PresenceEntry[]) => void;
  notice: (notice: { text: string }) => void;
}

export interface ClientToServerEvents {
  time: (ack: (serverTime: number) => void) => void;
  join: (payload: JoinPayload, ack: (result: JoinResult) => void) => void;
  meta: (meta: { duration: number }) => void;
  control: (payload: ControlPayload, ack: (result: ControlResult) => void) => void;
  report: (report: ReportPayload) => void;
  'set-control-mode': (mode: ControlMode, ack: (result: SimpleResult) => void) => void;
}

// ------------------------------------------------------------------ HTTP API

export interface ApiError {
  error: string;
}

export interface InfoResponse {
  /** this machine's addresses on the local network */
  lanIps: string[];
  /** whether this browser may upload (only the server's own machine, by default) */
  canUpload: boolean;
}

export interface VideosResponse {
  videos: VideoInfo[];
}

export interface UploadResponse {
  video: VideoInfo;
}

export interface CreateRoomRequest {
  videoId: string;
  clientId: string;
}

export interface CreateRoomResponse {
  roomId: string;
}

export interface RoomResponse {
  room: PublicRoom;
}
