// One tracker per lift, defined by the movement itself: which joint action does the work and which
// way it goes during the lift. Built on liftFeatures.js, so every signal is measured in the lifter's
// own frame (any camera angle where the joints can be seen) and in their own segment lengths.
//
// Nothing here is a norm: no speeds, depths or tempos anyone should hit. Rep 1 sets each person's
// standard (repEngine.js), and the thresholds below only say how big a movement has to be before it
// can be a rep at all, in degrees or body proportions, so camera jitter never counts.
//
// Each lift's value falls during the lifting (concentric) part, which is what createRepCounter
// expects (it was built on the curl's elbow angle). `fmt` turns it back into what people read.

import { liftFeatures } from './liftFeatures.js';
import { oneEuro } from './repEngine.js';

const sided = (k) => (f, s) => f[k + s];
const inv = (k) => (f, s) => 180 - f[k + s];
const deg = (v) => `${Math.round(v)}°`;
const fromInv = (v) => `${Math.round(180 - v)}°`;

/**
 * value(f, side) → number (falls as you lift); arms/legs: which landmarks must be seen;
 * both: true = both sides move together (averaged when both are seen, which halves the noise);
 * minRange / hysteresis: smallest movement that can be a rep, and how far past a turn it must go
 * (in the value's units); muscles: what does the work (the muscle action shown to people);
 * end: the point whose speed is measured (wrist, ankle, heel, shoulder).
 * Speed: the moving point's travel follows from the value itself (already smoothed, and checked on
 * real footage): per × change in value = travel in a body unit, and unit = that body unit as a share of
 * height (× the lifter's height = metres). An angle × the lever it turns (forearm for an elbow lift,
 * shin for a knee lift, upper arm for a dip) is the arc the point travels; reach × arm length, hand
 * height × upper arm, hand gap × half the shoulder width and body rise × torso are distances. Segment
 * shares are adult averages (the same the rest of the app uses): an estimate until checked against a
 * velocity device. travel(f), when given, is measured directly instead (a dip: how far the shoulders
 * rise above the hands along the torso, in upper arms), smoothed the same way.
 * slow: a body width the value is measured in (3D, metres), taken as its running median over SLOW_SECS
 * rather than frame by frame: the width can't change during a set, but a small width read every frame
 * puts its jitter into every reading (a gap between the knees ÷ hip width jumped by more than a rep at
 * 15 fps). 3D, so the phone's distance doesn't move it (a width in the picture would: see pull-up). Not
 * for the fly: the shoulders come forward and closer as the hands meet, so its width does change.
 */
