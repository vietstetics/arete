// One sync for the Vitruve run, shared by Speed accuracy (vbt-dashboard.html) and the Dev tools sheet
// (js/devtools.js), so both always show the same thing and either can send everything to the computer.
//
// "Everything" = the set records (codes, traces, taps) and Vitruve comparisons, the body sandbox's tries
// and definitions, and every set video kept on the phone. After any send, both are told to redraw, in this
// tab and any other open tab.

import { listSetRecords } from './record.js';
import { listSessions } from './vbtProgress.js';
import { loadSandbox } from './bodyMotion.js';
import { claudeSees } from './vbtJoin.js';
import { listClips, sendClips } from './clipVault.js';
import { listCalibrationSets } from './calibration.js';
import { sendRaw } from './calibrationRaw.js';

export const VBT_SYNC_EVENT = 'arete:vbt-sync';
const CHANNEL = 'arete-vbt';

/** Tells the dashboard and the Dev tools (this tab and others) that something reached the computer. */
export function announceSync(detail = {}) {
  try { window.dispatchEvent(new CustomEvent(VBT_SYNC_EVENT, { detail })); } catch {}
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage(detail); c.close(); } catch {}
}
/** Calls fn whenever a send happens anywhere. Returns a function that stops listening. */
export function onSync(fn) {
  const local = (e) => fn(e.detail || {});
  window.addEventListener(VBT_SYNC_EVENT, local);
  let ch = null;
  try { ch = new BroadcastChannel(CHANNEL); ch.onmessage = (e) => fn(e.data || {}); } catch {}
  return () => { window.removeEventListener(VBT_SYNC_EVENT, local); try { ch?.close(); } catch {} };
}

/** The dev server's key: kept on the phone, or handed over by the computer on the home Wi-Fi. '' when not reachable. */
export async function devKey(store = globalThis.localStorage) {
  let key = ''; try { key = store.getItem('arete.devkey') || ''; } catch {}
  try {
    const d = await (await fetch('/__dev/ping', { headers: { 'X-Dev-Key': key }, cache: 'no-store' })).json();
    if (!d.paired) return '';
    if (d.key && d.key !== key) { key = d.key; try { store.setItem('arete.devkey', key); } catch {} }
    return key || 'open';
  } catch { return ''; }
}

/** What the computer has (null away from the dev server). */
export async function computerStatus(key) {
  if (!key) return null;
  try { const r = await fetch('/__dev/vbt-status', { headers: { 'X-Dev-Key': key }, cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
}

/** The phone against the computer: { seen (claudeSees), clips, clipsMB, key }. */
export async function vbtSnapshot({ key, store = globalThis.localStorage } = {}) {
  const k = key ?? await devKey(store);
  const [status, clips] = await Promise.all([computerStatus(k), listClips().catch(() => [])]);
  const seen = claudeSees({ records: listSetRecords(store), sandboxTries: loadSandbox(store).tries, status, phoneClips: clips });
  return { key: k, seen, clips, clipsMB: clips.reduce((a, c) => a + (c.size || 0), 0) / 1024 / 1024 };
}

/** The records file the computer keeps (test-videos/vbt/arete-records.json). */
export function recordsPayload(store = globalThis.localStorage) {
  return { exportedAt: new Date().toISOString(), records: listSetRecords(store), sessions: listSessions(store), sandbox: loadSandbox(store), calibrationSets: listCalibrationSets(store) };
}

/**
 * Sends everything on this phone to the computer: records, sandbox, then videos (each deleted from the
 * phone once the computer has it). A phone with nothing of a kind never overwrites what the computer has.
 * onProgress(text). Returns { records, sandboxTries, sent, failed, left, problems[] }.
 */
export async function syncAll(key, { onProgress, store = globalThis.localStorage } = {}) {
  const out = { records: null, calibrationSets: null, sandboxTries: null, sent: 0, failed: 0, left: 0, problems: [] };
  const post = (route, body) => fetch(`/__dev/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Dev-Key': key }, body: JSON.stringify(body) });

  const payload = recordsPayload(store);
  if (payload.records.length || payload.sessions.length || payload.calibrationSets.length) {
    onProgress?.('Sending set records…');
    try { const r = await post('vbt-records', payload); if (!r.ok) throw new Error(); out.records = (await r.json()).records; out.calibrationSets = payload.calibrationSets.length; }
    catch { out.problems.push('Set records didn’t reach the computer'); }
  }
  // Each calibration set's raw record and trace (one file per set on the computer; only the new ones are sent).
  onProgress?.('Sending calibration traces…');
  const raw = await sendRaw(key, { store }).catch(() => ({ sent: 0, failed: 1 }));
  if (raw.failed) out.problems.push(`${raw.failed} calibration trace${raw.failed === 1 ? '' : 's'} didn’t reach the computer`);
  const sbx = loadSandbox(store);
  if (sbx.tries.length || Object.keys(sbx.definitions || {}).length) {
    onProgress?.('Sending body sandbox…');
    try { const r = await post('sandbox', { exportedAt: new Date().toISOString(), ...sbx }); if (!r.ok) throw new Error(); out.sandboxTries = sbx.tries.length; }
    catch { out.problems.push('Body sandbox didn’t reach the computer'); }
  }
  const v = await sendClips(key, { onProgress: (i, n, c) => onProgress?.(`Sending video ${i + 1} of ${n}: ${c.code || 'no code'}…`) });
  Object.assign(out, { sent: v.sent, failed: v.failed, left: v.left });
  announceSync(out);
  return out;
}

/** One line saying what a sync did. */
export function syncText(r) {
  const bits = [];
  if (r.records != null) bits.push(`${r.records} set records`);
  if (r.calibrationSets) bits.push(`${r.calibrationSets} calibration sets`);
  if (r.sandboxTries != null) bits.push(`${r.sandboxTries} sandbox tries`);
  bits.push(`${r.sent} video${r.sent === 1 ? '' : 's'}`);
  let t = `On the computer: ${bits.join(', ')}.`;
  if (r.failed) t += ` ${r.failed} video${r.failed === 1 ? '' : 's'} failed: send again.`;
  if (r.problems.length) t += ` ${r.problems.join('. ')}.`;
  if (!r.failed && !r.problems.length) t += r.left ? ` ${r.left} still on the phone.` : ' Nothing left on the phone.';
  return t;
}
