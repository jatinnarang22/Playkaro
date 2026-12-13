import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { getClientId } from '../lib/identity';
import { INITIAL_SNAPSHOT, SyncEngine } from './SyncEngine';

const noopSubscribe = () => () => {};
const initial = () => INITIAL_SNAPSHOT;

/** Creates a SyncEngine for this room, wires it to the <video>, and re-renders on changes. */
export function useSyncEngine(roomId: string, videoRef: RefObject<HTMLVideoElement | null>) {
  const [engine, setEngine] = useState<SyncEngine | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const e = new SyncEngine(roomId, getClientId());
    e.attach(video);
    void e.load();
    setEngine(e);
    // Read-only handle for automated tests and debugging in the browser console.
    (window as unknown as { __pk?: SyncEngine }).__pk = e;
    return () => e.destroy();
  }, [roomId, videoRef]);

  const snapshot = useSyncExternalStore(
    engine ? engine.subscribe : noopSubscribe,
    engine ? engine.getSnapshot : initial,
  );

  return { engine, snapshot };
}
