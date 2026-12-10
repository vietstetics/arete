// The raw side of a calibration set, kept on the phone in IndexedDB (too big for localStorage over a week
// of sets): the camera page's full set record, its tracking trace and calibration taps, and which kept
// video it came from. Written by the camera page when a set is analysed in calibration mode, read by
// calibrate.html, and sent to the computer (test-videos/vbt/calibration/<recordId>.json) so Claude can
// replay it. Entries are never edited after they're written.

const DB = 'arete-calibration', STORE = 'raw', SENT_KEY = 'arete.calib.rawsent';

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('This browser can’t keep calibration data')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'id' }); };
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

/** entry: { id (the set record's id), record, clipKey, clipT0, page, exerciseId, code, source, at }. */
export async function putRaw(entry) {
  if (!entry?.id) throw new Error('A raw calibration entry needs the set record id');
  try { await navigator.storage?.persist?.(); } catch {}
  await run('readwrite', (s) => s.put({ ...entry, savedAt: Date.now() }));
  return entry;
}
export const getRaw = (id) => run('readonly', (s) => s.get(id)).catch(() => null);
export const listRaw = () => run('readonly', (s) => s.getAll()).then((v) => v || []).catch(() => []);

const sentIds = (store) => { try { const v = JSON.parse(store.getItem(SENT_KEY) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch { return new Set(); } };
/**
 * Sends every raw entry the computer doesn't have yet (dev server, home Wi-Fi). Each is written to its own
 * file there, so nothing already sent is ever overwritten. Returns { sent, failed }.
 */
export async function sendRaw(devKey, { store = globalThis.localStorage } = {}) {
  const have = sentIds(store), list = (await listRaw()).filter((e) => !have.has(e.id));
  let sent = 0, failed = 0;
  for (let i = 0; i < list.length; i += 20) {
    const batch = list.slice(i, i + 20);
    try {
      const r = await fetch('/__dev/calibration-raw', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dev-Key': devKey }, body: JSON.stringify({ entries: batch }) });
      if (!r.ok) throw new Error(String(r.status));
      batch.forEach((e) => have.add(e.id)); sent += batch.length;
      try { store.setItem(SENT_KEY, JSON.stringify([...have].slice(-5000))); } catch {}
    } catch { failed += batch.length; }
  }
  return { sent, failed };
}
