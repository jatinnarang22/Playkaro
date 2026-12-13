import { useEffect, useRef, useState } from 'react';
import type { ControlMode, PresenceEntry } from '@playkaro/shared';
import { api } from '../lib/api';
import { formatDrift } from '../lib/format';
import type { SyncSnapshot } from '../sync/SyncEngine';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function InvitePanel({ roomId, onCopied }: { roomId: string; onCopied: (ok: boolean) => void }) {
  const [link, setLink] = useState(`${window.location.origin}/room/${roomId}`);
  const inputRef = useRef<HTMLInputElement>(null);

  // Opened on the laptop as localhost? A phone can't open "localhost", so use the LAN address.
  useEffect(() => {
    if (!LOCAL_HOSTS.has(window.location.hostname)) return;
    api.info().then(({ lanIps }) => {
      if (!lanIps[0]) return;
      const port = window.location.port ? `:${window.location.port}` : '';
      setLink(`${window.location.protocol}//${lanIps[0]}${port}/room/${roomId}`);
    }).catch(() => {});
  }, [roomId]);

  function copy() {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    if (!ok && navigator.clipboard && window.isSecureContext) {
      void navigator.clipboard.writeText(link);
      ok = true;
    }
    onCopied(ok);
  }

  return (
    <section>
      <h2>Invite link</h2>
      <div className="invite">
        <input ref={inputRef} readOnly value={link} aria-label="Invite link" id="invite" />
        <button type="button" onClick={copy}>Copy</button>
      </div>
      <p className="hint">Same Wi-Fi par kisi bhi phone ya laptop mein kholo.</p>
    </section>
  );
}

export function HostTools({ mode, onChange }: { mode: ControlMode; onChange: (m: ControlMode) => void }) {
  return (
    <section id="host-tools">
      <h2>Controls kaun chalaye</h2>
      <div className="segmented" role="group">
        <button type="button" data-mode="all" className={mode === 'all' ? 'active' : ''} onClick={() => onChange('all')}>Sab log</button>
        <button type="button" data-mode="host" className={mode === 'host' ? 'active' : ''} onClick={() => onChange('host')}>Sirf main</button>
      </div>
    </section>
  );
}

export function PeopleList({ people, myClientId }: { people: PresenceEntry[]; myClientId: string }) {
  return (
    <section>
      <h2>Room mein</h2>
      <ul className="people" id="people">
        {people.map((p) => {
          let label = '…';
          let tone = '';
          if (p.buffering) { label = 'buffering'; tone = 'warn'; }
          else if (p.stale) { label = 'slow link'; tone = 'warn'; }
          else if (p.driftMs != null) {
            label = formatDrift(p.driftMs);
            const abs = Math.abs(p.driftMs);
            tone = abs < 300 ? 'good' : abs < 1000 ? 'warn' : 'bad';
          }
          return (
            <li key={p.id}>
              <span className="who">
                {p.name}{p.clientId === myClientId ? ' (tum)' : ''}
                {p.isHost && <span className="tag">host</span>}
              </span>
              <span className={`badge ${tone}`}>{label}</span>
            </li>
          );
        })}
      </ul>
      <p className="hint">Number = room timeline se farak. Hara: 0.3s se kam.</p>
    </section>
  );
}

export function StatsPanel({ snap }: { snap: SyncSnapshot }) {
  const rows: [string, string][] = [
    ['Room', snap.state ? (snap.state.playing ? 'playing' : 'paused') : '—'],
    ['Drift', `${snap.stats.driftMs} ms`],
    ['Speed', `${snap.stats.rate.toFixed(3)}×`],
    ['Clock offset', `${snap.stats.offsetMs} ms`],
    ['Round trip', snap.stats.rttMs == null ? '—' : `${snap.stats.rttMs} ms`],
    ['Version', snap.state ? String(snap.state.version) : '—'],
    ['Connection', snap.connected ? 'online' : 'offline'],
    ['Buffering', snap.buffering ? 'haan' : 'nahi'],
  ];
  return (
    <section>
      <h2>Is device ke sync stats</h2>
      <dl className="stats">
        {rows.map(([k, v]) => (
          <div key={k} className="stat"><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}
