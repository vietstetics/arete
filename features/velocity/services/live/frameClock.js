// Uniform *seek* times for a paused upload. A 30 Hz analysis grid is not
// evidence the camera recorded 30 distinct frames per second.
export function fileGrid(duration, fps = 30) {
  if (!(Number.isFinite(duration) && duration > 0 && Number.isFinite(fps) && fps > 0)) throw new RangeError('Invalid video duration or sampling rate');
  const step = 1 / fps;
  const count = Math.max(1, Math.ceil(duration * fps - 0.5 - 1e-9));
  const time = (i) => duration < step ? duration / 2 : (i + 0.5) * step;
  return { count, time };
}

// Use the video's own frame clock, never the time inference happened to run.
// For live capture, offset mediaTime once into the motion sensor clock.
export function createFrameClock() {
  let offset = null, last = -Infinity, lastMedia = -Infinity, useCapture = false;
  return {
    reset() { offset = null; last = -Infinity; lastMedia = -Infinity; useCapture = false; },
    time(mediaTime, nowMs, { file = false, captureTime } = {}) {
      if (!Number.isFinite(mediaTime) || !Number.isFinite(nowMs) || mediaTime <= lastMedia) return null;
      // Some browsers omit captureTime or report zero. Never jump from a
      // presentation-time origin to capture time part way through a lift.
      const captured = Number.isFinite(captureTime) && captureTime > 0;
      if (offset === null) {
        useCapture = captured;
        offset = (captured ? captureTime : nowMs) - mediaTime * 1000;
      }
      const t = file ? mediaTime * 1000 : useCapture && captured && captureTime > last ? captureTime : offset + mediaTime * 1000;
      if (!Number.isFinite(t) || t <= last) return null;
      last = t;
      lastMedia = mediaTime;
      if (!file && useCapture) offset = t - mediaTime * 1000;
      return t;
    },
  };
}
