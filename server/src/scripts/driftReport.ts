// NFR-02 report: "viewers within one second of the room timeline during steady playback".
//
//   npm run drift-report              → latest room that has samples
//   npm run drift-report -- abc123    → a specific room
//
// Steady playback = room playing, viewer not buffering, at least 3 s since the last
// play/pause/seek (the catch-up right after a command is not counted).
import { and, count, desc, eq, gte } from 'drizzle-orm';
import { closeDb, db, runMigrations } from '../db/index.js';
import { driftSamples } from '../db/schema.js';

const TARGET_MS = 1000;
const SETTLE_S = 3;

runMigrations();

const roomId = process.argv[2]
  ?? db.select({ roomId: driftSamples.roomId }).from(driftSamples).orderBy(desc(driftSamples.at)).limit(1).get()?.roomId;

if (!roomId) {
  console.log('Abhi tak koi drift sample nahi hai. Pehle ek room mein kuch der video chalao.');
  process.exit(1);
}

const total = db.select({ n: count() }).from(driftSamples).where(eq(driftSamples.roomId, roomId)).get()?.n ?? 0;
const rows = db.select({ viewer: driftSamples.viewer, driftMs: driftSamples.driftMs })
  .from(driftSamples)
  .where(and(
    eq(driftSamples.roomId, roomId),
    eq(driftSamples.playing, true),
    eq(driftSamples.buffering, false),
    gte(driftSamples.sinceChangeS, SETTLE_S),
  ))
  .all();
closeDb();

console.log(`\nRoom ${roomId}: ${total} samples, ${rows.length} steady-playback samples\n`);
if (!rows.length) {
  console.log('Steady playback ka koi sample nahi. Video kam se kam ek minute chalne do.');
  process.exit(1);
}

const byViewer = new Map<string, number[]>();
for (const r of rows) {
  const list = byViewer.get(r.viewer) ?? [];
  list.push(Math.abs(r.driftMs));
  byViewer.set(r.viewer, list);
}

const pct = (sorted: number[], p: number) => sorted[Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1))]!;
const pad = (s: string | number, n: number) => String(s).padEnd(n);

console.log(pad('Viewer', 18) + pad('Samples', 9) + pad('Median', 10) + pad('p95', 10) + pad('Max', 10) + 'NFR-02');
let allPass = true;
for (const [name, list] of byViewer) {
  list.sort((a, b) => a - b);
  const p95 = pct(list, 95);
  const pass = p95 <= TARGET_MS;
  allPass &&= pass;
  console.log(
    pad(name.slice(0, 16), 18) + pad(list.length, 9) + pad(`${pct(list, 50)} ms`, 10) +
    pad(`${p95} ms`, 10) + pad(`${list[list.length - 1]} ms`, 10) + (pass ? 'PASS' : 'FAIL'),
  );
}
console.log(`\nTarget: har viewer ka p95 drift ≤ ${TARGET_MS} ms → ${allPass ? 'PASS' : 'FAIL'}\n`);
