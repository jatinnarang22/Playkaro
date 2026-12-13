# PlayKaro

Private watch party: sab log ek hi movie, ek hi second par. Koi bhi play, pause ya seek kare,
sabke device par wahi hota hai.

| Hissa | Kya use kiya hai |
|---|---|
| Frontend | React 19 + Vite + React Router (`client/`) |
| Backend | Node.js + Express + Socket.IO (`server/`) |
| Database | SQLite + Drizzle ORM (`data/playkaro.db`) |
| Language | TypeScript, client aur server dono mein |
| Shared types | `shared/`: socket events aur API ke types, dono taraf ek hi contract |

## 1. Zaroorat

- **Node.js 22 ya naya.** Check: `node -v`
  Purana hai toh (nvm ke saath): `nvm install 22 && nvm use 22`
- **FFmpeg (optional, recommended):** `brew install ffmpeg`
  Isse upload hui movie ka format check hota hai, aur galat format ko MP4 mein badal sakte ho.

## 2. Pehli baar

```
npm install
```

## 3. Chalao

**Development** (code badlo, browser khud refresh hoga):

```
npm run dev
```

- Laptop: http://localhost:5173
- Phone (same Wi-Fi): terminal mein dikha `http://192.168.x.x:5173` wala address

**Production jaisa** (build karke ek hi server se):

```
npm start
```

- Laptop: http://localhost:3000
- Phone: `http://192.168.x.x:3000`

Mac par "Allow incoming connections" ka popup aaye toh **Allow** karo, warna phone nahi jud payega.

## 4. Movie kaise daalein

**Tareeka 1: browser se upload.** Home page par **Movie upload karo** → file chuno ya kheench ke chhodo.
- Upload se pehle browser check karta hai ki file chalegi ya nahi.
- Upload ke baad server (FFmpeg installed ho toh) codec check karta hai aur problem ho toh fix command dikhata hai.
- Upload sirf usi laptop se hota hai jahan server chal raha hai, taaki Wi-Fi par koi aur disk na bhar de.
  Doosre device se bhi upload karna ho: `ALLOW_LAN_UPLOAD=1 npm run dev`
- Max size 20 GB (`MAX_UPLOAD_GB=40 npm start` se badha sakte ho).

**Tareeka 2: folder mein copy.** File ko `videos/` folder mein daalo aur home page refresh karo. Library mein aa jayegi.

**Kaunsa format chalta hai:** MP4 (H.264 video + AAC audio) sab jagah chalta hai. MKV, HEVC/x265, AC3/DTS audio,
10-bit video aksar nahi chalte. Badalne ke liye:

```
ffmpeg -i "movie.mkv" -map 0:v:0 -map 0:a:0 -c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p -c:a aac -b:a 128k -ac 2 -movflags +faststart "movie.mp4"
```

- Video pehle se H.264 hai? `-c:v libx264 -preset veryfast -crf 22 -pix_fmt yuv420p` ki jagah `-c:v copy` lagao, minutes mein ho jayega.
- Dual audio (Hindi/English): doosra track chahiye toh `-map 0:a:1`.

## 5. Test karo

1. Laptop par room banao → **Join karo**.
2. Right side ka **Invite link** phone mein kholo → naam → **Join karo**.
3. `sync-test` video mein bada timer hai aur har second ek beep. Dono screens ki photo lo: timer ka farak = drift.
   Right panel mein har viewer ka live farak bhi dikhta hai (hara = 0.3s se kam).

| Kya karna hai | Kya hona chahiye | Requirement |
|---|---|---|
| Laptop par Play | Phone bhi chale, timer same | FR-04 |
| Phone se Pause | Laptop ruke, toast: "Naam ne pause kiya" | FR-04 |
| Phone par seek bar ghuma ke chhodo | Dono usi jagah | FR-04 |
| Chalte waqt phone refresh → Join | Current scene se shuru | FR-05 |
| Phone lock 30s, phir unlock | Laptop chalta raha, phone khud wapas sync | FR-05 |
| Teesra device beech mein join | Seedha current scene | FR-05 |
| Host: "Sirf main" | Guests ke controls band | FR-04 |
| Sab tabs band, 15s baad wapas | Movie wahin rukhi jahan sab gaye the | FR-05 |
| Movie chalte server band (Ctrl+C), phir start | Room bacha, movie wahin pause | DB |
| 10–15 min chalao, phir `npm run drift-report` | Har viewer PASS | NFR-02 |

