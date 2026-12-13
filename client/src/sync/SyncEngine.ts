// Keeps one <video> element on the shared room timeline.
//
// It lives outside React on purpose: the correction loop runs every 400 ms and must not
// depend on render timing. React reads it through useSyncExternalStore (see useSyncEngine).
//
//  1. Clock: ping the server a few times, keep the fastest round trip, and work out the
//     offset between this device's clock and the server's.
//  2. State: the server sends { playing, position, updatedAt, version }. While playing,
//     the room is at position + (serverNow − updatedAt).
//  3. Correction: small drift → nudge playbackRate; big drift → seek.
//  4. Commands go out ONLY from our own buttons, never from <video> events, so a phone
//     that pauses itself (screen lock, call) never pauses the room, and there is no echo loop.

import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents, ControlMode, PresenceEntry, PublicRoom, RoomState, ServerToClientEvents,
} from '@playkaro/shared';
import { api } from '../lib/api';
import { formatTime } from '../lib/format';

const SOFT_START = 0.12;         // s: start nudging playbackRate above this drift
const SOFT_STOP = 0.04;          // s: stop nudging once below this
const HARD_SEEK = 1.5;           // s: seek instead of nudging above this
const MAX_NUDGE = 0.1;           // at most ±10% speed while catching up
const SEEK_LEAD = 0.15;          // s: aim a little ahead when seeking, seeks take time
const HARD_SEEK_GAP_MS = 2500;   // don't keep seeking while a slow link buffers
const TICK_MS = 400;
const UI_TICK_MS = 250;
const REPORT_MS = 2000;
const CLOCK_RESYNC_MS = 30_000;
const TOAST_MS = 3000;

export type Phase = 'loading' | 'ready' | 'joining' | 'joined' | 'error';

export interface Toast {
  id: number;
  text: string;
}

export interface SyncSnapshot {
  phase: Phase;
  error: string | null;
  room: PublicRoom | null;
  state: RoomState | null;
  isHost: boolean;
  canControl: boolean;
  connected: boolean;
  people: PresenceEntry[];
  buffering: boolean;
  /** the browser blocked play(); a tap is needed */
  needsTap: boolean;
  muted: boolean;
  currentTime: number;
  duration: number;
  stats: { driftMs: number; rate: number; offsetMs: number; rttMs: number | null };
  toasts: Toast[];
}

export const INITIAL_SNAPSHOT: SyncSnapshot = {
  phase: 'loading',
  error: null,
  room: null,
  state: null,
  isHost: false,
  canControl: false,
  connected: false,
  people: [],
  buffering: false,
  needsTap: false,
  muted: false,
  currentTime: 0,
  duration: 0,
  stats: { driftMs: 0, rate: 1, offsetMs: 0, rttMs: null },
  toasts: [],
};

type LocalState = RoomState & { optimistic?: boolean };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const localNow = () => performance.timeOrigin + performance.now();

export class SyncEngine {
  private readonly socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private video: HTMLVideoElement | null = null;
  private snap: SyncSnapshot = INITIAL_SNAPSHOT;
  private readonly listeners = new Set<() => void>();
  private readonly intervals: ReturnType<typeof setInterval>[] = [];
  private readonly detachers: (() => void)[] = [];
  private destroyed = false;

  private room: PublicRoom | null = null;
  private state: LocalState | null = null;
  private isHost = false;
  private name = '';
  private joined = false;
  private loopsStarted = false;
  private unlocked = false;
  private offset = 0; // server clock − local clock, ms
  private rtt: number | null = null;
  private correcting = false;
  private lastDrift = 0;
  private lastHardSeek = 0;
  private buffering = false;
  private playPending = false;
  private toastSeq = 0;

  constructor(private readonly roomId: string, private readonly clientId: string) {
    this.socket = io({ autoConnect: false });
    this.bindSocket();
  }

  // ---------------------------------------------------------------- store API (React)

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getSnapshot = (): SyncSnapshot => this.snap;

