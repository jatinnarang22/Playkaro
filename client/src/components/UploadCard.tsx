import { useRef, useState, type DragEvent } from 'react';
import type { VideoInfo } from '@playkaro/shared';
import { checkPlayable, ffmpegFixCommand, uploadVideo, type UploadHandle } from '../lib/api';
import { formatBytes } from '../lib/format';
import { UploadIcon } from './Icons';

const ACCEPTED = ['.mp4', '.m4v', '.webm'];

type Status =
  | { kind: 'idle' }
  | { kind: 'checking'; file: File }
  | { kind: 'blocked'; file: File; reason: string }
  | { kind: 'uploading'; file: File; loaded: number; total: number; startedAt: number }
  | { kind: 'done'; video: VideoInfo }
  | { kind: 'error'; message: string; file?: File };

interface Props {
  canUpload: boolean;
  onUploaded: (video: VideoInfo) => void;
}

export default function UploadCard({ canUpload, onUploaded }: Props) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const handleRef = useRef<UploadHandle | null>(null);
  const busy = status.kind === 'checking' || status.kind === 'uploading';

  async function pick(file: File, skipCheck = false) {
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ACCEPTED.includes(ext)) {
      setStatus({
        kind: 'blocked',
        file,
        reason: `"${ext}" file browser mein nahi chalti. Sirf .mp4, .m4v ya .webm upload hoti hai.`,
      });
      return;
    }
    if (!skipCheck) {
      setStatus({ kind: 'checking', file });
      const check = await checkPlayable(file);
      if (!check.ok) {
        setStatus({ kind: 'blocked', file, reason: check.reason ?? 'Ye file is browser mein nahi chalti.' });
        return;
      }
    }
    start(file);
  }

  function start(file: File) {
    const startedAt = performance.now();
    setStatus({ kind: 'uploading', file, loaded: 0, total: file.size, startedAt });
    const handle = uploadVideo(file, (loaded, total) =>
      setStatus({ kind: 'uploading', file, loaded, total, startedAt }));
    handleRef.current = handle;
    handle.promise
      .then(({ video }) => {
        setStatus({ kind: 'done', video });
        onUploaded(video);
      })
      .catch((e: Error) => setStatus({ kind: 'error', message: e.message, file }))
      .finally(() => { handleRef.current = null; });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file && canUpload && !busy) void pick(file);
  }

  if (!canUpload) {
    return (
      <section className="card subtle">
        <h2>Movie upload</h2>
        <p className="muted">Upload sirf us laptop se hota hai jahan server chal raha hai, taaki Wi-Fi par koi aur tumhari disk na bhar de.</p>
      </section>
    );
  }

  return (
    <section
      className={`card upload ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
    >
      <h2>Movie upload karo</h2>
      <input
        ref={inputRef}
        type="file"
        accept={`${ACCEPTED.join(',')},video/mp4,video/webm`}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void pick(file);
        }}
      />

      {(status.kind === 'idle' || status.kind === 'done') && (
        <>
          <button type="button" className="drop" onClick={() => inputRef.current?.click()}>
            <UploadIcon />
            <span><strong>File chuno</strong> ya yahan kheench ke chhodo</span>
            <small>MP4 (H.264 + AAC) sabse achha chalta hai · .mp4 .m4v .webm</small>
          </button>
          {status.kind === 'done' && (
            <div className="notice good">
              <strong>{status.video.title}</strong> library mein aa gayi.
              {status.video.warnings.length > 0 && <Warnings list={status.video.warnings} />}
            </div>
          )}
        </>
      )}

      {status.kind === 'checking' && (
        <p className="muted">"{status.file.name}" check kar rahe hain ki browser mein chalegi ya nahi…</p>
      )}

      {status.kind === 'uploading' && (
        <UploadProgress status={status} onCancel={() => handleRef.current?.abort()} />
      )}

      {status.kind === 'blocked' && (
        <div className="notice bad">
          <p>{status.reason}</p>
          <p className="muted">Laptop ke terminal mein ye chala ke MP4 banao, phir woh upload karo:</p>
          <code className="cmd">{ffmpegFixCommand(status.file.name)}</code>
          <div className="row">
            <button type="button" onClick={() => setStatus({ kind: 'idle' })}>Doosri file</button>
            {ACCEPTED.some((e) => status.file.name.toLowerCase().endsWith(e)) && (
              <button type="button" className="ghost" onClick={() => void pick(status.file, true)}>Phir bhi upload karo</button>
            )}
          </div>
        </div>
      )}

      {status.kind === 'error' && (
        <div className="notice bad">
          <p>{status.message}</p>
          <div className="row">
            <button type="button" onClick={() => setStatus({ kind: 'idle' })}>Theek hai</button>
            {status.file && <button type="button" className="ghost" onClick={() => start(status.file!)}>Dobara try karo</button>}
          </div>
        </div>
      )}
    </section>
  );
}

const FIX_PREFIX = 'Theek karne ke liye: ';

function Warnings({ list }: { list: string[] }) {
  const fix = list.find((w) => w.startsWith(FIX_PREFIX));
  return (
    <>
      <ul className="warnings">
        {list.filter((w) => w !== fix).map((w) => <li key={w}>{w}</li>)}
      </ul>
      {fix && (
        <>
          <p className="muted small">Sabke devices par chalane ke liye laptop ke terminal mein ye chalao, phir nayi file upload karo:</p>
          <code className="cmd">{fix.slice(FIX_PREFIX.length)}</code>
        </>
      )}
    </>
  );
}

function UploadProgress({ status, onCancel }: {
  status: Extract<Status, { kind: 'uploading' }>;
  onCancel: () => void;
}) {
  const pct = status.total ? (status.loaded / status.total) * 100 : 0;
  const secs = (performance.now() - status.startedAt) / 1000;
  const speed = secs > 0.5 ? status.loaded / secs : 0;
  const left = speed ? (status.total - status.loaded) / speed : 0;
  return (
    <div className="progress-wrap">
      <div className="progress-head">
        <span className="file">{status.file.name}</span>
        <span>{Math.floor(pct)}%</span>
      </div>
      <div className="progress" role="progressbar" aria-valuenow={Math.floor(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div style={{ width: `${pct}%` }} />
      </div>
      <div className="progress-head muted">
        <span>{formatBytes(status.loaded)} / {formatBytes(status.total)}{speed ? ` · ${formatBytes(speed)}/s` : ''}</span>
        <span>{pct >= 100 ? 'Save ho raha hai…' : left > 1 ? `~${Math.ceil(left)}s baaki` : ''}</span>
      </div>
      <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
    </div>
  );
}
