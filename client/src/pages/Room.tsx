import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import Controls from '../components/Controls';
import { HostTools, InvitePanel, PeopleList, StatsPanel } from '../components/RoomPanels';
import Topbar from '../components/Topbar';
import { getClientId, getName, saveName } from '../lib/identity';
import { useSyncEngine } from '../sync/useSyncEngine';

export default function Room() {
  const { roomId = '' } = useParams();
  const videoRef = useRef<HTMLVideoElement>(null);
  const playerRef = useRef<HTMLDivElement>(null);
  const { engine, snapshot: snap } = useSyncEngine(roomId, videoRef);
  const [name, setName] = useState(getName);

  useEffect(() => {
    document.title = snap.room ? `${snap.room.video.title} · PlayKaro` : 'PlayKaro';
  }, [snap.room]);

  // Keyboard: space / k = play-pause, arrows = ±10 s
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!engine || snap.phase !== 'joined' || (e.target as HTMLElement).matches('input, textarea')) return;
      if (e.code === 'Space' || e.key === 'k') { e.preventDefault(); engine.togglePlay(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); engine.skip(-10); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); engine.skip(10); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [engine, snap.phase]);

  function join(e: FormEvent) {
    e.preventDefault();
    const n = name.trim() || 'Guest';
    saveName(n);
    engine?.join(n); // inside the tap: unlocks sound
  }

  function fullscreen() {
    const el = playerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) void doc.exitFullscreen();
      else doc.webkitExitFullscreen?.();
      return;
    }
    if (el?.requestFullscreen) void el.requestFullscreen().catch(() => {});
    else if (el?.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else video?.webkitEnterFullscreen?.(); // iPhone
  }

  const showJoin = snap.phase !== 'joined';

  return (
    <div className="room-page">
      <Topbar>
        <span className="title muted">{snap.room?.video.title ?? ''}</span>
        <span className="pill" id="viewer-count">{snap.people.length} dekh rahe</span>
      </Topbar>

      <main className="room-layout">
        <section ref={playerRef} className="player">
          <div className="stage">
            <video ref={videoRef} playsInline preload="metadata" id="video" />
            {snap.buffering && <div className="spinner" />}
            <div className="toasts" aria-live="polite" id="toasts">
              {snap.toasts.map((t) => <div key={t.id} className="toast">{t.text}</div>)}
            </div>
            {snap.needsTap && (
              <div className="overlay">
                <button type="button" className="primary" onClick={() => engine?.resume()}>Tap karke wapas sync karo</button>
              </div>
            )}
          </div>
          <Controls engine={engine} snap={snap} onFullscreen={fullscreen} />
        </section>

        <aside className="panel">
          <InvitePanel roomId={roomId} onCopied={(ok) => engine?.toast(ok ? 'Link copy ho gaya' : 'Link select ho gaya — copy kar lo')} />
          {snap.isHost && snap.room && <HostTools mode={snap.room.controlMode} onChange={(m) => engine?.setControlMode(m)} />}
          <PeopleList people={snap.people} myClientId={getClientId()} />
          {snap.phase === 'joined' && <StatsPanel snap={snap} />}
        </aside>
      </main>

      {showJoin && (
        <div className="modal">
          {snap.phase === 'error' ? (
            <div className="card">
              <h1>Room nahi khula</h1>
              <p className="muted">{snap.error}</p>
              <Link className="primary" to="/">Naya room banao</Link>
            </div>
          ) : (
            <form className="card" onSubmit={join} id="join-form">
              <h1>Watch party mein aao</h1>
              <p className="muted">{snap.room ? `Movie: ${snap.room.video.title}` : 'Room load ho raha hai…'}</p>
              <label htmlFor="name">Tumhara naam</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24}
                autoComplete="nickname" placeholder="Jaise: Priya" required />
              <button id="join-btn" className="primary" type="submit" disabled={snap.phase !== 'ready'}>
                {snap.phase === 'joining' ? 'Jod rahe hain…' : 'Join karo'}
              </button>
              <p className="hint">Join par tap karna zaroori hai — browser bina tap ke awaaz ke saath video nahi chalne deta.</p>
            </form>
          )}
        </div>
      )}

      {snap.phase === 'joined' && !snap.connected && (
        <div className="banner">Connection toota — wapas jod rahe hain…</div>
      )}
    </div>
  );
}
