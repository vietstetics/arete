import { medianEuro } from './repEngine.js';
import { assessView, viewSamples } from './cameraView.js';
import { REP_TAIL_MAX_SECS } from './velocity.js';

// Even with a square-on tripod, an incline press can travel up the
// image. Before the first rep, let visible arm extension resolve an
// ambiguous palm-mode decision. A flat depth estimate is insufficient.
export function visiblePressTravel(channel, t) {
  const { side, m } = channel;
  const f = m?.f;
  if (!f?.three || f.vis[side] < 0.5) return false;
  const arm = f['armLen' + side], reach = f['reach' + side];
  const [x, y, z] = f['wristRel' + side];
  const base = channel.pressStart;
  if (!base || reach < base.reach || t - base.t > 2) {
    channel.pressStart = { t, x, y, reach };
    return false;
  }
  return reach - base.reach >= 0.10 && Math.abs(z) > arm * 0.1 &&
    Math.hypot(x - base.x, y - base.y) > arm * 0.05;
}

// Work in the camera's coordinates. Rolling the phone rotates x,y together.
// Keep only measurements of the arm that supplied this rep.
export function pressSample(m, side) {
  if (!m.ok || !m.f?.three || m.src !== 'primary' || !m.world) return null;
  const i = side === 'L' ? 11 : 12;
  const joints = [i, i + 2, i + 4];
  const image = joints.map(j => m.lm[j]);
  if (!image.every(p => p && (p.visibility ?? 1) >= 0.5 && p.x > 0 && p.x < 1 && p.y > 0 && p.y < 1)) return null;
  const [s, e, w] = joints.map(j => m.world[j]);
  const segment = (a, b) => [(a.x - b.x) ** 2 + (a.y - b.y) ** 2, (a.z - b.z) ** 2];
  const upper = segment(s, e), fore = segment(e, w), reach = segment(s, w);
  const { aspect, size } = m.f.framing;
  const x = (image[2].x - image[0].x) * aspect / size;
  const y = (image[2].y - image[0].y) / size;
  if (![x, y, ...upper, ...fore, ...reach].every(Number.isFinite)) return null;
  return { upper, fore, reach, x, y, dx: w.x - s.x, dy: w.y - s.y };
}

const length = ([xy, z], k) => Math.sqrt(xy + k * z);
const mean = values => values.reduce((sum, v) => sum + v, 0) / values.length;

// A rigid segment satisfies xy² + k z² = length². Fit one depth scale
// across both bones, allowing different upper-arm and forearm lengths.
// A nearly static arm or inconsistent depth cannot identify that scale.
function depthFit(points) {
  if (points.length < 8) return 1;
  let xx = 0, zz = 0, xz = 0;
  for (const key of ['upper', 'fore']) {
    const x = mean(points.map(p => p[key][0])), z = mean(points.map(p => p[key][1]));
    for (const p of points) {
      const a = p[key][0] - x, b = p[key][1] - z;
      xx += a * a;
      zz += b * b;
      xz += a * b;
    }
  }
  const k = -xz / zz;
  // Require complementary changes in the two projections, well above
  // millimetre-scale noise. Leave the original reach untouched otherwise.
  if (!(k > 1.1 && k <= 9 && xz * xz >= 0.98 * xx * zz && xx / points.length > 1e-5)) return 1;
  return k;
}

// Fit on exactly the same observed stroke for both speed and quality.
function strokeDepth(trace, rep) {
  const stroke = trace.filter(q => q.t >= rep.startT && q.t <= rep.topT);
  if (stroke.some(q => !q.press)) return 1;
  return depthFit(stroke.map(q => q.press));
}

// Only reconstruct the speed path. Never change the signal used to count
// reps, nor infer a position for a frame without an observed joint.
export function pressTrace(trace, rep) {
  const k = strokeDepth(trace, rep);
  if (k === 1) return trace;
  const samples = trace.filter(q => q.t >= rep.startT - 1 && q.t <= rep.topT + REP_TAIL_MAX_SECS);
  const filter = medianEuro({ minCutoff: 1.2, beta: 0.04 });
  return samples.map(q => {
    const p = q.press;
    if (!p) return { ...q, y: NaN, pressDepthSquared: k };
    const reach = length(p.reach, k) / (length(p.upper, k) + length(p.fore, k));
    return { ...q, y: -filter.filter(100 - 100 * reach, q.t) / 100, pressDepthSquared: k };
  });
}

// Shoulder width is a poor proxy for the path of inclined or converging
// handles. Check whether the working wrist actually moves across the image
// in the same direction as the 3D pose, relative to the shoulder.
export function pressView(trace, start, end, view, minimum, rep) {
  const samples = viewSamples(trace, start, end);
  if (samples.some(q => q.cropped)) return { ...view, ok: false, reason: 'cropped' };
  if (view.ok || view.reason !== 'angle') return view;
  const points = samples.map(q => q.press).filter(Boolean);
  if (!points.length) return view;
  const seen = assessView(samples.map(q => ({ t: q.t, view: q.press ? 1 : NaN })), start, end, 1);
  const advice = 'at 45° or side-on, with your shoulder, elbow and wrist visible';
  if (points.length < 5 || !seen.ok || seen.coverage < 0.8) return { ...view, ok: false, reason: 'missing', advice };
  const n = Math.max(1, Math.floor(points.length / 5));
  const change = key => mean(points.slice(-n).map(p => p[key])) - mean(points.slice(0, n).map(p => p[key]));
  const x = change('x'), y = change('y'), dx = change('dx'), dy = change('dy');
  const travel = Math.hypot(x, y), projected = Math.hypot(dx, dy);
  const agreement = (x * dx + y * dy) / (travel * projected);
  const arm = mean(points.map(p => length(p.upper, 1) + length(p.fore, 1)));
  if (!(travel >= 0.06 && projected >= 0.05 * arm && agreement >= 0.8)) {
    return { ...view, ok: false, reason: 'angle', advice };
  }
  // A few flickering shoulder estimates can fail both adjacent frame
  // intervals. Confirm the median with motion evidence before accepting it.
  if (view.score >= minimum) return { ...view, ok: true, reason: null };
  // The oblique view must also have stable limb lengths throughout the
  // stroke. Foreshortening that cannot be resolved stays flagged.
  const k = rep ? strokeDepth(trace, rep) : 1;
  for (const key of ['upper', 'fore']) {
    const lengths = points.map(p => length(p[key], k)).sort((a, b) => a - b);
    const tenth = Math.floor(lengths.length / 10);
    if (!(lengths[tenth] > 0) || lengths.at(-1 - tenth) > 1.2 * lengths[tenth]) {
      return { ...view, reason: 'unstable', advice };
    }
  }
  return { ok: true, score: Math.min(agreement, seen.coverage), reason: null, advice, coverage: seen.coverage };
}
