// Real-time sync. Any permitted viewer can play, pause or seek. The server orders the
// commands, stamps a version and broadcasts the new state: the last one processed wins.
import type { Server, Socket } from 'socket.io';
import type { ClientToServerEvents, ControlResult, ServerToClientEvents } from '@playkaro/shared';
import { SYNC } from './config.js';
import { db } from './db/index.js';
import { driftSamples } from './db/schema.js';
import {
  type LiveRoom, SYSTEM, applyState, getRoom, liveRooms, positionAt, presence, publicRoom,
  setControlMode, setDuration, touch,
} from './rooms.js';
import { cleanName } from './util.js';

interface SocketData {
  roomId: string | null;
  clientId: string | null;
  cmdTimes: number[];
}

export type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type PKSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

export function registerSocketHandlers(io: IO): void {
  const broadcastState = (room: LiveRoom) => io.to(room.id).emit('state', room.state);
  const broadcastPresence = (room: LiveRoom) => io.to(room.id).emit('presence', presence(room));

  function leaveCurrentRoom(socket: PKSocket): void {
    const room = socket.data.roomId ? getRoom(socket.data.roomId) : null;
    socket.data.roomId = null;
    if (!room) return;
    const member = room.members.get(socket.id);
    room.members.delete(socket.id);
    void socket.leave(room.id);
    if (member) {
      console.log(`[room ${room.id}] ${member.name} left (${room.members.size} watching)`);
      broadcastPresence(room);
    }

    // Nobody watching: don't let the timeline run on. Short grace so a lone refresh doesn't pause.
    if (room.members.size === 0 && room.state.playing && !room.emptyTimer) {
      const emptySince = Date.now();
      room.emptyTimer = setTimeout(() => {
        room.emptyTimer = null;
        if (room.members.size === 0 && room.state.playing) {
          applyState(room, { playing: false, position: positionAt(room, emptySince) }, SYSTEM, 'auto-pause');
          console.log(`[room ${room.id}] auto-paused: nobody watching`);
        }
      }, SYNC.EMPTY_GRACE_MS);
    }
  }

  io.on('connection', (socket: PKSocket) => {
    socket.data.roomId = null;
    socket.data.clientId = null;
    socket.data.cmdTimes = [];

    // Clock sync: the client measures the round trip and works out its offset.
    socket.on('time', (ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    socket.on('join', (payload, ack) => {
      if (typeof ack !== 'function') return;
      const room = getRoom(String(payload?.roomId ?? ''));
      if (!room) return ack({ ok: false, error: 'Room nahi mila ya band ho chuka hai. Naya room banao.' });
      const clientId = String(payload?.clientId ?? '');
      if (clientId.length < 8) return ack({ ok: false, error: 'clientId missing' });

      leaveCurrentRoom(socket);
      const member = {
        clientId,
        name: cleanName(payload.name),
        isHost: clientId === room.hostClientId,
        buffering: false,
        driftMs: null,
        lastReport: Date.now(),
      };
      room.members.set(socket.id, member);
      socket.data.roomId = room.id;
      socket.data.clientId = clientId;
      void socket.join(room.id);
      if (room.emptyTimer) {
        clearTimeout(room.emptyTimer);
        room.emptyTimer = null;
      }
      touch(room);

      console.log(`[room ${room.id}] ${member.name} joined (${room.members.size} watching)`);
      ack({ ok: true, room: publicRoom(room), state: room.state, isHost: member.isHost, you: socket.id });
      broadcastPresence(room);
      socket.to(room.id).emit('notice', { text: `${member.name} aa gaye` });
    });

    socket.on('meta', (meta) => {
      const room = socket.data.roomId ? getRoom(socket.data.roomId) : null;
      const d = Number(meta?.duration);
      if (!room || room.duration || !Number.isFinite(d) || d <= 0) return;
      setDuration(room, d);
      io.to(room.id).emit('room', publicRoom(room));
    });

    socket.on('control', (payload, ack) => {
      const reply = (r: ControlResult) => { if (typeof ack === 'function') ack(r); };
      const room = socket.data.roomId ? getRoom(socket.data.roomId) : null;
      const member = room?.members.get(socket.id);
      if (!room || !member) return reply({ ok: false, error: 'Pehle room join karo.' });

      if (room.controlMode === 'host' && !member.isHost) {
        return reply({ ok: false, error: 'Host ne controls sirf apne paas rakhe hain.', state: room.state });
      }

      const now = Date.now();
      socket.data.cmdTimes = socket.data.cmdTimes.filter((t) => now - t < SYNC.RATE_LIMIT_WINDOW_MS);
      if (socket.data.cmdTimes.length >= SYNC.RATE_LIMIT_MAX) {
        return reply({ ok: false, error: 'Thoda dheere — bahut saare commands ek saath.', state: room.state });
      }

      const action = payload?.action;
      if (action !== 'play' && action !== 'pause' && action !== 'seek') {
        return reply({ ok: false, error: 'Unknown action', state: room.state });
      }
      let position = Number(payload.position);
      if (!Number.isFinite(position)) position = positionAt(room);
      position = Math.max(0, room.duration ? Math.min(position, room.duration) : position);

      socket.data.cmdTimes.push(now);
      const by = { name: member.name, clientId: member.clientId };

      if (action === 'play') {
        if (room.state.playing) return reply({ ok: true, noop: true, state: room.state });
        if (room.duration && position >= room.duration - 0.25) position = 0; // replay from the start
        applyState(room, { playing: true, position }, by, 'play');
      } else if (action === 'pause') {
        if (!room.state.playing) return reply({ ok: true, noop: true, state: room.state });
        applyState(room, { playing: false, position }, by, 'pause');
      } else {
        applyState(room, { position }, by, 'seek');
      }
      broadcastState(room);
      reply({ ok: true, state: room.state });
    });

    // Every viewer reports its position every 2 s → presence + drift log (NFR-02).
    socket.on('report', (r) => {
      const room = socket.data.roomId ? getRoom(socket.data.roomId) : null;
      const member = room?.members.get(socket.id);
      const at = Number(r?.at);
      const reported = Number(r?.position);
      if (!room || !member || !Number.isFinite(at) || !Number.isFinite(reported)) return;

      member.buffering = Boolean(r.buffering);
      member.lastReport = Date.now();
      const expected = positionAt(room, at);
      member.driftMs = Math.round((reported - expected) * 1000);

      db.insert(driftSamples).values({
        roomId: room.id,
        viewer: member.name,
        at: Math.round(at),
        playing: room.state.playing,
        expectedS: expected,
        reportedS: reported,
        driftMs: member.driftMs,
        buffering: member.buffering,
        sinceChangeS: (at - room.state.updatedAt) / 1000,
        version: room.state.version,
        rttMs: Number.isFinite(Number(r.rtt)) ? Math.round(Number(r.rtt)) : null,
      }).run();
    });

    socket.on('set-control-mode', (mode, ack) => {
      const reply = (r: { ok: boolean; error?: string }) => { if (typeof ack === 'function') ack(r); };
      const room = socket.data.roomId ? getRoom(socket.data.roomId) : null;
      const member = room?.members.get(socket.id);
      if (!room || !member) return reply({ ok: false, error: 'Pehle room join karo.' });
      if (!member.isHost) return reply({ ok: false, error: 'Sirf host ye badal sakta hai.' });
      if (mode !== 'all' && mode !== 'host') return reply({ ok: false, error: 'Invalid mode' });
      setControlMode(room, mode);
      io.to(room.id).emit('room', publicRoom(room));
      io.to(room.id).emit('notice', { text: mode === 'all' ? 'Ab sab log control kar sakte hain' : 'Ab sirf host control karega' });
      reply({ ok: true });
    });

    socket.on('disconnect', () => leaveCurrentRoom(socket));
  });

  // Presence, heartbeat and end-of-video check
  let ticks = 0;
  setInterval(() => {
    ticks++;
    for (const room of liveRooms()) {
      if (room.state.playing && room.duration && positionAt(room) >= room.duration) {
        applyState(room, { playing: false, position: room.duration }, SYSTEM, 'ended');
        broadcastState(room);
      }
      if (room.members.size) {
        broadcastPresence(room);
        if (ticks % 3 === 0) touch(room); // every ~6 s
      }
    }
  }, SYNC.PRESENCE_EVERY_MS);
}