// plane: where the measured point travels, relative to the body, which says where the phone can stand for
// speed (VIEW below). 'sagittal': forwards / up and down beside the body (curl, press, knee and hip lifts):
// the phone must see the lifter's side. 'frontal': out to the sides or across the front (lateral raise, fly,
// hip machines, shoulder press and pull-down with the elbows out): the phone must see the front or back.
// 'vertical': the whole body rising, measured in the picture itself (pull-up, calf raise): any side.
export const LIFTS = {
  curl: { name: 'Curl', plane: 'sagittal', action: 'Elbow flexion', muscles: 'Biceps, brachialis', limb: 'arm', value: sided('elbow'), both: false, minRange: 40, hysteresis: 20, fmt: deg, per: Math.PI / 180, unit: 0.2, end: 'wrist', start: 'stretch', finish: 'top' },
  triceps: { name: 'Triceps extension', plane: 'sagittal', action: 'Elbow extension', muscles: 'Triceps', limb: 'arm', value: inv('elbow'), both: false, minRange: 35, hysteresis: 15, fmt: fromInv, per: Math.PI / 180, unit: 0.2, handPath: { minRange: 150, hysteresis: 60 }, end: 'wrist', start: 'bent', finish: 'lockout' },
  press: { name: 'Chest press', plane: 'sagittal', action: 'Shoulder flexion + elbow extension', muscles: 'Chest, front delts, triceps', limb: 'arm', value: (f, s) => 100 - 100 * f['reach' + s], depth: 'toward', both: true, minRange: 12, hysteresis: 6, fmt: (v) => `${Math.round(100 - v)}%`, per: 1 / 100, unit: 0.332, end: 'wrist', start: 'hands back', finish: 'lockout' },
  shoulderPress: { name: 'Shoulder press', plane: 'frontal', action: 'Shoulder abduction / flexion overhead', muscles: 'Delts, triceps', limb: 'arm', value: (f, s) => -100 * f['handUp' + s], both: true, minRange: 60, hysteresis: 25, fmt: (v) => `${Math.round(-v)}%`, per: 1 / 100, unit: 0.186, end: 'wrist', start: 'bottom', finish: 'lockout' },
  pulldown: { name: 'Pull-down', plane: 'frontal', action: 'Shoulder adduction / extension', muscles: 'Lats, biceps, rear delts', limb: 'arm', value: (f, s) => 100 * f['handUp' + s], both: true, minRange: 60, hysteresis: 25, fmt: (v) => `${Math.round(v)}%`, per: 1 / 100, unit: 0.186, end: 'wrist', start: 'arms up', finish: 'chest' },
  row: { name: 'Row', plane: 'sagittal', action: 'Shoulder extension + elbow flexion', muscles: 'Lats, mid back, biceps', limb: 'arm', value: (f, s) => 100 * f['reach' + s], depth: 'away', both: true, minRange: 15, hysteresis: 8, fmt: (v) => `${Math.round(v)}%`, per: 1 / 100, unit: 0.332, end: 'wrist', start: 'arms long', finish: 'chest' },
  dip: { name: 'Dip', plane: 'sagittal', action: 'Elbow extension + shoulder flexion', muscles: 'Chest, triceps, front delts', limb: 'arm', value: inv('elbow'), both: true, minRange: 40, hysteresis: 20, fmt: fromInv, travel: (f) => { const v = [f.handUpL, f.handUpR].filter(Number.isFinite); return v.length ? -v.reduce((a, b) => a + b, 0) / v.length : NaN; }, per: 1, unit: 0.186, end: 'shoulder', start: 'bottom', finish: 'lockout' },
  fly: { name: 'Fly', plane: 'frontal', action: 'Horizontal adduction', muscles: 'Chest, front delts', limb: 'arm', value: (f) => 100 * f.handGap, both: 'pair', minRange: 60, hysteresis: 25, fmt: (v) => `${Math.round(v)}%`, per: 1 / 100, unit: 0.13, end: 'wrist', start: 'open', finish: 'together' },
  legExtension: { name: 'Leg extension', plane: 'sagittal', action: 'Knee extension', muscles: 'Quads', limb: 'leg', value: inv('knee'), both: true, minRange: 20, hysteresis: 10, fmt: fromInv, per: Math.PI / 180, unit: 0.246, end: 'ankle', start: 'bent', finish: 'straight' },
  legCurl: { name: 'Leg curl', plane: 'sagittal', action: 'Knee flexion', muscles: 'Hamstrings', limb: 'leg', value: sided('knee'), both: true, minRange: 20, hysteresis: 10, fmt: deg, per: Math.PI / 180, unit: 0.246, end: 'ankle', start: 'straight', finish: 'bent' },
  calfRaise: { name: 'Calf raise', plane: 'vertical', oneSide: true, action: 'Ankle plantarflexion', muscles: 'Calves', limb: 'leg', value: (f) => -100 * f.rise2d, both: 'pair', minRange: 8, hysteresis: 3, fmt: (v) => `${Math.round(-v)}`, per: 1 / 100, unit: 0.288, end: 'heel', start: 'heels down', finish: 'on your toes' },
  // Pull-up / chin-up: the body rises past fixed hands. Measured by the hips' height in the picture (in
  // torso lengths, so the phone's distance doesn't matter; the hips stay in view when close filming cuts
  // off the hands and head at the top). The torso length is the one seen over the set's first second,
  // then fixed (the shoulders can leave the picture at the top). Needs a still phone. Speed = the body's
  // rise: × torso length.
  pullUp: { name: 'Pull-up', plane: 'vertical', oneSide: true, action: 'Shoulder adduction + elbow flexion', muscles: 'Lats, biceps, mid back', limb: 'body', scale: 'torso2d', value: (f, s, ref = f.torso2d) => (-100 * f.hipYpx) / ref, both: 'pair', minRange: 40, hysteresis: 15, fmt: (v) => `${Math.round(-v)}`, per: 1 / 100, unit: 0.288, end: 'hips', start: 'hang', finish: 'top' },
  // Squat patterns on a machine or with the feet fixed (hack squat, leg press, belt squat): the hips move
  // away from the feet. Hip→ankle distance in leg lengths; speed = its rate × leg length (the sled's travel).
  hackSquat: { name: 'Hack squat', plane: 'sagittal', action: 'Knee + hip extension', muscles: 'Quads, glutes', limb: 'leg', value: (f, s) => -100 * f['hipAnkle' + s], both: true, minRange: 15, hysteresis: 6, fmt: (v) => `${Math.round(-v)}%`, per: 1 / 100, unit: 0.491, end: 'hips', start: 'bottom', finish: 'lockout' },
  // Hip hinges: the angle at the hip (shoulder–hip–knee) opens. Back extension: the torso swings about the
  // hips, so speed = angle × torso. Hip thrust: shoulders on the bench and feet planted, so the hips are
  // what moves: measured (and timed) by how far the hip sits off the shoulder→knee line, in torso lengths
  // (cleaner than the hip angle, which jumps when the model loses the body at the top).
  backExtension: { name: 'Back extension', plane: 'sagittal', action: 'Hip extension', muscles: 'Glutes, hamstrings, spinal erectors', limb: 'hip', value: inv('hip'), both: true, minRange: 25, hysteresis: 15, fmt: fromInv, per: Math.PI / 180, unit: 0.288, end: 'shoulders', start: 'bent over', finish: 'body straight' },
  hipThrust: { name: 'Hip thrust', plane: 'sagittal', action: 'Hip extension', muscles: 'Glutes, hamstrings', limb: 'hip', value: (f, s) => 100 * f['hipSag' + s], both: true, minRange: 15, hysteresis: 8, fmt: (v) => `${Math.round(v)}%`, per: 1 / 100, unit: 0.288, end: 'hips', start: 'hips down', finish: 'lockout' },
  // Upper arm out to the side; speed at the elbow (where a machine's pad sits): angle × upper arm.
  lateralRaise: { name: 'Lateral raise', plane: 'frontal', action: 'Shoulder abduction', muscles: 'Side delts', limb: 'arm', value: inv('elev'), both: true, minRange: 35, hysteresis: 15, fmt: (v) => `${Math.round(180 - v)}°`, per: Math.PI / 180, unit: 0.186, end: 'elbow', start: 'arms down', finish: 'arms out' },
  // Seated hip machines: the knees move apart (abduction) or together (adduction). Measured by the gap
  // between the knees in hip widths (cleaner than the thighs' angle, which leans on the model's depth
  // guess). Each knee moves half the gap's change; a hip width (between the hip joints) ≈ 0.1 of height.
  hipAbduction: { name: 'Hip abduction', plane: 'frontal', action: 'Hip abduction', muscles: 'Glute medius, glute minimus', limb: 'leg', value: (f, s, w = f.hipW) => (-100 * f.kneeDist) / w, slow: 'hipW', both: 'pair', minRange: 40, hysteresis: 15, fmt: (v) => `${Math.round(-v)}%`, per: 1 / 100, unit: 0.05, end: 'knee', start: 'knees together', finish: 'knees out' },
  hipAdduction: { name: 'Hip adduction', plane: 'frontal', action: 'Hip adduction', muscles: 'Adductors', limb: 'leg', value: (f, s, w = f.hipW) => (100 * f.kneeDist) / w, slow: 'hipW', both: 'pair', minRange: 40, hysteresis: 15, fmt: (v) => `${Math.round(v)}%`, per: 1 / 100, unit: 0.05, end: 'knee', start: 'knees out', finish: 'knees together' },
};

// Registry-led versions (features/velocity/data/trackingRegistry.js): the same movement and rep counting,
// with speed read at the point the exercise tracking registry names. Each is chosen by the camera plan
// (features/velocity/services/cameraPlan.js); the originals stay for anything still using them.
const meanOf = (a, b) => { const v = [a, b].filter(Number.isFinite); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : NaN; };
const RAD = Math.PI / 180;
Object.assign(LIFTS, {
  // Hand-held lateral raise: the wrist's arc = the raise angle × the shoulder→wrist distance (arm lengths, so
  // a bent elbow shortens it), × the arm length (0.332 of height: upper arm + forearm).
  lateralRaiseWrist: { ...LIFTS.lateralRaise, name: 'Lateral raise (hands)', travel: (f) => meanOf(f.elevL * RAD * f.reachL, f.elevR * RAD * f.reachR), per: 1, unit: 0.332, end: 'wrist' },
  // Pull-up measured at the shoulders: their height in the picture in torso lengths (read even when the
  // model scores them low at the picture's top edge: it still places them). The body rises as one, so reps
  // match the hip version.
  pullUpShoulders: { ...LIFTS.pullUp, name: 'Pull-up (shoulders)', value: (f, s, ref = f.torso2d) => (-100 * f.shoulderYpx) / ref, end: 'shoulders' },
  // Hack / pendulum / shoulder-pad squat machines: reps from hip→ankle as before; speed from the shoulders'
  // travel away from the fixed feet (shoulder→ankle in leg lengths × leg length).
  hackSquatShoulders: { ...LIFTS.hackSquat, name: 'Hack squat (shoulders)', travel: (f) => meanOf(f.shAnkleL, f.shAnkleR), per: 1, end: 'shoulders' },
});