## 6. Database

File: `data/playkaro.db` (pehli baar chalane par khud ban jaati hai). Tables:

| Table | Kya hai |
|---|---|
| `videos` | Library: file, title, size, duration, format warnings |
| `rooms` | Har room aur uska playback state (playing, position, version). Har badlaav par save hota hai, isliye restart ke baad room bachta hai |
| `drift_samples` | Har viewer har 2 second apna position bhejta hai; `npm run drift-report` isi se NFR-02 nikalta hai |

- Data dekhna ho: `npm run db:studio` (browser mein tables khulti hain)
- Schema badalna ho: `server/src/db/schema.ts` edit karo → `npm run db:generate` → server restart. Migration khud lag jaati hai.
- Sab reset karna ho: server band karo aur `data/` folder delete kar do.

## 7. Sync kaise kaam karta hai

- **Clock:** har device server ko 5 baar ping karta hai, sabse tez round-trip se apne clock aur server clock ka farak nikalta hai (har 30s dobara).
- **State:** server ke paas ek hi state: `{ playing, position, updatedAt, version }`. Chalte waqt room `position + (ab − updatedAt)` par hai.
- **Commands:** koi bhi play/pause/seek bhejta hai; server order karke version badhata hai aur sabko bhejta hai. Jo baad mein pahuncha, wahi jeetta hai.
- **Commands sirf apne buttons se** jaate hain, `<video>` events se kabhi nahi. Isliye echo loop nahi banta, aur phone ka khud ka pause (screen lock, call) room tak nahi jaata.
- **Correction (har 400ms):** 0.12s se kam farak → kuch nahi; 0.12–1.5s → speed ±10% tak badal ke dheere pakdo; 1.5s se zyada → seedha jump.

Sync ka code: `client/src/sync/SyncEngine.ts` (React ke bahar class, `useSyncExternalStore` se UI tak) aur `server/src/socket.ts`.

## 8. Folder structure

```
shared/src/index.ts          Socket events + API types (client aur server dono use karte hain)
server/src/
  index.ts                   Express app, API routes, React build serve
  socket.ts                  Real-time sync: join, control, report, presence
  rooms.ts                   Room state: memory + SQLite
  videos.ts                  Library, folder scan, ffprobe codec check
  upload.ts                  Streaming upload (multi-GB files, memory mein nahi)
  db/schema.ts               Database tables (Drizzle)
  scripts/driftReport.ts     NFR-02 report
server/drizzle/              SQL migrations
client/src/
  pages/Home.tsx             Upload, video chuno, room banao
  pages/Room.tsx             Watch room
  components/                Controls, UploadCard, panels
  sync/SyncEngine.ts         Clock sync, drift correction, commands
videos/                      Movies (sync-test.mp4 test ke liye)
data/                        SQLite database (git mein nahi)
```

## 9. Architecture (UML diagrams)

