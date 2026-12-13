import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { InfoResponse, VideoInfo } from '@playkaro/shared';
import Topbar from '../components/Topbar';
import UploadCard from '../components/UploadCard';
import { api } from '../lib/api';
import { formatBytes, formatTime } from '../lib/format';
import { getClientId, getName, saveName } from '../lib/identity';

export default function Home() {
  const navigate = useNavigate();
  const [name, setName] = useState(getName);
  const [videos, setVideos] = useState<VideoInfo[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [info, setInfo] = useState<InfoResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function loadVideos(select?: string) {
    try {
      const { videos } = await api.videos();
      setVideos(videos);
      setSelected((cur) => select ?? (cur && videos.some((v) => v.id === cur) ? cur : videos[0]?.id ?? null));
    } catch (e) {
      setError((e as Error).message);
      setVideos([]);
    }
  }

  useEffect(() => {
    void loadVideos();
    api.info().then(setInfo).catch(() => {});
  }, []);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!selected || !name.trim()) return;
    saveName(name.trim());
    setCreating(true);
    setError(null);
    try {
      const { roomId } = await api.createRoom({ videoId: selected, clientId: getClientId() });
      navigate(`/room/${roomId}`);
    } catch (err) {
      setError((err as Error).message);
      setCreating(false);
    }
  }

  const port = window.location.port ? `:${window.location.port}` : '';

  return (
    <>
      <Topbar><span className="pill push">Phase 1 · sync test</span></Topbar>
      <main className="home">
        <UploadCard canUpload={info?.canUpload ?? false} onUploaded={(v) => void loadVideos(v.id)} />

        <form className="card" onSubmit={create}>
          <h1>Naya room banao</h1>
          <p className="muted">Video chuno, room banao, aur link phone par kholo.</p>

          <label htmlFor="name">Tumhara naam</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24}
            autoComplete="nickname" placeholder="Jaise: Aman" required />

          <label>Video</label>
          <div className="video-list" role="radiogroup">
            {videos === null && <p className="muted">Loading…</p>}
            {videos?.length === 0 && <p className="muted">Library khaali hai. Upar se ek movie upload karo.</p>}
            {videos?.map((v) => (
              <label key={v.id} className={`video-option ${selected === v.id ? 'active' : ''}`}>
                <input type="radio" name="video" value={v.id} checked={selected === v.id} onChange={() => setSelected(v.id)} />
                <span className="video-text">
                  <span className="video-title">{v.title}</span>
                  <span className="muted small">
                    {v.durationS ? `${formatTime(v.durationS)} · ` : ''}{formatBytes(v.sizeBytes)}
                    {v.warnings.length > 0 && <span className="warn-tag" title={v.warnings.join('\n')}> · format warning</span>}
                  </span>
                </span>
              </label>
            ))}
          </div>

          <button className="primary" type="submit" disabled={!selected || creating}>
            {creating ? 'Bana rahe hain…' : 'Room banao'}
          </button>
          {error && <p className="error">{error}</p>}
        </form>

        <section className="card subtle">
          <h2>Phone se kholna hai?</h2>
          <p className="muted">Phone aur laptop ek hi Wi-Fi par hone chahiye. Phone ke browser mein ye address kholo:</p>
          <ul className="lan">
            {info?.lanIps.length === 0 && <li className="muted">Koi network nahi mila. Laptop Wi-Fi se connected hai?</li>}
            {info?.lanIps.map((ip) => <li key={ip}>http://{ip}{port}</li>)}
          </ul>
        </section>
      </main>
    </>
  );
}