/**
 * Is the phone where this lift's speed can be read? 1 = looking straight at the plane the measured point
 * moves in, 0 = edge-on to it (the point then moves towards and away from the phone, where the pose model's
 * depth is weakest: scripts/velocity-angles.mjs, scripts/pose-depth-check.mjs). Read from the picture alone:
 * how far apart the shoulders are against the torso's length (liftFeatures.across2d), as the sine of the
 * angle from side-on (SHOULDER_TORSO when square to the phone). Lying or leaning, the torso's length and the
 * shoulder line still give it. NaN: shoulders or hips not seen.
 * VIEW_MIN: the plane at most 45° from square to the phone (cos 45°).
 * SHOULDER_TORSO: shoulder joints ÷ shoulder-to-hip in adults, about 0.76 (≈0.22 and ≈0.29 of height); one
 * build to the next moves it about ±10%, which moves the 45° line about ±6°.
 */
export const VIEW_MIN = Math.SQRT1_2, SHOULDER_TORSO = 0.76;
export function viewScore(def, f) {
  if (!f) return NaN;
  if (def.plane === 'vertical') return 1;
  const s = Math.min(1, f.across2d / SHOULDER_TORSO); // sine of the angle from side-on
  if (!Number.isFinite(s)) return NaN;
  return def.plane === 'frontal' ? s : Math.sqrt(1 - s * s);
}
/** Where the phone should stand for this lift's speed, in words ("the phone wasn't …", "film with the phone …"). */
export const VIEW_ADVICE = { sagittal: 'side-on to you', frontal: 'in front of you or behind you', vertical: 'where your whole body is in the picture' };

/**
 * Follows one lift through a clip or the live camera: picks the lifter, measures the lift's value
 * each frame (smoothed), and which side to read.
 *   const lt = createLiftTracker('triceps'); lt.push(t, poses, worlds, vw, vh) → { ok, value, side, f }
 * Sides: lifts that use both sides average them when both are seen clearly; one-sided lifts read
 * the side that moves most (a one-arm curl), decided over the first few seconds of movement.
 * The result's `switched` is true on the frame it finds the lifter was someone other than the person it
 * had been following (then restart the count).
 */
const FOREARM_H = 0.146, PALM_H = 0.054, FORE_MIN = 15; // Drillis & Contini shares of height; frames needed
const SLOW_SECS = 1.0; // seconds of a body width's readings its running median is taken over (def.slow)
// Presses and rows are measured by the hands' size (palm mode) only with the phone nearly straight in front
// or behind; further round, the joints show the arms' travel, and give a speed in m/s (palm mode gives none).
// Two cues, as the sine of the angle from side-on: the picture's (across2d ÷ SHOULDER_TORSO) and the
// model's 3D (`facing`). The model's depth makes a phone 45° round look straight on, so it can't decide
// alone; the picture's cue reads low on narrow-shouldered or reclined lifters (0.78–0.89 has been seen
// straight on), so it can't either. Palm mode: the picture's cue at PALM_FACING or more (within about 25°
// of straight on for an average build), or at PALM_FACING_MIN or more with the model's at PALM_FACING_3D
// or more. An average build 45° round reads 0.71 in the picture: joints.
const PALM_FACING = 0.9, PALM_FACING_MIN = 0.75, PALM_FACING_3D = 0.6;