Ye diagrams [Mermaid](https://mermaid.js.org) mein hain. GitHub par khud dikhte hain. VS Code mein dekhne ke liye
"Markdown Preview Mermaid Support" extension lagao, phir `Cmd+Shift+V`.

### 9.1 Component diagram: kaun kisse baat karta hai

Do raaste hain: **HTTP (REST)** ek baar ke kaam ke liye (video list, room banana, upload) aur **Socket.IO** live sync ke liye.

```mermaid
flowchart LR
  subgraph Browser["Browser (laptop / phone)"]
    Home["pages/Home.tsx"]
    RoomPage["pages/Room.tsx"]
    Hook["useSyncEngine()"]
    Engine["SyncEngine"]
    Video["video element"]
    Api["lib/api.ts"]
    RoomPage --> Hook --> Engine
    Engine -->|"play / pause / playbackRate"| Video
    Home --> Api
    Engine --> Api
  end

  subgraph Server["Node server :3000"]
    Express["index.ts (Express routes)"]
    Upload["upload.ts"]
    Sock["socket.ts (Socket.IO handlers)"]
    Rooms["rooms.ts (memory + DB)"]
    Videos["videos.ts"]
    DB[("SQLite: data/playkaro.db")]
    Files[/"videos/ folder"/]
    FFprobe{{"ffprobe (optional)"}}
    Express --> Upload --> Videos
    Express --> Rooms
    Express --> Videos
    Sock --> Rooms
    Sock -->|"drift_samples"| DB
    Rooms -->|"Drizzle ORM"| DB
    Videos -->|"Drizzle ORM"| DB
    Videos --> FFprobe
    Upload --> Files
  end

  Shared["shared/src/index.ts (types only)"]

  Api -->|"HTTP /api/*"| Express
  Video -->|"HTTP /media/* (Range)"| Files
  Engine <-->|"WebSocket /socket.io"| Sock
  Shared -.->|"import type"| Engine
  Shared -.->|"import type"| Sock
```

Dev mode mein browser `:5173` (Vite) se baat karta hai, aur Vite `/api`, `/media`, `/socket.io` ko `:3000` par aage bhej deta hai ([client/vite.config.ts](client/vite.config.ts)).

### 9.2 Class diagram: main classes aur data

Server par asli classes nahi hain, functions ke modules hain; unhe `<<module>>` likha hai. Client par `SyncEngine` asli class hai.

```mermaid
classDiagram
  direction LR

  class RoomPage {
    <<React component>>
    videoRef
    join(event)
    fullscreen()
  }

  class useSyncEngine {
    <<React hook>>
    +useSyncEngine(roomId, videoRef) engine, snapshot
  }

  class SyncEngine {
    -socket: Socket
    -video: HTMLVideoElement
    -state: RoomState
    -offset: number
    -rtt: number
    +attach(video)
    +load()
    +join(name)
    +togglePlay()
    +seekTo(position)
    +skip(seconds)
    +setControlMode(mode)
    +subscribe(listener)
    +getSnapshot() SyncSnapshot
    -syncClock(samples)
    -receiveState(state)
    -enforce(fromChange)
    -report()
    -send(action, position)
  }

  class SyncSnapshot {
    phase
    room: PublicRoom
    state: RoomState
    people: PresenceEntry[]
    canControl: boolean
    stats
    toasts
  }

  class SocketHandlers {
    <<module socket.ts>>
    +registerSocketHandlers(io)
    on time()
    on join()
    on control()
    on report()
    on set-control-mode()
    on disconnect()
  }

  class RoomsModule {
    <<module rooms.ts>>
    -live: Map of LiveRoom
    +createRoom(video, hostClientId) LiveRoom
    +getRoom(id) LiveRoom
    +positionAt(room, at) number
    +applyState(room, patch, by, action) RoomState
    +presence(room) PresenceEntry[]
    +recoverAfterRestart() number
    +closeIdleRooms()
  }

  class VideosModule {
    <<module videos.ts>>
    +listVideos() VideoInfo[]
    +getVideo(id) VideoInfo
    +addVideoFile(fileName, source) VideoInfo
    +scanFolder() number
    +probe(file) ProbeResult
  }

  class LiveRoom {
    id: string
    hostClientId: string
    controlMode: all or host
    duration: number
    emptyTimer
    lastActive: number
  }

  class RoomState {
    <<shared>>
    playing: boolean
    position: number
    updatedAt: number
    version: number
    by: string
    action: RoomAction
  }

  class Member {
    clientId: string
    name: string
    isHost: boolean
    buffering: boolean
    driftMs: number
  }

  class VideoInfo {
    <<shared>>
    id: string
    title: string
    url: string
    durationS: number
    warnings: string[]
  }

  RoomPage --> useSyncEngine : uses
  useSyncEngine --> SyncEngine : creates
  SyncEngine --> SyncSnapshot : publishes
  SyncEngine ..> RoomState : keeps a copy
  SyncEngine ..> SocketHandlers : Socket.IO events
  SocketHandlers --> RoomsModule : calls
  RoomsModule "1" *-- "0..*" LiveRoom : live rooms
  RoomsModule --> VideosModule : getVideo()
  LiveRoom *-- "1" RoomState : state
  LiveRoom *-- "0..*" Member : members by socket id
  LiveRoom --> "1" VideoInfo : video
```

### 9.3 Sequence diagram: join aur pause

```mermaid
sequenceDiagram
  autonumber
  actor A as Laptop (Amit)
  actor P as Phone (Priya)
  participant S as Server (socket.ts)
  participant R as rooms.ts
  participant D as SQLite

  Note over P,S: Join
  P->>S: GET /api/rooms/abc123 (REST)
  S-->>P: room + video url
  P->>S: socket connect
  loop 5 baar (clock sync)
    P->>S: emit time
    S-->>P: ack(serverTime)
  end
  P->>S: emitWithAck join (roomId, clientId, name)
  S->>R: getRoom(), members.set()
  S-->>P: ack(ok, room, state, isHost)
  S-)A: presence (naya viewer list)
  S-)A: notice "Priya aa gaye"

  Note over A,D: Pause
  A->>A: optimistic: turant apna video pause
  A->>S: emitWithAck control (pause, position)
  S->>S: permission + rate limit check
  S->>R: applyState() version + 1
  R->>D: UPDATE rooms
  S-)A: state (version N+1)
  S-)P: state (version N+1)
  S-->>A: ack(ok, state)
  P->>P: receiveState() then enforce(): pause + seek
  P->>P: toast "Amit ne pause kiya"

  Note over P,S: Har 2 second
  P->>S: emit report (position, at, buffering)
  S->>D: INSERT drift_samples
```

### 9.4 Activity diagram: drift correction (har 400ms, `SyncEngine.enforce`)

```mermaid
flowchart TD
  Start(["tick: har 400ms"]) --> Playing{"room playing hai?"}
  Playing -- nahi --> Pause["video.pause() aur expected position par seek"]
  Playing -- haan --> Calc["expected = position + (serverNow - updatedAt)<br/>drift = video.currentTime - expected"]
  Calc --> Big{"drift > 1.5s?"}
  Big -- haan --> Seek["seedha seek: currentTime = expected + 0.15s"]
  Big -- nahi --> Mid{"drift > 0.12s?"}
  Mid -- haan --> Rate["playbackRate 0.9x se 1.1x<br/>(aage ho toh dheere, peeche ho toh tez)"]
  Mid -- nahi --> Normal["playbackRate = 1"]
```

### 9.5 ER diagram: database tables

```mermaid
erDiagram
  VIDEOS ||--o{ ROOMS : "is video par rooms"
  ROOMS ||--o{ DRIFT_SAMPLES : "room ke samples"

  VIDEOS {
    text id PK
    text file_name UK
    text title
    integer size_bytes
    real duration_s
    text warnings "JSON array"
    text source "upload or folder"
    integer created_at
  }

  ROOMS {
    text id PK "6 letter code"
    text video_id FK
    text host_client_id
    text control_mode "all or host"
    text status "open or closed"
    integer playing "boolean"
    real position
    integer state_updated_at
    integer version
    text last_action
    text last_by
    integer last_active_at
  }

  DRIFT_SAMPLES {
    integer id PK
    text room_id "FK nahi, sirf index"
    text viewer
    integer at
    real expected_s
    real reported_s
    integer drift_ms
    integer buffering "boolean"
    real since_change_s
    integer version
    integer rtt_ms
  }
```

## 10. Abhi jaan-boojh ke kya nahi hai

- **Login aur email invites nahi.** Jiske paas link hai aur same Wi-Fi par hai, wo join kar sakta hai. Host ki pehchaan browser tab se hai. Ye Phase 2 mein aayega (FR-01 se FR-03).
- **Video Node serve karta hai.** VPS par ye kaam Nginx karega, signed cookie ke saath.
- **Sirf MP4/WebM.** 480p/720p HLS aur auto quality Phase 3 mein.
- **iPhone:** fullscreen button iPhone ka apna player kholta hai; uske pause se sirf tumhara phone rukega aur khud wapas sync ho jayega. Room pause karne ke liye page ke controls use karo, ya phone tircha karo: page khud full screen ho jaata hai.
# Playkaro
