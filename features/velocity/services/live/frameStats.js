// The frame timing of one set as the camera delivered it, on the video's own clock (never the time the model
// happened to finish): frames analysed per second, frames dropped (gaps over 1.5× the usual interval, as the
// Validation Lab counts them: features/validation/landmarks.js frameTiming), frames refused as repeats or out
// of order, the longest gap, how even the intervals were, the pose model's time per frame and, live, how far
// behind the camera the analysis ran. Shown in curl-lab ?diag, saved with each set (record.timing) and used by
// the measurement quality check (measurementQuality.js). Times in seconds; model and lag times in ms.
import { frameTiming } from '../../../validation/landmarks.js';

const pct = (xs, q) => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const r = (v, k = 3) => (Number.isFinite(v) ? Math.round(v * 10 ** k) / 10 ** k : null);

export function createFrameStats({ keepSecs = 900 } = {}) {
  let frames = [], refused = 0, lags = [], cached = null;
  // A threshold crossing is interpolated *between* camera frames. Include
  // both frames that established each crossing. A saved record rounds the
  // times to milliseconds, so match that rounding at exact frame edges.
  function timingIn(t0, t1, observations) {
    if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return { fps: null, gap: null, frames: 0 };
    const eps = 0.000501;
    let lo = 0, hi = frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].t <= t0 + eps) lo = mid + 1;
      else hi = mid;
    }
    const start = Math.max(0, lo - 1);
    const first = frames[start]?.t;
    if (first == null || first > t1 || frames.at(-1).t < t0) return { fps: 0, gap: t1 - t0, frames: 0 };
    let end = start, gap = Math.max(0, first - t0);
    while (end + 1 < frames.length && frames[end].t < t1 - eps) {
      gap = Math.max(gap, frames[end + 1].t - frames[end].t);
      end++;
    }
    const last = frames[end].t;
    // Pose inference can finish without finding the tracked joint. Restrict
    // the evidence to the positions actually used by the movement curve.
    const count = Math.min(end - start + 1, observations?.sampleCount ?? Infinity);
    gap = Math.max(gap, t1 - last, observations?.sampleGap ?? 0);
    const covered = first <= t0 + eps && last >= t1 - eps;
    const fps = covered && count >= 3 && last > first ? r((count - 1) / (last - first), 1) : 0;
    return { fps, gap, frames: count, duration: t1 - t0 };
  }
  return {
    /** One analysed frame: its video time (s), the pose model's time for it (ms), how far behind the camera it ran (ms). */
    frame(t, { inferMs = null, lagMs = null } = {}) {
      if (!Number.isFinite(t)) return;
      cached = null;
      if (frames.length && t <= frames.at(-1).t) { refused++; return; }
      frames.push(Number.isFinite(inferMs) ? { t, ms: inferMs } : { t });
      if (Number.isFinite(lagMs) && lagMs >= 0) { lags.push(lagMs); if (lags.length > 5000) lags.shift(); }
      while (frames.length > 1 && t - frames[0].t > keepSecs) frames.shift();
    },
    /** A frame the clock refused: a repeat of the last one, or earlier than it. */
    refuse() { refused++; cached = null; },
    timingIn,
    maxGapIn(t0, t1) { return timingIn(t0, t1).gap; },
    get frames() { return frames.length; },
    // Set-wide FPS can stay high even if inference stalls during a single lift.
    fpsIn(t0, t1) { return timingIn(t0, t1).fps; },
    /** The last `secs` only, cheap enough for a live readout: frames per second, the pose model's time (median), the longest gap. */
    recent(secs = 2) {
      const n = frames.length;
      if (n < 2) return { fps: null, inferMs: null, maxGap: null, refused, lagMs: lags.length ? lags[lags.length - 1] : null };
      const tEnd = frames[n - 1].t, ms = [];
      let i = n - 1, gap = 0;
      for (; i > 0 && tEnd - frames[i - 1].t <= secs; i--) { gap = Math.max(gap, frames[i].t - frames[i - 1].t); if (Number.isFinite(frames[i].ms)) ms.push(frames[i].ms); }
      const span = tEnd - frames[i].t;
      return { fps: span > 0 ? r((n - 1 - i) / span, 1) : null, inferMs: ms.length ? r(pct(ms, 0.5), 1) : null, maxGap: r(gap), refused, lagMs: lags.length ? r(lags[lags.length - 1], 1) : null };
    },
    summary() {
      // The panel, rep list and saved record query the same stats per rep.
      // Sort the frame intervals only once per update.
      if (cached) return { ...cached };
      const s = frameTiming(frames);
      const dts = [];
      for (let i = 1; i < frames.length; i++) { const d = frames[i].t - frames[i - 1].t; if (d > 0) dts.push(d); }
      const mean = dts.length ? dts.reduce((a, b) => a + b, 0) / dts.length : 0;
      const sd = dts.length > 1 ? Math.sqrt(dts.reduce((a, b) => a + (b - mean) ** 2, 0) / (dts.length - 1)) : 0;
      const seen = s.frames + refused;
      cached = {
        frames: s.frames, duration: r(s.duration), fps: r(s.fps, 2), medianDt: r(s.medianDt, 4), dropped: s.dropped,
        refused, refusedShare: seen ? r(refused / seen, 4) : 0, maxGap: Number.isFinite(s.maxGap) ? r(s.maxGap) : null,
        intervalCv: mean > 0 ? r(sd / mean, 3) : null,
        inferMs: s.inferMs ? { median: r(s.inferMs.median, 1), p95: r(s.inferMs.p95, 1) } : null,
        lagMs: lags.length ? { median: r(pct(lags, 0.5), 1), p95: r(pct(lags, 0.95), 1) } : null,
      };
      return { ...cached };
    },
    reset() { frames = []; refused = 0; lags = []; cached = null; },
  };
}