export function createLiftTracker(key, { minVis = 0.5, minCutoff = 1.2, beta = 0.04, side: fixedSide = null, medianSecs = 0.15, otherRest = 0, preset = null } = {}) {
  const def = LIFTS[key];
  if (!def) throw new Error(`Unknown lift: ${key}`);
  // A running median of the last 0.15 s of readings first (a one-frame spike from a hidden or blurred
  // joint never gets through; 5 frames at 30 fps, 9 at 60: a time, so every phone smooths the same),
  // then the One Euro filter (smooth at rest, quick when moving).
  const smooth = oneEuro({ minCutoff, beta });
  let win = [];
  const medianOf = (w, v, t) => { w.push({ t, v }); while (w.length > 1 && t - w[0].t > medianSecs - 1e-6) w.shift(); const s = w.map((q) => q.v).sort((a, b) => a - b); return s[(s.length - 1) >> 1]; };
  const euro = { filter(v, t) { return smooth.filter(medianOf(win, v, t), t); } };
  // Every window below is a length of time, not a number of frames (a 60 fps phone sees twice the frames).
  const keep = (w, t, secs) => { while (w.length > 1 && t - w[0].t > secs) w.shift(); };
  const span = (w) => (w.length > 1 ? w[w.length - 1].t - w[0].t : 0);
  const FRAME = 1 / 30; // the windows were tuned at 30 fps: "n frames" there is n / 30 s
  const hist = { L: [], R: [] };
  // preset: the set-up decisions of a tracker that already watched these frames (see `calibration`), so the
  // frames before they were made can be read again on them (liftSession.js replays them: rep 1 isn't lost).
  let scaleRef = preset && Number.isFinite(preset.scaleRef) ? preset.scaleRef : null; const scaleHist = [];
  const slowHist = [];
  let prev = null, side = fixedSide, mode = def.depth && preset ? preset.mode ?? null : null;
  const people = [];
  let locked = null, lead = null, frameNo = 0, switched = false;
  const leadLog = []; // who was followed, frame by frame, over the last 2 s
  const hp = { sh: null, last: null, refs: [], seenArm: [], jointOk: [], vals: [], sideVals: { L: [], R: [] }, fixed: false, path: [], axis: null, fore: [] };
  const travelEuro = oneEuro({ minCutoff, beta });
  // The same running median as the value: a frame or two where the model jumps the shoulders or
  // wrists would otherwise be read as the body flying up (a dip rep twice as fast as the rest).
  let travelWin = [];
  const travelFilter = (v, t) => travelEuro.filter(medianOf(travelWin, v, t), t);
  const whoReset = () => {};
  // A jump no body makes between two frames (more than 1.2 × the lift's smallest rep in 1/30 s): the model
  // put a limb somewhere else for a moment (left and right swapped, a joint snapped to the wrong place).
  // Those frames are skipped until the reading jumps back to about where it was, or it stays at the new
  // level for half a second (then it's real). Without this, a limb swapped for a few frames is a rep.
  let gl = { hist: [], sus: null };
  function unglitch(v, t, minRange) {
    if (!Number.isFinite(v)) return NaN;
    const J = 1.2 * minRange, h = gl.hist, last = h[h.length - 1];
    // More room after a few frames unseen (the limb kept moving meanwhile), but never more than three
    // frames' worth: after a third of a second hidden, someone walking in front, taken for the lifter
    // for a frame, would otherwise be let through, however far off they are.
    const lim = (from) => J * Math.min(3, Math.max(1, (t - from) / FRAME));
    const take = () => { h.push({ v, t }); while (h.length > 1 && t - h[0].t > 0.15) h.shift(); gl.sus = null; return v; };
    // Nothing for half a second (or the new level held that long): start again from this reading.
    if (!last || t - last.t > 0.5) { gl = { hist: [{ v, t }], sus: null }; return v; }
    if (!gl.sus) {
      // A jump from the last reading and from the median of the last 0.15 s (so a one-frame spike that
      // was let through can't make the reading after it look like a jump).
      const med = h.map((q) => q.v).sort((a, b) => a - b)[(h.length - 1) >> 1];
      if (Math.abs(v - last.v) <= lim(last.t) || Math.abs(v - med) <= lim(last.t)) return take();
      // Where the reading was heading before the jump (its speed over the last 0.15 s, capped).
      const first = h[0], vel = last.t > first.t ? (last.v - first.v) / (last.t - first.t) : 0, cap = J / FRAME / 3;
      gl.sus = { ref: last.v, refT: last.t, vel: Math.max(-cap, Math.min(cap, vel)), prev: v };
      return NaN;
    }
    // Back nearer where it was heading than where the jump took it: the glitch is over.
    const s = gl.sus, pred = s.ref + s.vel * (t - s.refT);
    if (Math.abs(v - pred) < Math.abs(v - s.prev)) return take();
    s.prev = v;
    return NaN;
  }
  const settle = (v, t, minRange = def.minRange) => { const u = unglitch(v, t, minRange); return Number.isFinite(u) ? euro.filter(u, t) : NaN; };
  let shown = null; // the lifter's landmarks this frame (left and right put right), for drawing
  let shownWorld = null; // the same lifter's world landmarks (point-path speed: features/velocity/services/pointPath.js)
  const facings = [], palmHist = { L: [], R: [] }, palmRef = { L: preset?.palmRef?.L ?? null, R: preset?.palmRef?.R ?? null };
  const visOf = (f, s) => (def.limb === 'leg' ? f.legVis[s] : def.limb === 'hip' ? f.hipVis[s] : def.limb === 'body' ? f.hipsVis[s] : f.vis[s]);
  const spread = (xs) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length > 5 ? v[Math.floor(v.length * 0.95)] - v[Math.floor(v.length * 0.05)] : 0; };
  return {
    def,
    get side() { return side; },
    /** 'palm' (filmed from in front: measured by the hands' size) or 'joints', once known. */
    get mode() { return mode; },
    /** How to show a value: in palm mode it's how much bigger (toward) or smaller (away) the hands look than usual. */
    get fmt() { return mode === 'palm' ? (v) => `${Math.round(def.depth === 'toward' ? -v : v)}%` : mode === 'hand' ? (v) => `${(-v / 100).toFixed(1)} hands` : def.fmt; },
    /**
     * Speed unit: how long one unit of `path` is, as a share of the lifter's height (× height = metres),
     * or NaN when the path has no length (palm mode measures how much bigger the hands look, not metres).
     */
    get unit() { return mode === 'palm' ? NaN : mode === 'hand' ? handUnit() : def.unit; },
    /**
     * Set-up decisions made from the set's first moments before anything can be read: which way the phone
     * looks (presses and rows: palm or joints, then each hand's usual size) and the body's size in the
     * picture (lifts with a fixed scale). warming: this lift has some; ready: all made; calibration: them,
     * to start a tracker that reads the same frames from the first one (`preset`).
     */
    get warming() { return !!(def.depth || def.scale); },
    get ready() {
      if (def.scale) return scaleRef != null;
      if (def.depth) return mode === 'joints' || (mode === 'palm' && (palmRef.L != null || palmRef.R != null));
      return true;
    },
    get calibration() { return { mode: def.depth ? mode : null, scaleRef, palmRef: { ...palmRef } }; },
    /** In hand mode: is the hand's size in metres this lifter's own (measured against their forearm) or the adult average? */
    get unitMeasured() { return mode === 'hand' ? hp.fore.length >= FORE_MIN : true; },
    /** Smallest movement that is a rep, and how far past a turn it must go, in this set's measure. */
    get counter() { return mode === 'hand' ? def.handPath : { minRange: def.minRange, hysteresis: def.hysteresis }; },
    /**
     * Call once two full reps have been counted: the measure that counted them (elbow or hand) stays for
     * the rest of the set. A change after that would only come from the set ending (walking off, reaching
     * for the phone), and changing measure restarts the count, which would wipe the set. (Not after one:
     * a movement while getting set up can pass for rep 1 in the wrong measure.)
     */
    lock() { hp.locked = true; },
    push(t, poses, worlds, vw, vh, hands = null) {
      switched = false;
      if (def.handPath) { const h = handPush(t, poses, worlds, vw, vh, hands); if (h) return h; }
      const r = read(t, poses, worlds, vw, vh, hands);
      // Measured by the elbow: did it give a reading? (The model can score the arm as seen while the
      // elbow angle still can't be read, e.g. the lifter half out of the picture.)
      // (Either elbow: a tracker kept to one side must decide this the same way as the other side's.)
      // A frame with nobody in it (the camera lost the lifter for a moment) says nothing about the elbow:
      // counted as unreadable, half a second of it would switch the measure and wipe the reps so far.
      if (def.handPath && mode === 'joints' && anyone(poses, hands)) { hp.jointOk.push({ t, ok: r.ok || !!r.anySeen }); keep(hp.jointOk, t, 30 * FRAME - 1e-6); }
      // The moving point's path: how far it has travelled, counted up while lifting (the value falling)
      // and down while lowering, in the lift's own body unit, so speed is the same from any angle.
      // Travel so far, counted up while lifting (the value falls as you lift).
      const tv = r.ok && def.travel ? def.travel(r.f) : NaN;
      const path = !r.ok ? NaN : mode === 'palm' ? -r.value / 100 : def.travel ? (Number.isFinite(tv) ? travelFilter(tv, t) : NaN) : -r.value * def.per;
      // switched: it had been following someone else (the lifter only showed who they are by lifting):
      // anything counted until now was that other person, so the count should start again.
      return { ...r, path, switched, lm: shown, world: shownWorld, view: viewScore(def, r.f) };
    },
  };
  // Who is lifting: everyone in the picture is followed (by where they are), with this lift's value
  // measured for each. The lifter is the one whose value moves through a rep-sized range, clearly more
  // than anyone else's (someone standing behind the machine, or waiting their turn, barely moves
  // those joints). Until someone does, it's the biggest body; once found, it stays them for the set.
  function quick(f) {
    if (def.both === 'pair') return def.value(f);
    const vs = ['L', 'R'].map((s) => (visOf(f, s) >= 0.3 ? def.value(f, s) : NaN)).filter(Number.isFinite);
    return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : NaN;
  }
  // Each side on its own, only where clearly seen: a lifter filmed side-on moves the near limb through
  // the whole rep while the far one is a guess (averaging the two halves the movement), and a bystander's
  // half-hidden limbs fading in and out of view isn't movement.
  function sideOf(f, s) { return def.both === 'pair' ? (s === 'L' ? def.value(f) : NaN) : visOf(f, s) >= 0.5 ? def.value(f, s) : NaN; }
  function spreadOf(vals) { const v = vals.map((x) => x.v).filter(Number.isFinite).sort((a, b) => a - b); return v.length > 10 ? v[Math.floor(v.length * 0.9)] - v[Math.floor(v.length * 0.1)] : 0; }
  // How far someone's value really moves: each reading averaged with those within 0.15 s first, so a joint
  // the model can barely see (jittering frame to frame: a bystander's hidden knee) doesn't look like reps.
  function moveOf(vals) { return Math.max(moveOne(vals.map((x) => ({ t: x.t, v: x.L })).filter((x) => Number.isFinite(x.v))), moveOne(vals.map((x) => ({ t: x.t, v: x.R })).filter((x) => Number.isFinite(x.v)))); }
  function moveOne(vals) {
    if (vals.length < 0.4 * 30 * 1.5) return 0; // seen for under ~0.6 s of the window: not enough to say
    const pts = vals.filter((x) => Number.isFinite(x.v));
    const sm = pts.map((p, i) => { let s = 0, n = 0; for (let j = i; j >= 0 && p.t - pts[j].t <= 0.15; j--) { s += pts[j].v; n++; } for (let j = i + 1; j < pts.length && pts[j].t - p.t <= 0.15; j++) { s += pts[j].v; n++; } return { t: p.t, v: s / n }; });
    return spreadOf(sm);
  }
  function chooseLifter(t, list, vw, vh, hands) {
    const seen = [];
    for (let q of list) {
      // A pull-up is read from the hips alone (the shoulders can be at the picture's top edge, scored low);
      // hip hinges lie back or fold over, so the model scores the shoulders lower while placing them well.
      const fopts = { vw, vh, hands, ...(def.limb === 'body' ? { minVis: 0 } : def.limb === 'hip' ? { minVis: 0.15 } : {}) };
      let f = liftFeatures(q.lm, q.w, fopts);
      if (!f) continue;
      const src = q.lm;
      const c = [(q.lm[11].x + q.lm[12].x + q.lm[23].x + q.lm[24].x) / 4 * vw, (q.lm[11].y + q.lm[12].y + q.lm[23].y + q.lm[24].y) / 4 * vh];
      const size = pickSize(q, vw, vh);
      let who = null, bd = Infinity;
      // The only body in the picture, with a lifter already found: it's them (a hip thrust or a pull-up moves
      // the body's centre further between frames than anyone walks).
      // Someone else alone in the picture (walking in front while the lifter is hidden) is far bigger or
      // somewhere else, so it must be about the lifter's size (within 1.7×) and within 2 of their sizes.
      if (list.length === 1 && locked && Math.abs(Math.log(size / locked.size)) < Math.log(1.7) && Math.hypot(c[0] - locked.c[0], c[1] - locked.c[1]) < 2 * locked.size) who = locked;
      for (const pp of who ? [] : people) {
        if (seen.includes(pp)) continue;
        // The lifter gets more room (a dip or a jump in the model moves the whole body).
        const d = Math.hypot(c[0] - pp.c[0], c[1] - pp.c[1]), reach = pp.size * ((pp === locked ? 1.2 : 0.6) + 2 * (t - pp.t));
        // Someone walking between the lifter and the phone can stand right where the lifter is, but is
        // much bigger in the picture: never the same person.
        // (With only one person in the picture there's no one to mistake them for: the model's size for a
        // body seen from behind can swing by half from one moment to the next.)
        if (list.length > 1 && Math.abs(Math.log(size / pp.size)) > Math.log(1.35)) continue;
        if (d < reach && d < bd) { bd = d; who = pp; }
      }
      if (!who) { who = { c, size, t, first: t, firstFrame: frameNo, seenFrames: 0, vals: [] }; people.push(who); }
      // Left and right the other way round from this person's last frame: the model swapped them (it does,
      // for a few frames, mostly side-on). Put back, so one arm's reading never jumps to the other arm's.
      if (def.both !== 'pair' && who.lm && t - who.t <= 0.5) { const u = unswap(q, who.lm, vw, vh, f.torso2d); if (u !== q) { const g = liftFeatures(u.lm, u.w, fopts); if (g) { q = u; f = g; } } }
      who.lm = q.lm; who.src = src;
      who.seenFrames++;
      who.c = c; who.t = t; who.size += (size - who.size) * 0.1; who.q = q; who.f = f;
      who.vals.push({ t, v: quick(f), L: sideOf(f, 'L'), R: sideOf(f, 'R') }); while (who.vals.length && t - who.vals[0].t > 5) who.vals.shift();
      seen.push(who);
    }
    frameNo++;
    // The lifter gone for over 2 s (the phone moved, they stepped away): choose again.
    if (locked && t - locked.t > 2) locked = null;
    for (let i = people.length - 1; i >= 0; i--) if (t - people[i].t > 3 && people[i] !== locked) people.splice(i, 1);
    if (!locked && people.length) {
      // Only someone who has been in view for 1.5 s, nearly the whole time, can be the lifter: a person
      // walking past changes shape a lot, but is only in view for a moment.
      const steady = (pp) => t - pp.first >= 1.5 && pp.seenFrames >= 0.7 * (frameNo - pp.firstFrame);
      const ranked = people.map((pp) => ({ pp, s: steady(pp) ? moveOf(pp.vals) : 0 })).sort((a, b) => b.s - a.s);
      if (ranked[0].s >= 0.8 * def.minRange && (!ranked[1] || ranked[0].s > 2 * ranked[1].s)) {
        locked = ranked[0].pp;
        // Was following someone else (somewhere else in the picture) for most of the last 2 s: start clean.
        // Finding the same body again in the same place isn't someone else, and nor is a body the model put
        // somewhere else for a few frames (followed for a moment, it can't have made a rep): restarting
        // then would throw away the lifter's own first rep.
        const mine = leadLog.filter((x) => x.pp === locked).length;
        if (lead && lead !== locked && Math.hypot(lead.c[0] - locked.c[0], lead.c[1] - locked.c[1]) > lead.size && mine < 0.5 * leadLog.length) { smooth.reset(); win = []; gl = { hist: [], sus: null }; whoReset(); switched = true; }
      }
    }
    // Until the lifter has shown who they are: the biggest of those who have been in view for a while
    // (someone who just walked in is never followed), else the biggest.
    const settled = seen.filter((pp) => t - pp.first >= 1.5);
    const pool = settled.length ? settled : seen;
    const target = locked || (pool.length ? pool.reduce((a, b) => (b.size > a.size ? b : a)) : null);
    lead = target;
    leadLog.push({ t, pp: target }); while (leadLog.length && t - leadLog[0].t > 2) leadLog.shift();
    return target && seen.includes(target) ? { lm: target.q.lm, w: target.q.w, f: target.f, src: target.src } : null;
  }
  // Filmed close (what most people do): the elbow is often out of the picture or behind the arm, so
  // its angle can't be read. The hand still can: its distance from the shoulder, in the lifter's own
  // palm sizes (so the phone's distance doesn't matter), grows as the elbow straightens, whether it's a
  // pushdown, an overhead extension or a kickback. The shoulder only has to be roughly right: it's
  // smoothed hard and held while the body is out of view (the phone is propped, so it doesn't move).
  // Which measure a set uses is decided from how well the elbows are seen, over the last second:
  // mostly hidden → the hand, clearly seen → the elbow. A change restarts the count (`switched`).
  // Hand mode's speed unit: one palm (wrist to knuckles, the size the hand is measured in) as a share of
  // height. The lifter's own, from their palm ÷ forearm (the forearm near its longest, so not foreshortened,
  // × the forearm's share of height); else the adult average (wrist→knuckles ≈ half the hand's length,
  // 0.108 of height: an estimate, flagged by unitMeasured).
  function handUnit() {
    if (hp.fore.length >= FORE_MIN) {
      const fs = hp.fore.map((q) => q.fore).sort((a, b) => a - b), long = fs[Math.floor(0.85 * (fs.length - 1))];
      const ps = hp.fore.map((q) => q.palm).sort((a, b) => a - b), palm = ps[ps.length >> 1];
      if (long > 0 && palm > 0) return Math.min(0.08, Math.max(0.035, (palm / long) * FOREARM_H));
    }
    return PALM_H;
  }
  function handPush(t, poses, worlds, vw, vh, hands) {
    const list = (poses || []).map((lm, i) => ({ lm, w: (worlds || [])[i] || null }));
    const body = list.length ? list.reduce((a, b) => (pickSize(b, vw, vh) > pickSize(a, vw, vh) ? b : a)) : null;
    if (body) {
      const s = [(body.lm[11].x + body.lm[12].x) / 2 * vw, (body.lm[11].y + body.lm[12].y) / 2 * vh];
      if (!hp.fixed) hp.sh = hp.sh ? [hp.sh[0] + 0.15 * (s[0] - hp.sh[0]), hp.sh[1] + 0.15 * (s[1] - hp.sh[1])] : s; // held once the set is under way
    }
    const v = (i) => (body ? body.lm[i].visibility ?? 0 : 0);
    // How well the elbows are seen, from frames with someone in them (a hand alone counts: filmed that
    // close, the body may not be found at all). Nobody at all is no evidence either way.
    if (anyone(poses, hands)) hp.seenArm.push({ t, ok: Math.max(Math.min(v(11), v(13), v(15)), Math.min(v(12), v(14), v(16))) >= 0.6 });
    keep(hp.seenArm, t, 90 * FRAME - 1e-6);
    const shareOf = (n) => { const w = hp.seenArm.filter((q) => t - q.t <= n * FRAME - 1e-6); return w.filter((q) => q.ok).length / w.length; };
    const was = mode;
    // Into hand mode quickly (the elbow hidden for most of a second), back only once the elbow has been
    // clearly seen for 3 s: with the phone close, the arm shows for a moment at the top of every rep.
    // Once the set has moved through a rep in one measure, it keeps that measure (switching mid-set would
    // throw away the reps counted so far).
    // Except: an elbow that can't be read for most of the last second hands over to the hand even then
    // (the measure was fixed on something done while getting set up, and the set itself can't be read).
    const jointsFailing = span(hp.jointOk) >= 29 * FRAME - 1e-6 && hp.jointOk.filter((q) => q.ok).length < 0.5 * hp.jointOk.length;
    if (!hp.locked && span(hp.seenArm) >= 14 * FRAME - 1e-6) {
      if (mode == null) mode = shareOf(30) >= 0.65 ? 'joints' : 'hand';
      else if (mode === 'joints' && (jointsFailing || (!hp.fixed && shareOf(30) < 0.5))) mode = 'hand';
      else if (mode === 'hand' && !hp.fixed && span(hp.seenArm) >= 89 * FRAME - 1e-6 && shareOf(90) >= 0.9) mode = 'joints';
    }
    if (was && mode !== was) { smooth.reset(); win = []; gl = { hist: [], sus: null }; switched = true; hp.vals = []; hp.sideVals = { L: [], R: [] }; hp.jointOk = []; hp.fixed = false; hp.path = []; hp.axis = null; hp.seenArm = []; }
    if (mode !== 'hand') return null;
    // The hand: the one nearest where the hand was (the working hand), else the nearest the shoulder.
    let best = null, bd = Infinity;
    for (const h of hands || []) {
      if (!h || h.length < 18) continue;
      const P = (i) => [h[i].x * vw, h[i].y * vh];
      const c = [0, 5, 9, 13, 17].map(P).reduce((a, q) => [a[0] + q[0] / 5, a[1] + q[1] / 5], [0, 0]);
      const size = [5, 9, 13, 17].reduce((a, i) => a + Math.hypot(P(i)[0] - P(0)[0], P(i)[1] - P(0)[1]), 0) / 4;
      const anchor = hp.last || hp.sh; if (!anchor) continue;
      const d = Math.hypot(c[0] - anchor[0], c[1] - anchor[1]);
      if (d < bd) { bd = d; best = { c, size }; }
    }
    if (!best || !hp.sh) return { ok: false, value: NaN, f: null, path: NaN, switched, side: 'hand' };
    hp.last = best.c;
    // This lifter's palm against their own forearm, whenever the arm holding this hand is clearly seen
    // (elbow and wrist both sure, the forearm near its longest in the picture, i.e. square to the phone).
    if (body && hp.fore.length < 300) {
      for (const [E, W] of [[13, 15], [14, 16]]) {
        const w = [body.lm[W].x * vw, body.lm[W].y * vh], e = [body.lm[E].x * vw, body.lm[E].y * vh];
        if (Math.min(v(E), v(W)) < 0.85 || Math.hypot(w[0] - best.c[0], w[1] - best.c[1]) > 1.5 * best.size) continue;
        hp.fore.push({ fore: Math.hypot(w[0] - e[0], w[1] - e[1]), palm: best.size });
      }
    }
    if (!hp.refs.length || t - hp.refs[0].t < 30 * FRAME - 1e-6) hp.refs.push({ t, v: best.size }); // the hand's size over its first second
    const palm = hp.refs.map((q) => q.v).sort((a, b) => a - b)[hp.refs.length >> 1];
    // Measured along the line the hand travels (the main direction of its last few seconds of movement),
    // pointing away from the shoulder, so a hand rising past the shoulder at the top isn't "extending".
    // The hand's own position (the phone is propped, so the picture holds still); the shoulder, which
    // the model places badly when the body is half out of the picture, only says which end of the line
    // is "extended" (the end further from it).
    const rel = best.c;
    hp.path.push({ t, 0: rel[0], 1: rel[1] }); keep(hp.path, t, 180 * FRAME - 1e-6);
    let axis = null;
    if (span(hp.path) >= 19 * FRAME - 1e-6) {
      const n = hp.path.length, mx = hp.path.reduce((a, q) => a + q[0], 0) / n, my = hp.path.reduce((a, q) => a + q[1], 0) / n;
      let sxx = 0, syy = 0, sxy = 0;
      for (const q of hp.path) { sxx += (q[0] - mx) ** 2; syy += (q[1] - my) ** 2; sxy += (q[0] - mx) * (q[1] - my); }
      const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      axis = [Math.cos(th), Math.sin(th)];
      if (axis[0] * (mx - hp.sh[0]) + axis[1] * (my - hp.sh[1]) < 0) axis = [-axis[0], -axis[1]];
      if (sxx + syy < (0.5 * palm) ** 2 * n) axis = null; // not moving yet: no line to measure along
    }
    if (hp.axis && !hp.fixed && axis) hp.axis = axis; else if (!hp.axis && axis) hp.axis = axis;
    const along = hp.axis ? (rel[0] - hp.sh[0]) * hp.axis[0] + (rel[1] - hp.sh[1]) * hp.axis[1] : Math.hypot(rel[0] - hp.sh[0], rel[1] - hp.sh[1]);
    const value = settle((-100 * along) / palm, t, def.handPath.minRange);
    if (!Number.isFinite(value)) return { ok: false, value: NaN, f: null, path: NaN, switched, side: 'hand' };
    hp.vals.push({ t, v: value }); keep(hp.vals, t, 300 * FRAME - 1e-6);
    if (spreadOf(hp.vals) >= def.handPath.minRange) hp.fixed = true;
    return { ok: true, value, f: null, path: -value / 100, switched, side: 'hand' };
  }
  function read(t, poses, worlds, vw, vh, hands) {
    {
      const list = (poses || []).map((lm, i) => ({ lm, w: (worlds || [])[i] || null }));
      const p = chooseLifter(t, list, vw, vh, hands);
      const f = p ? p.f : null;
      shown = p ? p.lm : null; shownWorld = p ? p.w : null;
      if (!f) return { ok: false, value: NaN, f: null };
      // Someone between the lifter and the phone (bigger in the picture than the lifter, so nearer the
      // lens) overlapping them: the model guesses the hidden joints with full confidence, so these frames
      // don't count. People behind the lifter look smaller and never block anything.
      const box = (lm) => { const xs = [], ys = []; for (const q of lm) if ((q.visibility ?? 1) >= 0.3) { xs.push(q.x * vw); ys.push(q.y * vh); } return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null; };
      const mine = box(p.lm);
      for (const q of list) {
        if (q.lm === p.src || q.lm === p.lm || !mine) continue;
        const qs = Math.hypot(((q.lm[11].x + q.lm[12].x) - (q.lm[23].x + q.lm[24].x)) / 2 * vw, ((q.lm[11].y + q.lm[12].y) - (q.lm[23].y + q.lm[24].y)) / 2 * vh);
        if (!(qs > f.torso2d * 1.1)) continue;
        const b = box(q.lm); if (!b) continue;
        const ix = Math.max(0, Math.min(b[2], mine[2]) - Math.max(b[0], mine[0])), iy = Math.max(0, Math.min(b[3], mine[3]) - Math.max(b[1], mine[1]));
        if (ix * iy > 0.05 * (mine[2] - mine[0]) * (mine[3] - mine[1])) return { ok: false, value: NaN, f: null, blocked: true };
        // Or covers one of the joints this lift is measured on (their body reaches the hand first).
        const padX = 0.25 * (b[2] - b[0]), padY = 0.05 * (b[3] - b[1]);
        for (const j of def.limb === 'leg' ? [25, 26, 27, 28] : [13, 14, 15, 16]) {
          const x = p.lm[j].x * vw, y = p.lm[j].y * vh;
          if (x > b[0] - padX && x < b[2] + padX && y > b[1] - padY && y < b[3] + padY) return { ok: false, value: NaN, f: null, blocked: true };
        }
      }
      prev = p;
      if (def.both === 'pair') {
        // Measured between the two sides (a gap) needs both seen; measured on the whole body (calf raise,
        // pull-up) one side seen is enough (side-on, the far leg is behind the near one).
        const ok = (def.oneSide ? Math.max(visOf(f, 'L'), visOf(f, 'R')) : Math.min(visOf(f, 'L'), visOf(f, 'R'))) >= minVis * 0.6;
        // A scale fixed over the set (the median of its first second), when the lift asks for one.
        let ref;
        if (def.scale) {
          if (scaleRef == null && Number.isFinite(f[def.scale]) && ok) { scaleHist.push({ t, v: f[def.scale] }); if (span(scaleHist) >= 29 * FRAME - 1e-6) { const xs = scaleHist.map((q) => q.v).sort((a, b) => a - b); scaleRef = xs[xs.length >> 1]; } }
          ref = scaleRef ?? undefined;
          // No reading until the scale is fixed: a value on a scale still settling would make rep 1 (the
          // standard) disagree with every rep after it.
          if (ref == null) return { ok: false, value: NaN, side: 'both', f };
        } else if (def.slow && Number.isFinite(f[def.slow]) && f[def.slow] > 0) {
          slowHist.push({ t, v: f[def.slow] }); keep(slowHist, t, SLOW_SECS);
          const xs = slowHist.map((q) => q.v).sort((a, b) => a - b); ref = xs[(xs.length - 1) >> 1];
        }
        const v = def.value(f, null, ref);
        const sv = ok ? settle(v, t) : NaN;
        return { ok: Number.isFinite(sv), value: sv, side: 'both', f };
      }
      // Pushes and pulls filmed from in front: the hands travel straight at the lens, which neither the
      // picture nor the model's depth guess shows well, but the hands' size in the picture does. Each
      // hand is measured against its own usual size (log, so it's a % change at any phone distance).
      if (def.depth) {
        // Each hand's reference: the median of its first second of readings (from the very first frame),
        // then fixed, so every rep is measured on the same scale as rep 1.
        const lg = {};
        for (const s of ['L', 'R']) {
          if (!Number.isFinite(f['palm' + s])) continue;
          lg[s] = 100 * Math.log(f['palm' + s]);
          if (palmRef[s] == null) { palmHist[s].push({ t, v: lg[s] }); if (span(palmHist[s]) >= 29 * FRAME - 1e-6) { const xs = palmHist[s].map((q) => q.v).sort((a, b) => a - b); palmRef[s] = xs[xs.length >> 1]; } }
        }
        if (mode == null) {
          // How squarely the phone faces the chest, from the picture and from the model's 3D (PALM_FACING).
          { const fc = Math.min(1, f.across2d / SHOULDER_TORSO); if (Number.isFinite(fc)) facings.push({ t, v: fc, d: f.facing }); }
          if (span(facings) < 19 * FRAME - 1e-6) return { ok: false, value: NaN, f }; // which way the phone looks: decided first
          const mid = (xs) => { const ys = xs.filter(Number.isFinite).sort((a, b) => a - b); return ys.length ? ys[ys.length >> 1] : NaN; };
          const pic = mid(facings.map((q) => q.v)), d3 = mid(facings.map((q) => q.d));
          mode = pic >= PALM_FACING || (pic >= PALM_FACING_MIN && d3 >= PALM_FACING_3D) ? 'palm' : 'joints';
        }
        if (mode === 'palm') {
          const parts = ['L', 'R'].filter((s) => lg[s] != null && palmRef[s] != null).map((s) => (def.depth === 'toward' ? -1 : 1) * (lg[s] - palmRef[s]));
          const v = parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : NaN, sv = settle(v, t);
          return { ok: Number.isFinite(sv), value: sv, side: 'palm', f };
        }
      }
      const val = { L: def.value(f, 'L'), R: def.value(f, 'R') };
      const seen = { L: visOf(f, 'L') >= minVis && Number.isFinite(val.L), R: visOf(f, 'R') >= minVis && Number.isFinite(val.R) };
      // Legs in a machine are partly behind its pads: the model scores them low while still placing knee
      // and ankle well (the knee angle stays clean down to 0.3). With neither leg clearly seen, the better
      // one is read (never averaged with the other, which is then a guess).
      if ((def.limb === 'leg' || def.limb === 'hip') && !seen.L && !seen.R) {
        const b = visOf(f, 'L') >= visOf(f, 'R') ? 'L' : 'R';
        if (visOf(f, b) >= 0.3 && Number.isFinite(val[b]) && (!side || side === b)) seen[b] = true;
      }
      for (const s of ['L', 'R']) { hist[s].push({ t, v: seen[s] ? val[s] : NaN }); keep(hist[s], t, 240 * FRAME - 1e-6); }
      let v = NaN, used = null;
      if (fixedSide && def.handPath) {
        // Kept to one side: whether the set has moved through a rep by the elbow is still about either arm,
        // so both sides' trackers keep the same measure (one switching to the hand alone would restart it).
        for (const s of ['L', 'R']) if (seen[s]) { hp.sideVals[s].push({ t, v: val[s] }); keep(hp.sideVals[s], t, 300 * FRAME - 1e-6); }
        if (Math.max(spreadOf(hp.sideVals.L), spreadOf(hp.sideVals.R)) >= def.minRange) hp.fixed = true;
      }
      const anySeen = seen.L || seen.R;
      if (fixedSide && otherRest) {
        // Alternating lifts (one arm at a time): the far arm is often hidden, and the model's guess for a
        // hidden arm is usually a copy of the near one. Read it, however faintly seen, only while the
        // other arm rests at its own start (a copy can't do that: it moves when the near arm moves).
        const o = fixedSide === 'L' ? 'R' : 'L', ov = val[o];
        const oHist = hist[o].map((q) => q.v).filter(Number.isFinite), oStart = oHist.length > 15 ? oHist.slice().sort((a, b) => b - a)[Math.floor(oHist.length * 0.1)] : NaN;
        const resting = seen[o] && Number.isFinite(oStart) && ov >= oStart - otherRest;
        // Only a limb the picture holds: one outside it (filmed close, the other arm out of shot) is the
        // model's guess wandering about, and its "reps" never happened.
        const J = def.limb === 'leg' ? (fixedSide === 'L' ? [23, 25, 27] : [24, 26, 28]) : fixedSide === 'L' ? [11, 13, 15] : [12, 14, 16];
        const inPicture = J.every((j) => p.lm[j].x > -0.02 && p.lm[j].x < 1.02 && p.lm[j].y > -0.02 && p.lm[j].y < 1.02);
        const ok = Number.isFinite(val[fixedSide]) && (seen[fixedSide] || (resting && inPicture && visOf(f, fixedSide) >= 0.05));
        const sv = ok ? settle(val[fixedSide], t) : NaN;
        return { ok: Number.isFinite(sv), value: sv, side: fixedSide, f, anySeen };
      }
      if (fixedSide) { const sv = seen[fixedSide] ? settle(val[fixedSide], t) : NaN; return { ok: Number.isFinite(sv), value: sv, side: fixedSide, f, anySeen }; }
      if (def.both && seen.L && seen.R && Math.abs(val.L - val.R) < 2 * def.minRange) { v = (val.L * visOf(f, 'L') + val.R * visOf(f, 'R')) / (visOf(f, 'L') + visOf(f, 'R')); used = 'both'; }
      else {
        // The side that moves most so far (one-arm lifts), else the side seen best.
        if (!side || !def.both) {
          const rl = spread(hist.L.map((q) => q.v)), rr = spread(hist.R.map((q) => q.v));
          if (Math.max(rl, rr) >= def.minRange) side = rl >= rr ? 'L' : 'R';
        }
        const s = side && seen[side] ? side : seen.L && (!seen.R || visOf(f, 'L') >= visOf(f, 'R')) ? 'L' : seen.R ? 'R' : null;
        if (s && (!side || s === side || def.both)) { v = val[s]; used = s; }
      }
      const out = settle(v, t), ok = Number.isFinite(out);
      if (def.handPath && ok) { hp.vals.push({ t, v: out }); keep(hp.vals, t, 300 * FRAME - 1e-6); if (spreadOf(hp.vals) >= def.minRange) hp.fixed = true; }
      return { ok, value: out, side: used, f };
    }
  }
}

