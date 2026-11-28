// A stick figure in an isometric's position, as pose points in the same layout as MediaPipe's
// (33 points, x and y in pixels). Drawn on the isometric page to show what a position looks like, and
// run through the same analysis as the camera in the demo. Made up, never anyone's measurements.
//
// Side view (facing right): every segment is an absolute direction in degrees on screen, 0 = right
// (forward), 90 = down, -90 = up, 180 = left. torso is hip to shoulder, upper is shoulder to elbow, fore
// is elbow to wrist, thigh hip to knee, shin knee to ankle, foot ankle to toe, neck shoulder to ear.
// Front view (facing the phone, the person's right on the left of the picture): arm is how far the
// working arm is raised out to the side (0 by the side, 90 level, 180 overhead), elbow its inside angle,
// thigh how far the working leg is out to the side (negative: in), seated shortens the thighs (they
// point at the phone). The other arm mirrors the working one unless otherArm is given.

const L = { torso: 300, neck: 70, upper: 165, fore: 150, thigh: 225, shin: 215, foot: 75 };
const R = { nose: 0, ear: 8, shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 };
const Lf = { ear: 7, shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 };

const rad = (d) => (d * Math.PI) / 180;
const step = ([x, y], deg, len) => [x + Math.cos(rad(deg)) * len, y + Math.sin(rad(deg)) * len];

function sidePoints(s) {
  const torso = s.torso ?? -90, neck = s.neck ?? torso;
  const hip = [0, 0], shoulder = step(hip, torso, L.torso), ear = step(shoulder, neck, L.neck);
  const elbow = step(shoulder, s.upper ?? 90, L.upper), wrist = step(elbow, s.fore ?? s.upper ?? 90, L.fore);
  const knee = step(hip, s.thigh ?? 90, L.thigh), ankle = step(knee, s.shin ?? s.thigh ?? 90, L.shin);
  const foot = s.foot ?? 0;
  return {
    [R.nose]: step(step(ear, neck, 15), neck + 90, 35), [R.ear]: ear, [R.shoulder]: shoulder, [R.elbow]: elbow, [R.wrist]: wrist,
    [R.hip]: hip, [R.knee]: knee, [R.ankle]: ankle, [R.toe]: step(ankle, foot, L.foot), [R.heel]: step(step(ankle, foot + 180, 20), foot + 90, 15),
  };
}

function frontPoints(s) {
  const pts = {};
  const side = (J, sign, arm, elbow, thigh) => {
    const shoulder = [sign * 95, -300], hip = [sign * 55, 0];
    // sign -1: the person's right, on the left of the picture. Out to the side is away from the middle.
    const upperDir = sign < 0 ? 90 + arm : 90 - arm;
    const bend = 180 - elbow, foreDir = sign < 0 ? upperDir + bend : upperDir - bend;
    const el = step(shoulder, upperDir, L.upper);
    const thighDir = sign < 0 ? 90 + thigh : 90 - thigh;
    const knee = step(hip, thighDir, L.thigh * (s.seated ? 0.45 : 1));
    const ankle = step(knee, s.seated ? 90 : thighDir, L.shin);
    Object.assign(pts, {
      [J.ear]: [sign * 30, -390], [J.shoulder]: shoulder, [J.elbow]: el, [J.wrist]: step(el, foreDir, L.fore),
      [J.hip]: hip, [J.knee]: knee, [J.ankle]: ankle, [J.heel]: [ankle[0], ankle[1] + 8], [J.toe]: [ankle[0] + sign * 10, ankle[1] + 25],
    });
  };
  side(R, -1, s.arm ?? 10, s.elbow ?? 175, s.thigh ?? 4);
  const o = s.otherArm ?? { arm: s.arm ?? 10, elbow: s.elbow ?? 175 };
  side(Lf, 1, o.arm, o.elbow, s.otherThigh ?? (s.seated ? (s.thigh ?? 4) : 4));
  pts[R.nose] = [0, -395];
  return pts;
}

/**
 * The figure's 33 pose points, fitted into a w × h picture (the figure takes about 70% of it).
 * Points the figure doesn't have are kept, nearly invisible, as the pose model leaves them.
 */
export function isoFigure(spec = {}, { w = 720, h = 1280, fill = 0.7 } = {}) {
  const raw = spec.view === 'front' ? frontPoints(spec) : sidePoints(spec);
  const xs = Object.values(raw).map((p) => p[0]), ys = Object.values(raw).map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys) - 40, maxY = Math.max(...ys);
  const k = Math.min((w * fill) / Math.max(1, maxX - minX), (h * fill) / Math.max(1, maxY - minY));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0.05 }));
  // Front view: the far side (the person's left) a touch less clear, so the working side is the one read.
  const far = spec.view === 'front' ? new Set(Object.values(Lf)) : new Set();
  for (const [i, [x, y]] of Object.entries(raw)) pose[i] = { x: w / 2 + (x - cx) * k, y: h / 2 + (y - cy) * k, visibility: far.has(+i) ? 0.9 : 0.95 };
  return pose;
}

/** The bones drawn between pose points (both sides; a bone is drawn only when both ends are in view). */
export const BONES = [
  [11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [27, 29], [28, 30], [29, 31], [30, 32],
];
