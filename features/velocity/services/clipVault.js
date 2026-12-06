// Videos of Vitruve sets, kept on the phone until they reach the computer.
//
// The camera pages record each set while it's tracked and keep the video here (IndexedDB), named by the
// set's video code. At home, Speed accuracy → "Send videos to the computer" uploads them to the dev server
// (test-videos/vbt, analysed there so their frames can be looked at) and deletes each one from the phone
// once the computer has it. A log of what was sent stays, so "What Claude can see" can account for every
// clip.

const DB = 'arete-clips', STORE = 'clips', SENT_KEY = 'arete.clips.sent';
export const CLIP_BITRATE = 6_000_000;   // about 45 MB a minute: plenty for tracking, kind to phone storage

const safe = (s) => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/\s+/g, ' ').trim();

/** The file name a clip gets on the computer: its code first, so the batch tool matches it. */
export function clipName({ code, exercise, exerciseId, at, type } = {}) {
  const d = new Date(Number.isFinite(at) ? at : Date.now());
  const p = (n) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  const ext = /mp4/.test(type || '') ? '.mp4' : /quicktime/.test(type || '') ? '.mov' : '.webm';
  return safe(`${code || 'NOCODE'} ${exercise || exerciseId || 'set'} ${when}`).slice(0, 110) + ext;
}

/** A recorder for a live camera stream, or null where the browser can't record. */
export function startClipRecorder(stream) {
  if (!stream || typeof MediaRecorder === 'undefined') return null;
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
  let rec;
  try { rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: CLIP_BITRATE }); } catch { return null; }
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
  const done = new Promise((resolve) => { rec.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || type || 'video/webm' }) : null); });
  try { rec.start(1000); } catch { return null; }
  return { stop() { try { if (rec.state !== 'inactive') rec.stop(); } catch {} return done; } };
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser can’t keep videos')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'key' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function run(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode), s = t.objectStore(STORE);
      let out; const req = fn(s);
      if (req) req.onsuccess = () => { out = req.result; };
      t.oncomplete = () => resolve(out); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}

/** Keeps a set's video. meta: { code, exerciseId, exercise, at, recordId, source }. Returns the saved entry (no blob). */
export async function putClip(meta, blob) {
  if (!blob || !blob.size) return null;
  try { await navigator.storage?.persist?.(); } catch {}
  const at = Number.isFinite(meta.at) ? meta.at : Date.now();
  const entry = { key: `${meta.code || 'NOCODE'}-${at}`, code: meta.code || null, exerciseId: meta.exerciseId || null, exercise: meta.exercise || null, at, recordId: meta.recordId || null, source: meta.source || null, size: blob.size, type: blob.type || '' };
  entry.name = clipName(entry);
  await run('readwrite', (s) => s.put({ ...entry, blob }));
  return entry;
}
/** Every video on the phone (without the video data). */
export async function listClips() {
  const all = await run('readonly', (s) => s.getAll()).catch(() => []);
  return (all || []).map(({ blob, ...m }) => m).sort((a, b) => a.at - b.at);
}
export const deleteClip = (key) => run('readwrite', (s) => s.delete(key));
const getClip = (key) => run('readonly', (s) => s.get(key));

export function sentLog(store = globalThis.localStorage) {
  try { const v = JSON.parse(store.getItem(SENT_KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function logSent(entry, file, store = globalThis.localStorage) {
  try { const log = sentLog(store); log.push({ code: entry.code, name: file, at: entry.at, sentAt: Date.now() }); store.setItem(SENT_KEY, JSON.stringify(log.slice(-2000))); } catch {}
}

/**
 * Uploads every video on the phone to the dev server (home Wi-Fi, paired) and deletes each from the phone
 * once the computer confirms it. onProgress(i, n, entry). Returns { sent, failed, left }.
 */
export async function sendClips(devKey, { onProgress } = {}) {
  const list = await listClips();
  await fetch('/__dev/folder', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dev-Key': devKey }, body: JSON.stringify({ name: 'vbt' }) }).catch(() => {});
  let sent = 0, failed = 0;
  for (let i = 0; i < list.length; i++) {
    const m = list[i]; onProgress?.(i, list.length, m);
    try {
      const full = await getClip(m.key); if (!full?.blob) { failed++; continue; }
      const note = JSON.stringify({ code: m.code, exerciseId: m.exerciseId, recordId: m.recordId, at: m.at, source: m.source });
      const r = await fetch(`/__dev/upload?folder=vbt&name=${encodeURIComponent(m.name)}&analyse=1&note=${encodeURIComponent(note)}`, { method: 'POST', headers: { 'X-Dev-Key': devKey }, body: full.blob });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      logSent(m, d.name || m.name);
      await deleteClip(m.key); sent++;
    } catch { failed++; }
  }
  return { sent, failed, left: (await listClips()).length };
}
