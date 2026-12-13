import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { formatTime } from '../lib/format';
import type { SyncEngine, SyncSnapshot } from '../sync/SyncEngine';
import { FullscreenIcon, MutedIcon, PauseIcon, PlayIcon, SoundIcon } from './Icons';

interface Props {
  engine: SyncEngine | null;
  snap: SyncSnapshot;
  onFullscreen: () => void;
}

export default function Controls({ engine, snap, onFullscreen }: Props) {
  const [scrub, setScrub] = useState<number | null>(null);
  const seekRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef(engine);
  engineRef.current = engine;

  // React's onChange fires on every move; the native 'change' event fires on release.
  // Only the release is sent to the room.
  useEffect(() => {
    const el = seekRef.current;
    if (!el) return;
    const commit = () => {
      setScrub(null);
      engineRef.current?.seekTo(Number(el.value));
    };
    el.addEventListener('change', commit);
    return () => el.removeEventListener('change', commit);
  }, []);

  const playing = !!snap.state?.playing;
  const disabled = !snap.canControl || snap.phase !== 'joined';
  const shown = scrub ?? snap.currentTime;
  const pct = snap.duration ? (shown / snap.duration) * 100 : 0;

  return (
    <div className="controls">
      <input
        ref={seekRef}
        className="seek"
        type="range"
        min={0}
        max={snap.duration || 0}
        step={0.1}
        value={shown}
        disabled={disabled}
        aria-label="Seek"
        style={{ '--pct': `${pct}%` } as CSSProperties}
        onChange={(e) => setScrub(Number(e.target.value))}
      />
      <div className="control-row">
        <button type="button" className="icon-btn" id="play" disabled={disabled}
          aria-label={playing ? 'Pause' : 'Play'} onClick={() => engine?.togglePlay()}>
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button type="button" className="icon-btn text" id="back10" disabled={disabled}
          aria-label="10 second peeche" onClick={() => engine?.skip(-10)}>−10</button>
        <button type="button" className="icon-btn text" id="fwd10" disabled={disabled}
          aria-label="10 second aage" onClick={() => engine?.skip(10)}>+10</button>
        <span className="time">{formatTime(shown)} / {formatTime(snap.duration)}</span>
        <span className="spacer" />
        {!snap.canControl && snap.phase === 'joined' && <span className="lock">Sirf host control</span>}
        <button type="button" className="icon-btn" aria-label={snap.muted ? 'Unmute' : 'Mute'}
          onClick={() => engine?.toggleMute()}>
          {snap.muted ? <MutedIcon /> : <SoundIcon />}
        </button>
        <button type="button" className="icon-btn" aria-label="Fullscreen" onClick={onFullscreen}>
          <FullscreenIcon />
        </button>
      </div>
    </div>
  );
}