// Left/right pairs: the arms with the shoulders, the legs with the hips. The first three of each tell the
// sides apart (shoulder, elbow, wrist / hip, knee, ankle).
const SIDE_GROUPS = [[[11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22]], [[23, 24], [25, 26], [27, 28], [29, 30], [31, 32]]];
/**
 * A pose whose left and right limbs swapped places since the last frame (`prev`, the same person's
 * landmarks then), put back: each group is swapped back when that fits the last frame far better
 * (half the distance or less, and by over a third of the torso). Arms crossing or overlapping in the
 * picture (side-on) fit both ways about as well, so they're left alone. Returns `q` itself if unchanged.
 */
export function unswap(q, prev, vw, vh, torsoPx) {
  if (!(torsoPx > 0) || !prev) return q;
  let lm = q.lm, w = q.w;
  for (const g of SIDE_GROUPS) {
    let same = 0, cross = 0;
    for (const [a, b] of g.slice(0, 3)) {
      const d = (i, j) => Math.hypot((lm[i].x - prev[j].x) * vw, (lm[i].y - prev[j].y) * vh);
      same += d(a, a) + d(b, b); cross += d(a, b) + d(b, a);
    }
    if (!(cross < 0.5 * same && same - cross > 0.35 * torsoPx)) continue;
    lm = lm === q.lm ? lm.slice() : lm; w = w && w === q.w ? w.slice() : w;
    for (const [a, b] of g) { [lm[a], lm[b]] = [lm[b], lm[a]]; if (w) [w[a], w[b]] = [w[b], w[a]]; }
  }
  return lm === q.lm ? q : { lm, w };
}

/** Anyone in the picture: a body, or a hand (filmed close, the body may not be found). */
const anyone = (poses, hands) => (poses && poses.length > 0) || (hands && hands.length > 0);

/** Torso length + shoulder width in the picture (any posture). */
function pickSize(q, vw, vh) {
  const l = q.lm;
  return Math.hypot(((l[11].x + l[12].x) - (l[23].x + l[24].x)) / 2 * vw, ((l[11].y + l[12].y) - (l[23].y + l[24].y)) / 2 * vh) + Math.hypot((l[11].x - l[12].x) * vw, (l[11].y - l[12].y) * vh);
}

