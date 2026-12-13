import type {
  ApiError, CreateRoomRequest, CreateRoomResponse, InfoResponse, RoomResponse, UploadResponse, VideosResponse,
} from '@playkaro/shared';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error('Server se baat nahi ho paayi. Kya server chal raha hai?');
  }
  const data = (await res.json().catch(() => ({ error: `Server ne ${res.status} bheja` }))) as T | ApiError;
  if (!res.ok) throw new Error((data as ApiError).error ?? `Request fail (${res.status})`);
  return data as T;
}

export const api = {
  info: () => request<InfoResponse>('/api/info'),
  videos: () => request<VideosResponse>('/api/videos'),
  room: (id: string) => request<RoomResponse>(`/api/rooms/${encodeURIComponent(id)}`),
  createRoom: (body: CreateRoomRequest) =>
    request<CreateRoomResponse>('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
};

export interface UploadHandle {
  promise: Promise<UploadResponse>;
  abort: () => void;
}

/** Streams the file as the request body. XHR (not fetch) because it reports upload progress. */
export function uploadVideo(file: File, onProgress: (loaded: number, total: number) => void): UploadHandle {
  const xhr = new XMLHttpRequest();
  const promise = new Promise<UploadResponse>((resolve, reject) => {
    xhr.open('PUT', `/api/upload?name=${encodeURIComponent(file.name)}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded, e.total); };
    xhr.onload = () => {
      let data: UploadResponse | ApiError;
      try { data = JSON.parse(xhr.responseText); } catch { data = { error: `Server ne ${xhr.status} bheja` }; }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as UploadResponse);
      else reject(new Error((data as ApiError).error ?? `Upload fail (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('Network error — server chal raha hai?'));
    xhr.onabort = () => reject(new Error('Upload cancel kar diya.'));
    xhr.send(file);
  });
  return { promise, abort: () => xhr.abort() };
}

export interface PlayableCheck {
  ok: boolean;
  /** true when the browser didn't answer in time, so we couldn't tell */
  unknown?: boolean;
  reason?: string;
  duration?: number;
}

/** Ask this browser whether it can decode the file, before spending time uploading it. */
export function checkPlayable(file: File): Promise<PlayableCheck> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const url = URL.createObjectURL(file);
    let settled = false;
    const done = (r: PlayableCheck) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: true, unknown: true }), 10_000);
    video.onloadedmetadata = () => {
      if (video.videoWidth > 0) done({ ok: true, duration: video.duration });
      else done({ ok: false, reason: 'Is browser mein iska video nahi chal raha (shayad HEVC/x265 ya koi aur codec). Sirf awaaz aayegi.' });
    };
    video.onerror = () => done({ ok: false, reason: 'Ye file is browser mein nahi chalti.' });
    video.src = url;
  });
}

export function ffmpegFixCommand(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  return `ffmpeg -i "${fileName}" -map 0:v:0 -map 0:a:0 -c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p -c:a aac -b:a 128k -ac 2 -movflags +faststart "${base}.mp4"`;
}
