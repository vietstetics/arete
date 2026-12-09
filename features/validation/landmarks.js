// Every pose frame of a lab recording, kept so the set can be replayed later through newer tracking code.
// The format is the one scripts/extract-poses.mjs writes for real clips (arete-landmarks/1), so one replay
// path serves both: { format, vw, vh, clock, frames: [{ t, ms, poses: [{ lm: [[x,y,z,vis]], w: [[x,y,z]] }],
// hands: [{ lm: [[x,y,z]] }] }] }. t is seconds of video time (0 = the recording's first frame), so a full
// video replay can seek to the same instants. ms = how long the pose model took on that frame.
// Works in browsers and Node 18+ (CompressionStream, crypto.subtle).

export const LANDMARK_FORMAT = 'arete-landmarks/1';
const r4 = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : null);

export function createLandmarkRecorder({ maxSecs = 900 } = {}) {
  let frames = [], offset = 0, size = null;
  return {
    /** Page-clock seconds that equal video second 0 (the moment recording started). */
    setOffset(o) { offset = Number.isFinite(o) ? o : 0; },
    get offset() { return offset; },
    /** One frame: page-clock time, MediaPipe poses ({x,y,z,visibility}[] each), world poses, hand landmarks. */
    record(t, poses = [], worlds = [], hands = null, { inferMs = null, vw = null, vh = null } = {}) {
      if (vw && vh) size = [vw, vh];
      const vt = t - offset;
      if (!Number.isFinite(vt)) return;
      if (frames.length && vt - frames[0].t > maxSecs) return;
      frames.push({
        t: r4(vt), ...(Number.isFinite(inferMs) ? { ms: Math.round(inferMs * 10) / 10 } : {}),
        poses: (poses || []).map((p, i) => ({
          lm: (p || []).map((q) => [r4(q.x), r4(q.y), r4(q.z), r4(q.visibility ?? 0)]),
          w: ((worlds || [])[i] || []).map((q) => [r4(q.x), r4(q.y), r4(q.z)]),
        })),
        hands: (hands || []).map((h) => ({ lm: (h || []).map((q) => [r4(q.x), r4(q.y), r4(q.z ?? 0)]) })),
      });
    },
    get count() { return frames.length; },
    data(meta = {}) { return { format: LANDMARK_FORMAT, clock: 'video-seconds', vw: size ? size[0] : null, vh: size ? size[1] : null, ...meta, frames }; },
    reset() { frames = []; },
  };
}

/** Frame timing from the stored times: effective fps, dropped frames (gaps over 1.5× the usual), duplicates. */
export function frameTiming(frames) {
  const ts = frames.map((f) => f.t).filter(Number.isFinite);
  if (ts.length < 2) return { frames: ts.length, duration: 0, fps: null, medianDt: null, dropped: 0, duplicates: 0, maxGap: null };
  const dts = ts.slice(1).map((t, i) => t - ts[i]);
  const pos = dts.filter((d) => d > 0).sort((a, b) => a - b);
  const med = pos.length ? pos[pos.length >> 1] : null;
  let dropped = 0, duplicates = 0;
  for (const d of dts) { if (!(d > 0)) duplicates++; else if (med && d > 1.5 * med) dropped += Math.round(d / med) - 1; }
  const duration = ts[ts.length - 1] - ts[0];
  const ms = frames.map((f) => f.ms).filter(Number.isFinite).sort((a, b) => a - b);
  return { frames: ts.length, duration, fps: duration > 0 ? (ts.length - 1) / duration : null, medianDt: med, dropped, duplicates, maxGap: Math.max(...dts),
    inferMs: ms.length ? { median: ms[ms.length >> 1], p95: ms[Math.min(ms.length - 1, Math.floor(0.95 * ms.length))] } : null };
}

async function pump(stream) { return new Uint8Array(await new Response(stream).arrayBuffer()); }
/** JSON → gzip bytes. */
export async function gzipJson(obj) {
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  return pump(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')));
}
/** gzip bytes → JSON. */
export async function gunzipJson(bytes) {
  const out = await pump(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')));
  return JSON.parse(new TextDecoder().decode(out));
}
/** Lowercase hex SHA-256 of bytes (Uint8Array, ArrayBuffer or Blob). */
export async function sha256Hex(data) {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data instanceof Uint8Array ? data : new Uint8Array(data);
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