  private emit(patch: Partial<SyncSnapshot>): void {
    if (this.destroyed) return;
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  private emitStatus(): void {
    this.emit({
      room: this.room,
      state: this.state,
      isHost: this.isHost,
      canControl: this.canControl(),
      connected: this.socket.connected,
    });
  }

  // ---------------------------------------------------------------- lifecycle

  attach(video: HTMLVideoElement): void {
    this.video = video;
    const on = <K extends keyof HTMLMediaElementEventMap>(ev: K, fn: () => void) => {
      video.addEventListener(ev, fn);
      this.detachers.push(() => video.removeEventListener(ev, fn));
    };
    on('loadedmetadata', () => {
      this.sendMeta();
      this.enforce(true);
      this.uiTick();
    });
    on('waiting', () => this.setBuffering(true));
    on('playing', () => this.setBuffering(false));
    on('canplay', () => this.setBuffering(false));
    on('seeked', () => {
      this.setBuffering(false);
      this.enforce(false);
    });
    on('volumechange', () => this.emit({ muted: video.muted }));

    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !this.joined || !this.socket.connected) return;
      void this.syncClock(3).then(() => this.enforce(true));
    };
    document.addEventListener('visibilitychange', onVisible);
    this.detachers.push(() => document.removeEventListener('visibilitychange', onVisible));
  }

  async load(): Promise<void> {
    try {
      const { room } = await api.room(this.roomId);
      if (this.destroyed) return;
      this.room = room;
      if (this.video) this.video.src = room.video.url;
      this.emit({ phase: 'ready' });
      this.emitStatus();
    } catch (e) {
      this.emit({ phase: 'error', error: (e as Error).message });
    }
  }

  /** Must be called from a tap/click handler: it unlocks sound playback. */
  join(name: string): void {
    if (this.snap.phase !== 'ready' && this.snap.phase !== 'error') return;
    this.name = name;
    this.unlockMedia();
    this.emit({ phase: 'joining', error: null });
    this.socket.connect();
  }

  destroy(): void {
    this.destroyed = true;
    this.intervals.forEach(clearInterval);
    this.detachers.forEach((d) => d());
    this.socket.removeAllListeners();
    this.socket.disconnect();
    this.video?.pause();
    this.listeners.clear();
  }

  // ---------------------------------------------------------------- socket

  private bindSocket(): void {
    const s = this.socket;

    s.on('connect', async () => {
      this.emitStatus();
      await this.syncClock(5);
      let res;
      try {
        res = await s.timeout(5000).emitWithAck('join', { roomId: this.roomId, clientId: this.clientId, name: this.name });
      } catch {
        this.toast('Join ka jawab nahi aaya, dobara try kar rahe hain');
        s.disconnect().connect();
        return;
      }
      if (!res.ok) {
        s.disconnect();
        this.emit({ phase: 'error', error: res.error });
        return;
      }
      const first = !this.joined;
      this.joined = true;
      this.isHost = res.isHost;
      this.room = res.room;
      this.emit({ phase: 'joined' });
      this.receiveState(res.state, true);
      if (first && res.state.action === 'auto-pause') this.toast(this.describe(res.state));
      if (!first) this.toast('Wapas jud gaye');
      this.sendMeta();
      this.startLoops();
    });

    s.on('disconnect', () => this.emitStatus());
    s.on('state', (st) => this.receiveState(st));
    s.on('room', (r) => { this.room = r; this.emitStatus(); });
    s.on('presence', (people) => this.emit({ people }));
    s.on('notice', (n) => this.toast(n.text));
  }

  private sendMeta(): void {
    const d = this.video?.duration;
    if (this.joined && d && Number.isFinite(d)) this.socket.emit('meta', { duration: d });
  }

  private report(): void {
    const v = this.video;
    if (!this.joined || !this.socket.connected || !v || v.readyState < 1) return;
    this.socket.emit('report', { position: v.currentTime, at: this.serverNow(), buffering: this.buffering, rtt: this.rtt });
  }

  private startLoops(): void {
    if (this.loopsStarted) return;
    this.loopsStarted = true;
    this.intervals.push(
      setInterval(() => this.enforce(false), TICK_MS),
      setInterval(() => this.report(), REPORT_MS),
      setInterval(() => { if (this.socket.connected) void this.syncClock(3); }, CLOCK_RESYNC_MS),
      setInterval(() => this.uiTick(), UI_TICK_MS),
    );
  }

  // ---------------------------------------------------------------- clock

  private serverNow(): number {
    return localNow() + this.offset;
  }

  private async syncClock(samples: number): Promise<void> {
    const got: { rtt: number; offset: number }[] = [];
    for (let i = 0; i < samples; i++) {
      const t0 = localNow();
      try {
        const serverTime = await this.socket.timeout(3000).emitWithAck('time');
        const t1 = localNow();
        got.push({ rtt: t1 - t0, offset: serverTime - (t0 + t1) / 2 });
      } catch { /* lost ping */ }
      if (i < samples - 1) await sleep(40);
    }
    if (!got.length) return;
    got.sort((a, b) => a.rtt - b.rtt); // fastest round trip = least uncertainty
    this.offset = got[0]!.offset;
    this.rtt = got[0]!.rtt;
  }

  // ---------------------------------------------------------------- timeline

  private duration(): number {
    const d = this.video?.duration;
    return d && Number.isFinite(d) ? d : this.room?.duration ?? 0;
  }

  expectedPosition(): number {
    const s = this.state;
    if (!s) return 0;
    let p = s.playing ? s.position + (this.serverNow() - s.updatedAt) / 1000 : s.position;
    const d = this.duration();
    if (d) p = Math.min(p, d);
    return Math.max(0, p);
  }

  private receiveState(next: RoomState, force = false): void {
    const cur = this.state;
    if (!force && cur) {
      if (next.version < cur.version) return;                    // old news
      if (next.version === cur.version && !cur.optimistic) return; // already have it
    }
    const isNew = !cur || next.version > cur.version;
    this.state = next;
    if (isNew && !force && next.action && next.byId !== this.clientId) this.toast(this.describe(next));
    this.enforce(true);
    this.emitStatus();
  }

  private describe(s: RoomState): string {
    switch (s.action) {
      case 'play': return `${s.by} ne play kiya`;
      case 'pause': return `${s.by} ne pause kiya`;
      case 'seek': return `${s.by} ne ${formatTime(s.position)} par jump kiya`;
      case 'auto-pause': return 'Koi nahi dekh raha tha, isliye movie pause hui';
      case 'ended': return 'Movie khatam';
      default: return '';
    }
  }

  /** Bring this device's player in line with the room. */
  private enforce(fromChange: boolean): void {
    const v = this.video;
    const s = this.state;
    if (!this.joined || !s || !v || v.readyState < 1) return;
    const expected = this.expectedPosition();

    if (!s.playing) {
      this.correcting = false;
      this.setRate(1);
      if (!v.paused) v.pause();
      if (!v.seeking && Math.abs(v.currentTime - expected) > 0.05) v.currentTime = expected;
      this.lastDrift = v.currentTime - expected;
      return;
    }

    if (v.seeking) return;
    const drift = v.currentTime - expected; // + ahead, − behind
    this.lastDrift = drift;
    const d = this.duration();
    const atEnd = d > 0 && expected >= d - 0.05;
    const now = performance.now();

    if ((fromChange && Math.abs(drift) > 0.5) ||
        (Math.abs(drift) > HARD_SEEK && now - this.lastHardSeek > HARD_SEEK_GAP_MS)) {
      this.correcting = false;
      this.setRate(1);
      this.lastHardSeek = now;
      v.currentTime = Math.min(expected + SEEK_LEAD, d || Infinity);
    } else if (Math.abs(drift) > SOFT_START || (this.correcting && Math.abs(drift) > SOFT_STOP)) {
      this.correcting = true;
      this.setRate(1 - clamp(drift * 0.3, -MAX_NUDGE, MAX_NUDGE));
    } else {
      this.correcting = false;
      this.setRate(1);
    }

    if (v.paused && !atEnd && document.visibilityState === 'visible') this.tryPlay();
  }

  private setRate(r: number): void {
    const v = this.video;
    if (v && Math.abs(v.playbackRate - r) > 0.004) v.playbackRate = r;
  }

  private tryPlay(): void {
    const v = this.video;
    if (!v || this.playPending) return;
    this.playPending = true;
    v.play().then(() => {
      this.playPending = false;
      if (this.snap.needsTap) this.emit({ needsTap: false });
    }).catch((err: DOMException) => {
      this.playPending = false;
      if (err?.name === 'NotAllowedError') this.emit({ needsTap: true });
    });
  }

  /** Browsers allow sound only after a user gesture. Starting playback inside the Join tap
   *  lets later play() calls (triggered by other viewers) work on this element. */
  private unlockMedia(): void {
    const v = this.video;
    if (!v || this.unlocked) return;
    this.unlocked = true;
    v.play().then(() => { if (!this.state?.playing) v.pause(); }).catch(() => {});
  }

  private setBuffering(b: boolean): void {
    this.buffering = b && !!this.state?.playing;
    if (this.snap.buffering !== this.buffering) this.emit({ buffering: this.buffering });
  }

  private uiTick(): void {
    const v = this.video;
    this.emit({
      currentTime: v?.currentTime ?? 0,
      duration: this.duration(),
      stats: {
        driftMs: Math.round(this.lastDrift * 1000),
        rate: v?.playbackRate ?? 1,
        offsetMs: Math.round(this.offset),
        rttMs: this.rtt == null ? null : Math.round(this.rtt),
      },
    });
  }

  // ---------------------------------------------------------------- commands (from UI)

  private canControl(): boolean {
    return !!this.room && (this.room.controlMode === 'all' || this.isHost);
  }

  private send(action: 'play' | 'pause' | 'seek', position: number): void {
    if (!this.joined || !this.state) return;
    if (!this.canControl()) return this.toast('Host ne controls sirf apne paas rakhe hain');
    const d = this.duration();
    if (action === 'play' && d && position >= d - 0.25) position = 0; // replay from the start

    // Optimistic: react at once; the server's answer confirms or corrects it.
    const before = this.state;
    const mine: LocalState = { ...this.state, optimistic: true, position, updatedAt: this.serverNow() };
    if (action === 'play') mine.playing = true;
    if (action === 'pause') mine.playing = false;
    this.state = mine;
    this.enforce(true);
    this.emitStatus();

    this.socket.timeout(4000).emitWithAck('control', { action, position }).then((res) => {
      if (res.error) this.toast(res.error);
      if (res.state) this.receiveState(res.state);
    }).catch(() => {
      this.toast('Server tak command nahi pahuncha');
      if (this.state === mine) {
        this.state = before;
        this.enforce(true);
        this.emitStatus();
      }
    });
  }

  togglePlay = (): void => {
    if (!this.state || !this.video) return;
    if (this.state.playing) this.send('pause', this.video.currentTime);
    else this.send('play', this.expectedPosition());
  };

  seekTo = (position: number): void => {
    this.send('seek', clamp(position, 0, this.duration() || Infinity));
  };

  skip = (seconds: number): void => {
    this.seekTo(this.expectedPosition() + seconds);
  };

  setControlMode = (mode: ControlMode): void => {
    this.socket.timeout(4000).emitWithAck('set-control-mode', mode)
      .then((r) => { if (r.error) this.toast(r.error); })
      .catch(() => this.toast('Server tak nahi pahuncha'));
  };

  /** After the browser blocked playback: the tap that calls this unblocks it. */
  resume = (): void => {
    this.emit({ needsTap: false });
    this.enforce(true);
    this.tryPlay();
  };

  toggleMute = (): void => {
    if (this.video) this.video.muted = !this.video.muted; // your volume is yours alone
  };

  // ---------------------------------------------------------------- toasts

  toast(text: string): void {
    if (!text) return;
    const t = { id: ++this.toastSeq, text };
    this.emit({ toasts: [...this.snap.toasts.slice(-2), t] });
    setTimeout(() => this.emit({ toasts: this.snap.toasts.filter((x) => x.id !== t.id) }), TOAST_MS);
  }

  /** Read-only hook for automated tests. */
  debug() {
    return { drift: this.lastDrift, state: this.state, offset: this.offset, expected: this.expectedPosition() };
  }
}
