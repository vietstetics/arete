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
  let offset = null, last = -Infinity, lastMedia = -Infinity;
  return {
    reset() { offset = null; last = -Infinity; lastMedia = -Infinity; },
    time(mediaTime, nowMs, { file = false, captureTime } = {}) {
      if (!Number.isFinite(mediaTime) || !Number.isFinite(nowMs) || mediaTime <= lastMedia) return null;
      // Some browsers omit captureTime or report zero. Never jump from a
      // presentation-time origin to capture time part way through a lift.
      const captured = Number.isFinite(captureTime) && captureTime > 0;
      // Anchor the live clock once for motion sensors. Both sources then
      // measure elapsed time from the video, even if capture metadata jitters.
      if (offset === null) offset = file ? 0 : (captured ? captureTime : nowMs) - mediaTime * 1000;
      const t = offset + mediaTime * 1000;
      if (!Number.isFinite(t) || t <= last) return null;
      last = t;
      lastMedia = mediaTime;
      return t;
    },
  };
}

// A playing MediaStream can keep painting while video frame callbacks stop
// or repeat a timestamp. Switch once per stream to polling the player clock.
// A display refresh by itself is never evidence of a new camera frame.
export function watchFrames(video, consume, { file = false, refused = () => {} } = {}) {
  const clock = createFrameClock();
  let active = true, polling = false, callback = null, raf = null;
  let lastGood = performance.now(), lastTime = -Infinity, lastPlayer = -Infinity;
  let decoded = 0;
  const decodedFrames = () => video.getVideoPlaybackQuality?.().totalVideoFrames || 0;
  const ready = () => video.readyState >= 2 && video.videoWidth && video.videoHeight && !video.seeking;
  function request() {
    try { callback = video.requestVideoFrameCallback(next); }
    catch { fallback(); }
  }
  function next(now, md) {
    if (!active || polling) return;
    request();
    if (!ready() || polling) return;
    const t = clock.time(md.mediaTime, now, { file, captureTime: md.captureTime });
    if (t === null) { refused(); return; }
    lastTime = t;
    lastGood = performance.now();
    lastPlayer = video.currentTime;
    decoded = decodedFrames();
    consume(t, md.captureTime > 0 ? md.captureTime : now);
  }
  function fallback() {
    polling = true;
    if (callback != null) video.cancelVideoFrameCallback?.(callback);
    callback = null;
    // The player and callback clocks may have different origins.
    clock.reset();
  }
  function poll(now) {
    if (!active) return;
    raf = requestAnimationFrame(poll);
    if (!ready() || video.paused || video.ended) return;
    const media = video.currentTime;
    if (!(media > lastPlayer)) return;
    const count = decodedFrames();
    if (count && count === decoded) return;
    if (!polling) {
      // If decoded frames are advancing while callbacks have stopped, recover
      // before a quick concentric can pass entirely between observations.
      const timeout = count > decoded ? 100 : 350;
      if (now - lastGood < timeout) return;
      fallback();
    }
    decoded = count;
    lastPlayer = media;
    const t = clock.time(media, now, { file });
    if (t === null || t <= lastTime) return;
    lastTime = t;
    consume(t, null);
  }
  if (typeof video.requestVideoFrameCallback === 'function') request();
  else fallback();
  raf = requestAnimationFrame(poll);
  return () => {
    active = false;
    cancelAnimationFrame(raf);
    if (callback != null) video.cancelVideoFrameCallback?.(callback);
  };
}
