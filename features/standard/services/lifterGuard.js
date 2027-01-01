// Keep a set at one station. All distances are relative to the projected
// torso, in the source image (before any display crop or mirroring).
const planted = new Set(['squat', 'deadlift', 'hinge', 'swing', 'backExtension', 'hipThrust', 'hackSquat', 'auto']);
const vertical = new Set(['pullUp', 'dip', 'pushUp', 'step', 'nordic', 'crunch']);
const quietFeet = new Set(['curl', 'triceps', 'fly', 'lateralRaise', 'lateralRaiseWrist', 'row', 'pulldown', 'shoulderPress']);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function locate(pose, w, h) {
  const pair = i => {
    const a = pose?.[i], b = pose?.[i + 1];
    if (!a || !b) return null;
    return { x: (a.x + b.x) * w / 2, y: (a.y + b.y) * h / 2,
      visible: Math.max(a.visibility ?? 1, b.visibility ?? 1) >= 0.45 };
  };
  const shoulder = pair(11), hip = pair(23), knee = pair(25), foot = pair(27), wrist = pair(15);
  if (!shoulder || !hip) return null;
  const size = distance(shoulder, hip);
  if (!(size > 0.025 * Math.min(w, h))) return null;
  const span = (i, j) => {
    const a = pose[i], b = pose[j];
    if (!a || !b || Math.min(a.visibility ?? 1, b.visibility ?? 1) < 0.5) return 0;
    return Math.hypot((a.x - b.x) * w, (a.y - b.y) * h);
  };
  const lengths = [Math.max(span(11, 13), span(12, 14)), Math.max(span(23, 25), span(24, 26)),
    Math.max(span(25, 27), span(26, 28)), span(11, 12)];
  const supported = !wrist?.visible || ((wrist.x - shoulder.x) * (hip.x - shoulder.x) +
    (wrist.y - shoulder.y) * (hip.y - shoulder.y)) / (size * size) >= 0.6;
  return { shoulder, hip, size, lengths, supported, knee: knee?.visible ? knee : null,
    foot: foot?.visible && foot.y <= h && foot.y >= 0 ? foot : null };
}

// Walking straight towards the lens can leave the body centre unchanged.
// Require corroboration from other segments so a lean or a rotating arm
// alone cannot look like a change of camera distance.
function depthChange(a, b, family) {
  const ratio = Math.log(b.size / a.size);
  if (Math.abs(ratio) < 0.06) return 0;
  let upper = false, lower = false;
  for (let i = 0; i < a.lengths.length; i++) {
    if (a.lengths[i] < a.size * 0.25 || b.lengths[i] < b.size * 0.25) continue;
    const relative = Math.log(b.lengths[i] / a.lengths[i]) / ratio;
    if (relative > 0.6 && relative < 1.5) {
      if (i === 0 || i === 3) upper = true;
      else lower = true;
    }
  }
  if (!upper || !lower) return 0;
  return Math.abs(ratio) * (planted.has(family) || vertical.has(family) ? 0.5 : 1);
}

// Compare the part that stays at the machine. In particular a squat can
// move the entire torso a long way and a leg extension moves both ankles.
function change(a, b, family) {
  const unit = (a.size + b.size) / 2;
  const zoom = Math.abs(Math.log(b.size / a.size));
  const hips = distance(a.hip, b.hip) / unit, shoulders = distance(a.shoulder, b.shoulder) / unit;
  const across = Math.abs(a.hip.x - b.hip.x) / unit;
  const feet = a.foot && b.foot ? distance(a.foot, b.foot) / unit : null;
  if (planted.has(family)) {
    const travel = Math.min(feet ?? across * 0.4, hips, shoulders);
    return { travel, zoom: zoom * 0.3, score: travel + across * 0.2 + zoom * 0.25 };
  }
  if (vertical.has(family)) {
    // Allow the body to rise along its own axis even on a rolled phone.
    const transverse = Math.abs((a.hip.x - b.hip.x) * (a.hip.y - a.shoulder.y) -
      (a.hip.y - b.hip.y) * (a.hip.x - a.shoulder.x)) / (unit * a.size);
    // On a dip the torso tilts with respect to the bar. When stepping
    // off, the shoulders and hips travel sideways together past it.
    const travel = family === 'dip' ? Math.min(across, Math.abs(a.shoulder.x - b.shoulder.x) / unit)
      : Math.min(across, transverse) * 0.55;
    return { travel, zoom: zoom * 0.4, score: travel + hips * 0.1 + zoom * 0.5 };
  }
  // Leaning forward changes the apparent torso length. Don't interpret
  // that as walking toward the phone when the hips remain planted.
  const lateral = Math.min(across, Math.abs(a.shoulder.x - b.shoulder.x) / unit);
  let stepping = 0;
  if ((family === 'legCurl' || family === 'legExtension') && a.knee && b.knee) {
    // The machine's pivot holds the knee in place as the ankle moves.
    stepping = distance(a.knee, b.knee) / unit;
  }
  if (quietFeet.has(family) && feet != null) {
    stepping = Math.min(feet * 0.55, Math.max(hips, shoulders) * 1.5);
    // A small lateral shift is stronger evidence of a step if the feet,
    // hips and shoulders all translate in the same direction.
    const dx = a.hip.x - b.hip.x, stride = a.foot.x - b.foot.x;
    if (stride * dx > 0 && dx * (a.shoulder.x - b.shoulder.x) > 0) {
      stepping = Math.max(stepping, 1.6 * Math.min(lateral, Math.abs(stride) / unit));
    }
  }
  const travel = Math.max(lateral, Math.min(hips, shoulders), stepping);
  const scale = Math.min(zoom, 2 * Math.min(shoulders, hips));
  return { travel, zoom: scale, score: travel + scale + hips * 0.15 };
}

