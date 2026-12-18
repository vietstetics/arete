// Body measurements for one frame that mean the same thing from any camera angle, used to follow
// each lift (liftTrackers.js). All of them come from the pose model's 3D joints (world landmarks,
// metres) measured in the lifter's own frame, so a chest press filmed from the front reads the same
// as one filmed side-on, and nothing depends on how tall, strong or fast anyone is: lengths are in
// the lifter's own segment lengths, angles in degrees.
//
// Landmarks: 0 nose, 11/12 shoulders, 13/14 elbows, 15/16 wrists, 23/24 hips, 25/26 knees,
// 27/28 ankles, 29/30 heels, 31/32 toes. L = the lifter's left, R = right.

const DEG = 180 / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : null; };
const mid = (a, b) => mul(add(a, b), 0.5);
const dist = (a, b) => len(sub(a, b));
const angleAt = (a, b, c) => { const u = unit(sub(a, b)), v = unit(sub(c, b)); return u && v ? Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * DEG : NaN; };

const SIDES = {
  L: { S: 11, E: 13, W: 15, H: 23, K: 25, A: 27, heel: 29, toe: 31 },
  R: { S: 12, E: 14, W: 16, H: 24, K: 26, A: 28, heel: 30, toe: 32 },
};

/** The lifter among the poses found in a frame: the biggest torso, preferring the one near last frame's. */
export function pickLifter(poses, prev = null, { vw = 1, vh = 1 } = {}) {
  if (!poses || !poses.length) return null;
  // Size = torso length + shoulder width in the picture, whatever the posture (someone reclined in a
  // machine is as big as someone standing behind them at the same distance).
  const size = (p) => Math.hypot(((p.lm[11].x + p.lm[12].x) - (p.lm[23].x + p.lm[24].x)) / 2 * vw, ((p.lm[11].y + p.lm[12].y) - (p.lm[23].y + p.lm[24].y)) / 2 * vh) + Math.hypot((p.lm[11].x - p.lm[12].x) * vw, (p.lm[11].y - p.lm[12].y) * vh);
  const centre = (p) => [((p.lm[11].x + p.lm[12].x + p.lm[23].x + p.lm[24].x) / 4) * vw, ((p.lm[11].y + p.lm[12].y + p.lm[23].y + p.lm[24].y) / 4) * vh];
  let best = null, bestScore = -Infinity;
  for (const p of poses) {
    let score = size(p);
    if (prev) { const [a, b] = centre(p), [c, d] = centre(prev); score -= 0.5 * Math.hypot(a - c, b - d); }
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}

/**
 * Measurements for one frame. pose: 33 landmarks {x, y, z, visibility} (picture, 0–1);
 * world: 33 {x, y, z} in metres, or null (then only the 2D measures are filled).
 * Returns null when the torso isn't seen; any single measure is NaN when its joints aren't.
 *   elbowL/R   elbow angle (180 = straight)
 *   kneeL/R    knee angle;  hipL/R  shoulder–hip–knee angle
 *   ankleL/R   knee–ankle–toe angle (grows as the heel rises: calf raise)
 *   elevL/R    upper arm raised from the side of the body (0 down, 90 level, 180 overhead)
 *   reachL/R   shoulder→wrist ÷ arm length (1 = arm straight out from the shoulder)
 *   handUpL/R  wrist above the shoulder along the torso, in upper-arm lengths
 *   handFwdL/R wrist in front of the shoulder (chest direction), in upper-arm lengths
 *   handGap    distance between the wrists ÷ shoulder width
 *   elbowGap   distance between the elbows ÷ shoulder width
 *   kneeGap    distance between the knees ÷ hip width
 *   handDist / kneeDist / shoulderW / hipW  the same distances in metres (3D), for a width held steady
 *              over time (liftTrackers `slow`): a body's width doesn't change, its reading jitters
 *   thighAngle angle between the two thighs (hip→knee), degrees: grows as the knees open (hip abduction)
 *   hipAnkleL/R hip→ankle distance ÷ leg length (thigh + shin): 1 = standing straight (squats, leg press)
 *   shAnkleL/R shoulder→ankle distance ÷ leg length: the shoulders' travel away from fixed feet (hack squat)
 *   hipSagL/R  how far the hip sits off the shoulder→knee line, in torso lengths (0 = straight: hip thrust lockout)
 *   hipVis     { L, R } how clearly shoulder, hip and knee are seen (hip-hinge lifts)
 *   hipsVis    { L, R } how clearly each hip is seen (the body's height: pull-ups)
 *   footUpL/R  heel above the toes along the shin direction, in foot lengths
 *   tilt       torso from upright (0 standing, 90 lying)
 *   y2d        mid-shoulder height in the picture, in torso lengths (grows upwards) — whole-body moves
 *   hipY2d     mid-hip height in the picture, in torso lengths (grows upwards)
 *   hipYpx     mid-hip height in the picture, pixels (grows upwards)
 *   shoulderYpx mid-shoulder height in the picture, pixels (grows upwards)
 *   handAbovePx the wrists above the shoulders in the picture, pixels; armPx2d shoulder → elbow → wrist in the
 *              picture, pixels (both sides averaged where seen; a pull-up's rise and its ruler)
 *   wristY2dL/R wrist height in the picture, in torso lengths (grows upwards)
 *   rise2d     shoulders and hips above the toes in the picture, in torso lengths: the whole body
 *              going up on the toes (calf raise), whatever the phone's distance or tilt
 *   palmL/R    the hand's size in the picture ÷ shoulder width (needs `hands` from the hand model).
 *              It grows as the hand comes towards the lens, so a press or row filmed from the front
 *              (where the picture can't see the hand travel) still shows every rep.
 *   facing     how squarely the chest faces the phone or away from it (1 = straight on, 0 = side-on)
 *   sideOn     how squarely the lifter's side faces the phone (1 = side-on, 0 = from in front or behind):
 *              the shoulder line along the line of sight (3D)
 *   across2d   shoulder width ÷ torso length in the picture: about SHOULDER_TORSO (0.76) facing the phone or
 *              facing away, falling towards 0 side-on (the shoulders overlap). From the picture alone, so the
 *              pose model's depth (its weakest part) doesn't come into it
 *   vis        { L, R } how clearly each arm is seen (min of shoulder, elbow, wrist visibility)
 *   visSE      { L, R } how clearly the upper arm is seen (min of shoulder and elbow): lifts that don't use the wrist
 *   visW       { L, R } how clearly the wrist itself is seen (a dumbbell or the hand over it lowers it first)
 *   foreLen    { L, R } elbow → wrist length (3D, metres; pixels without 3D): a wrist the model places from the
 *              forearm when the hand is hidden is only trusted while the forearm keeps its length
 *   elbowUpL/R elbow above the shoulder along the torso, in upper-arm lengths (the elbow's own height: rises and
 *              falls with the hands in a press or pull-down)
 *   handRiseL/R the wrist above the shoulder straight up the picture, and armLenL/R shoulder → elbow → wrist, both
 *              in 3D metres (pixels without 3D); wristRelL/R the wrist from the shoulder ([x, y, z], same units);
 *   up         the torso's up direction ([x, y, z]): which way along a travel line is "lifting" 

 *   legVis     { L, R } the same for each leg (hip, knee, ankle)
 */
export function liftFeatures(pose, world = null, { vw = 1, vh = 1, minVis = 0.3, hands = null } = {}) {
  if (!pose || pose.length < 33) return null;
  const v = (i) => pose[i]?.visibility ?? 1;
  const three = !!(world && world.length >= 33);
  const P = three ? (i) => [world[i].x, world[i].y, world[i].z] : (i) => [pose[i].x * vw, pose[i].y * vh, 0];
  const Q = (i) => [pose[i].x * vw, pose[i].y * vh, 0]; // the picture, pixels
  if (Math.min(v(11), v(12)) < minVis) return null;
  const sh = mid(P(11), P(12)), hp = mid(P(23), P(24));
  const U = unit(sub(sh, hp));
  const Lraw = sub(P(11), P(12));
  const Lx = U && unit(sub(Lraw, mul(U, dot(Lraw, U))));
  if (!U || !Lx) return null;
  const F = cross(Lx, U);
  const shoulderW = dist(P(11), P(12)), hipW = dist(P(23), P(24));
  const torso2d = dist(mid(Q(11), Q(12)), mid(Q(23), Q(24))) || NaN;
  // Moving points relative to the joint they turn about, in that limb's length (for speed):
  // wrist from the shoulder in arm lengths, ankle from the knee in shin lengths, and the shoulder
  // from the wrists in arm lengths (dips: the body moves, the hands don't).
  const out = { three, up: U, vis: {}, visSE: {}, visW: {}, foreLen: {}, legVis: {}, pts: { wrist: {}, ankle: {}, shoulder: {} } };
  for (const s of ['L', 'R']) {
    const j = SIDES[s];
    const S = P(j.S), E = P(j.E), W = P(j.W), H = P(j.H), K = P(j.K), A = P(j.A);
    const upper = dist(S, E), fore = dist(E, W);
    out.vis[s] = Math.min(v(j.S), v(j.E), v(j.W));
    out.visSE[s] = Math.min(v(j.S), v(j.E));
    out.visW[s] = v(j.W);
    out.foreLen[s] = fore;
    if (upper + fore > 0) { out.pts.wrist[s] = mul(sub(W, S), 1 / (upper + fore)); out.pts.shoulder[s] = mul(sub(S, W), 1 / (upper + fore)); }
    const shinLen = dist(K, A);
    if (shinLen > 0) out.pts.ankle[s] = mul(sub(A, K), 1 / shinLen);
    out.legVis[s] = Math.min(v(j.H), v(j.K), v(j.A));
    (out.hipVis ||= {})[s] = Math.min(v(j.S), v(j.H), v(j.K));
    (out.hipsVis ||= {})[s] = v(j.H);
    const thigh = dist(H, K);
    out['hipAnkle' + s] = thigh + shinLen > 0 ? dist(H, A) / (thigh + shinLen) : NaN;
    out['shAnkle' + s] = thigh + shinLen > 0 ? dist(S, A) / (thigh + shinLen) : NaN;
    { const sk = sub(K, S), n2 = dot(sk, sk), tor = dist(S, H); if (n2 > 1e-12 && tor > 0) { const u = Math.max(0, Math.min(1, dot(sub(H, S), sk) / n2)); out['hipSag' + s] = dist(H, add(S, mul(sk, u))) / tor; } else out['hipSag' + s] = NaN; }
    out['elbow' + s] = angleAt(S, E, W);
    out['knee' + s] = angleAt(H, K, A);
    out['hip' + s] = angleAt(S, H, K);
    out['ankle' + s] = angleAt(K, A, P(j.toe));
    const arm = sub(E, S), n = len(arm);
    out['elev' + s] = n > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, -dot(arm, U) / n))) * DEG : NaN;
    out['reach' + s] = upper + fore > 0 ? Math.min(1.05, dist(S, W) / (upper + fore)) : NaN;
    out['handUp' + s] = upper > 0 ? dot(sub(W, S), U) / upper : NaN;
    out['elbowUp' + s] = upper > 0 ? dot(sub(E, S), U) / upper : NaN;
    // The wrist's rise above the shoulder, straight up the picture (not along the torso: a seat leaning back
    // tilts the torso, and hands in front of the chest then read as far below the shoulder), and the arm's
    // length (shoulder → elbow → wrist), in the same units: a press's travel for its speed.
    out['handRise' + s] = S[1] - W[1];
    out['armLen' + s] = upper + fore;
    out['wristRel' + s] = sub(W, S);


    out['handFwd' + s] = upper > 0 ? dot(sub(W, S), F) / upper : NaN;
    const shin = unit(sub(K, A)), foot = dist(P(j.heel), P(j.toe));
    out['footUp' + s] = shin && foot > 0 ? dot(sub(P(j.heel), P(j.toe)), shin) / foot : NaN;
    out['wristY2d' + s] = ((mid(Q(11), Q(12))[1] - Q(j.W)[1]) / torso2d);
  }
  // Hands from the hand model: each belongs to the nearer wrist, and only if it is on that wrist (a
  // hand in the background — someone else's — is never this lifter's).
  const sw2d = dist(Q(11), Q(12));
  out.palmL = NaN; out.palmR = NaN;
  for (const h of hands || []) {
    if (!h || h.length < 18 || !(sw2d > 0)) continue;
    const H = (i) => [h[i].x * vw, h[i].y * vh, 0];
    const c = mul([0, 5, 9, 13, 17].map(H).reduce(add, [0, 0, 0]), 1 / 5);
    const size = [5, 9, 13, 17].reduce((a, i) => a + dist(H(0), H(i)), 0) / 4;
    const dL = dist(c, Q(15)), dR = dist(c, Q(16)), s = dL <= dR ? 'L' : 'R';
    if (Math.min(dL, dR) > 0.6 * sw2d) continue;
    out['palm' + s] = size / sw2d;
  }
  out.handGap = shoulderW > 0 ? dist(P(15), P(16)) / shoulderW : NaN;
  out.elbowGap = shoulderW > 0 ? dist(P(13), P(14)) / shoulderW : NaN;
  out.kneeGap = hipW > 0 ? dist(P(25), P(26)) / hipW : NaN;
  out.handDist = dist(P(15), P(16)); out.kneeDist = dist(P(25), P(26)); out.shoulderW = shoulderW; out.hipW = hipW;
  { const a = unit(sub(P(25), P(23))), b = unit(sub(P(26), P(24))); out.thighAngle = a && b ? Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * DEG : NaN; }
  out.facing = three ? Math.abs(F[2]) : NaN;
  out.sideOn = three ? Math.abs(Lx[2]) : NaN;
  out.tilt = Math.acos(Math.max(-1, Math.min(1, -U[1]))) * DEG;
  out.y2d = -mid(Q(11), Q(12))[1] / torso2d;
  out.hipY2d = -mid(Q(23), Q(24))[1] / torso2d;
  out.hipYpx = -mid(Q(23), Q(24))[1]; // pixels, up = bigger (for a scale fixed over the set)
  out.shoulderYpx = -mid(Q(11), Q(12))[1]; // the same for the shoulders
  // Pull-ups: the hands stay on the bar and the body rises to them, so the rise is read as the wrists' height
  // above the shoulders in the picture (camera shake cancels) against the arm's length in the picture
  // (shoulder → elbow → wrist: the same bent or straight, so a set that starts mid-rep still gets it right).
  { const hv = (i) => pose[i]?.visibility ?? 1, sides = [[11, 13, 15], [12, 14, 16]].filter(([S, E, W]) => Math.min(hv(S), hv(E), hv(W)) >= minVis);
    out.handAbovePx = sides.length ? sides.reduce((acc, [S, , W]) => acc + (Q(S)[1] - Q(W)[1]), 0) / sides.length : NaN;
    out.armPx2d = sides.length ? sides.reduce((acc, [S, E, W]) => acc + dist(Q(S), Q(E)) + dist(Q(E), Q(W)), 0) / sides.length : NaN; }
  // The toes seen (side-on, the far foot is behind the near one: the near one alone is enough).
  const toes = [31, 32].filter((i) => v(i) >= minVis), toeY = toes.reduce((a, i) => a + Q(i)[1], 0) / toes.length;
  out.risePx = toes.length ? toeY - (Q(11)[1] + Q(12)[1] + Q(23)[1] + Q(24)[1]) / 4 : NaN;
  out.rise2d = out.risePx / torso2d;
  out.torso2d = torso2d;
  out.across2d = torso2d > 0 ? sw2d / torso2d : NaN;
  out.framing = {
    x: (pose[11].x + pose[12].x + pose[23].x + pose[24].x) / 4,
    y: (pose[11].y + pose[12].y + pose[23].y + pose[24].y) / 4,
    size: torso2d / vh, aspect: vw / vh, width: out.across2d, tilt: out.tilt,
  };
  // Projected shoulder/torso area, normalised for image size. At a high or low
  // angle the shoulder line can run along the torso even in a pure side view.
  const a = sub(Q(11), Q(12)), b = sub(mid(Q(11), Q(12)), mid(Q(23), Q(24)));
  out.acrossPerp = Math.abs(a[0] * b[1] - a[1] * b[0]) / (torso2d * torso2d);
  return out;
}

/** Cached landmark arrays ([x, y, z, visibility] / [x, y, z]) → the objects the models give. */
export const toPose = (lm) => lm.map((q) => ({ x: q[0], y: q[1], z: q[2], visibility: q[3] }));
export const toWorld = (w) => (w && w.length ? w.map((q) => ({ x: q[0], y: q[1], z: q[2] })) : null);
