// Conservative quality screens, not calibration or a reconstruction of camera pose.
// Weight by elapsed time so a burst of frames cannot hide a poorly seen turnaround.
export function viewSamples(trace, start, end) {
  // The velocity threshold crossings are interpolated between frames. Include
  // the bracketing frames and credit only time inside the measured interval.
  return trace.filter((q,i) => (q.t >= start || trace[i+1]?.t > start) &&
    (q.t <= end || trace[i-1]?.t < end));
}

export function assessView(trace, start, end, minimum, advice) {
  const samples = viewSamples(trace, start, end);
  const finite = samples.filter(q => Number.isFinite(q.view));
  const scores = finite.map(q => q.view).sort((a,b) => a-b);
  const score = scores.length ? scores[(scores.length-1) >> 1] : null;
  let seen = 0, good = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i-1], b = samples[i], dt = b.t - a.t;
    // No evidence about the view across a camera stall.
    if (dt <= 0 || dt > 0.25 || !Number.isFinite(a.view) || !Number.isFinite(b.view)) continue;
    const overlap = Math.min(b.t,end) - Math.max(a.t,start);
    if (overlap <= 0) continue;
    seen += overlap;
    if (Math.min(a.view,b.view) >= minimum) good += overlap;
  }
  const duration = end - start;
  const coverage = duration > 0 ? Math.min(1,seen / duration) : 0;
  const reason = scores.length < 3 || coverage < 0.7 ? 'missing'
    : score < minimum || good < 0.8 * seen ? 'angle' : null;
  return { score, ok: !reason, reason, advice, coverage };
}

// Coarse framing buckets separate materially different setups in history.
// Image fractions make this invariant to resolution. No coordinates are saved.
export function framingKey(samples) {
  const frames = samples.filter(f => f && [f.x,f.y,f.size,f.aspect,f.width,f.tilt].every(Number.isFinite));
  if (!frames.length) return null;
  const bin = (key, step) => {
    const values = frames.map(f => f[key]).sort((a,b) => a-b);
    return Math.round(values[(values.length-1) >> 1] / step);
  };
  return 'frame1-' + [bin('aspect',0.1),bin('size',0.1),bin('x',0.25),bin('y',0.25),
    bin('width',0.2),bin('tilt',15)].join('.');
}