export function createLifterGuard(family, { busyGym = false } = {}) {
  family = family.replace(/Shoulders$/, '');
  let station = null, recent = [], rejectedAt = null, settling = null, paused = false;
  function push(t, poses, w, h, committed) {
    const last = recent.at(-1);
    // Freeze the station at the first completed rep. Never widen the
    // search because the person has been hidden for a long time.
    if (committed && !station && last) station = recent[Math.floor(recent.length / 2)].body;
    const gap = last && t - last.t > 1;
    const ref = station || last?.body;
    let best = null, index = -1, score = Infinity;
    for (let i = 0; i < poses.length; i++) {
      const body = locate(poses[i], w, h);
      if (!body) continue;
      const offset = Math.abs((body.shoulder.x + body.hip.x) / (2 * w) - 0.5);
      if (busyGym && !station && offset > 0.2) continue;
      // Duplicate detections can have slightly different landmark scales.
      // Keep the first one, as the per-lift tracker does.
      if (best && distance(body.hip, best.hip) < best.size * 0.15 &&
          distance(body.shoulder, best.shoulder) < best.size * 0.15) continue;
      // A person passing close to the lens may have the largest inferred
      // torso even when only a shoulder is actually in the picture.
      const cropped = [body.shoulder, body.hip].some(p => p.x < 0 || p.x > w || p.y < 0 || p.y > h);
      const cost = ref ? change(ref, body, family).score :
        (cropped ? 2 : 0) + (busyGym ? offset : -Math.min(body.size / h, 1));
      if (cost < score) { best = body; index = i; score = cost; }
    }
    // A close-up may be tracked from a hand alone. Once a body has been
    // identified, an unlocatable pose cannot take its place.
    if (!best && !ref && !paused) {
      if (busyGym) return { index: -1, paused: true, message: 'Centre your torso in the frame' };
      return { index: poses.length === 1 ? 0 : -1 };
    }
    const outside = (from, travel, zoom) => {
      if (!from || !best) return false;
      const delta = change(from, best, family);
      return delta.travel > travel || delta.zoom > zoom || depthChange(from, best, family) > zoom * 0.6;
    };
    const firstSample = recent.length === 1;
    // Dips can have a particularly slow approach with hands already
    // resting on the bar, then a step up into the supported position.
    const window = family === 'dip' ? 0.8 : 0.55;
    while (recent.length > 2 && t - recent[0].t > window) recent.shift();
    const away = outside(station, 0.48, 0.36);
    // A pull-up moves vertically, but the trunk cannot shrink or grow
    // abruptly during the rise. Mixed landmarks on a crossing can do both.
    const mismatch = best && last && vertical.has(family) &&
      Math.abs(Math.log(best.size / last.body.size)) > 0.38 &&
      distance(best.hip, last.body.hip) > 0.4 * last.body.size;
    const moving = !paused && !firstSample && (mismatch || outside(recent[0]?.body, 0.30, 0.23));
    // An abrupt jump is usually an occluder or a bad landmark. Ignore
    // it immediately, but let the lifter finish the same rep if they
    // reappear promptly. A continuous walk breaks the curve much sooner.
    const jumped = mismatch || outside(last?.body, 0.24, 0.20);
    if (!committed && !station && firstSample && jumped) recent = [];
    if (jumped || !best) rejectedAt = null;
    else if (moving || away) rejectedAt ??= t;
    const interrupt = !paused && (Boolean(gap) || (moving || away) && rejectedAt != null && t - rejectedAt >= 0.10);
    let resumed = false;
    if (interrupt) paused = true;
    if (paused) {
      // After walking up to dip bars, getting up onto them is setup.
      // Resume once the hands are supporting the body near hip level.
      if (!best || away || (!station && family === 'dip' && !best.supported)) settling = null;
      else if (!settling || outside(settling.body, 0.105, 0.10) ||
          (family === 'dip' && distance(settling.body.shoulder, best.shoulder) > 0.15 * best.size)) settling = { t, body: best };
      else if (t - settling.t >= 0.25) {
        recent = [];
        paused = false;
        resumed = true;
        settling = null;
      }
    }
    if (paused || !best || moving || away) {
      return { index: -1, interrupt, paused,
        message: paused ? (station ? 'Return to your lifting position' : 'Settle into position to start') : null };
    }
    rejectedAt = null;
    recent.push({ t, body: best });
    return { index, resumed };
  }
  return { push };
}
