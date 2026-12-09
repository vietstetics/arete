// The phone's local copy of lab recordings (IndexedDB "arete-lab"): each set's package and its files
// (gzip pose points, gzip bar trace, the original video) wait here until they are sent, so a weak gym
// signal never loses a recording. Browser only.

const DB = 'arete-lab', VERSION = 1;
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((ok, bad) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('packages')) d.createObjectStore('packages', { keyPath: 'id' }); if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
  });
  return dbp;
}
async function run(store, mode, fn) {
  const d = await open();
  return new Promise((ok, bad) => { const tx = d.transaction(store, mode); const s = tx.objectStore(store); const req = fn(s); tx.oncomplete = () => ok(req && 'result' in req ? req.result : undefined); tx.onerror = () => bad(tx.error); tx.onabort = () => bad(tx.error); });
}
export const savePackage = (pkg) => run('packages', 'readwrite', (s) => s.put({ ...pkg, updatedAt: Date.now() }));
export const getPackage = (id) => run('packages', 'readonly', (s) => s.get(id));
export const listPackages = async () => ((await run('packages', 'readonly', (s) => s.getAll())) || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
export const putBlob = (id, kind, blob) => run('blobs', 'readwrite', (s) => s.put(blob, `${id}:${kind}`));
export const getBlob = (id, kind) => run('blobs', 'readonly', (s) => s.get(`${id}:${kind}`));
export async function deletePackage(id) {
  await run('blobs', 'readwrite', (s) => { for (const k of ['landmarks', 'trace', 'video', 'refvideo']) s.delete(`${id}:${k}`); });
  await run('packages', 'readwrite', (s) => s.delete(id));
}
/** Frees the phone's copy of a video once the laptop has it (the package keeps its checksum). */
export const dropBlob = (id, kind) => run('blobs', 'readwrite', (s) => s.delete(`${id}:${kind}`));
/** Rough storage use, to warn before the phone fills up. */
export async function storageEstimate() { try { return await navigator.storage.estimate(); } catch { return null; } }
