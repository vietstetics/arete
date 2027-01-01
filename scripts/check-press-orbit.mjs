// node scripts/check-press-orbit.mjs [--depth=0.5] [--all] [--check45]
// e.g. --yaw=-45,45 --height=0.5,1.5 --distance=2 --landscape --roll=12 --offset=0.1
// --hide excludes the listed MediaPipe landmarks from every test frame.
// Replay the bundled TalktoFit machine presses through ARETE's press tracker.
// Synthetic joint projections test geometry and gating. They do not exercise
// MediaPipe recognition, simulate machine occlusion or validate a weight stack.
import { readFileSync } from 'node:fs';
import { readClip } from '../features/form/player.js';
import { createLiftSession } from '../features/standard/services/liftSession.js';
import { repConcentric } from '../features/standard/services/velocity.js';
import { createFrameStats } from '../features/velocity/services/live/frameStats.js';
import { repQuality } from '../features/velocity/services/measurementQuality.js';
import { camera } from './validation-360/sim.mjs';

const read = path => readFileSync(new URL('../features/form/data/' + path, import.meta.url));
const args = process.argv.slice(2);
const list = (key, values) => {
  const opt = args.find(s => s.startsWith('--' + key + '='));
  return opt ? opt.split('=')[1].split(',').map(Number) : values;
};
const depths = list('depth', [1, 0.5]);
const yaws = list('yaw', [-135, -90, -60, -45, -30, 0, 30, 45, 60, 90, 135, 180]);
const heights = list('height', [0.4, 1.1, 1.8]);
const distances = list('distance', [2, 3.5]);
const hidden = list('hide', []);
const roll = list('roll', [0])[0] * Math.PI / 180;
const offset = list('offset', [0])[0];
const cycles = 3;

// Joint rest coordinates and heights from TalktoFit bb23e63, motions/rig.py
// and motions/body.py. The clip stores skin transforms, not joint positions.
function animation(id, sex) {
  const b = read('clips/' + id + '-' + sex + '.bin');
  const clip = readClip(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const { rig, paths, fps } = clip.header;
  const { joints } = JSON.parse(read('rigs/' + rig + '.json'));
  const matrices = clip.floats(paths.good), stride = 12 * joints.length;
  const keys = matrices.length / stride;
  const female = sex === 'female', height = female ? 1.71 : 1.82;
  const frames = Array.from(clip.floats('depth'), phase => {
    const u = phase * (keys - 1), key = Math.min(Math.floor(u), keys - 2);
    const at = (bone, offset) => {
      const start = key * stride + joints.indexOf(bone) * 12;
      const coord = i => matrices[i] + (u - key) * (matrices[i + stride] - matrices[i]);
      return [0, 4, 8].map(row => offset.reduce((v, d, axis) => v + d * coord(start + row + axis), coord(start + row + 3)));
    };
    const points = new Array(33).fill(null);
    for (const [i, side] of ['L', 'R'].entries()) {
      const signed = ([x, y, z], scale = 1) => [(i ? x : -x) * scale, y * scale, z * scale];
      points[11 + i] = at('upper' + side, signed(female ? [.081, .795, -.039] : [.106, .782, -.029], height));
      points[13 + i] = at('fore0' + side, signed(female ? [.132, .646, -.035] : [.162, .641, -.032], height));
      points[15 + i] = at('fore2' + side, signed(female ? [.184, .541, 0] : [.212, .52, -.004], height));
      points[23 + i] = at('thigh' + side, signed(female ? [.082, .90, -.022] : [.092, .955, -.015]));
      points[25 + i] = at('shin' + side, signed(female ? [.089, .505, -.038] : [.126, .53, -.045]));
      points[27 + i] = at('foot' + side, signed(female ? [.105, .08, -.048] : [.145, .085, -.066]));
    }
    return points;
  });
  const hip = frames[0][23].map((x, i) => (x + frames[0][24][i]) / 2);
  // The validation camera uses hip-relative +x forward, +y down, +z left.
  for (const points of frames) points.forEach((p, i) => {
    if (p) points[i] = [p[2] - hip[2], hip[1] - p[1], hip[0] - p[0]];
  });
  return { frames, fps, height, target: hip[1] + .25 };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mean = a => a.length ? a.reduce((x, y) => x + y) / a.length : NaN;
function replay(clip, yaw, height, distance, depth, hide = [], reference = false) {
  const rise = height - clip.target;
  const cam = camera(yaw, Math.atan2(rise, distance) * 180 / Math.PI, Math.hypot(distance, rise));
  const [width, tall] = !reference && args.includes('--landscape') ? [1920, 1080] : [1080, 1920];
  const c = reference ? 1 : Math.cos(roll), s = reference ? 0 : Math.sin(roll);
  const right = cam.right.map((a, i) => a*c - cam.down[i]*s);
  const down = cam.down.map((a, i) => a*c + cam.right[i]*s);
  const focal = 960 / Math.tan(65 * Math.PI / 360);
  const session = createLiftSession('press');
  const stats = createFrameStats();
  const frames = clip.frames.map(points => {
    const pose = [], world = [], hands = [];
    for (const [i, p] of points.entries()) {
      if (!p) {
        pose.push({ x: .5, y: .5, z: 0, visibility: 0 });
        world.push({ x: 0, y: 0, z: 0 });
        continue;
      }
      const x = dot(p, right), y = dot(p, down), z = dot(p, cam.f);
      const scale = focal / (z - dot(cam.C, cam.f));
      const X = .5 + (reference ? 0 : offset) + (x - dot(cam.C, right)) * scale / width;
      const Y = .5 + (y - dot(cam.C, down)) * scale / tall;
      const visible = !hide.includes(i) && X > 0 && X < 1 && Y > 0 && Y < 1;
      pose.push({ x: X, y: Y, z: z * depth, visibility: visible ? .95 : 0 });
      world.push({ x, y, z: z * depth });
      // Same face-on palm proxy as validation-360/sim.mjs, for the
      // tracker's front-facing mode. Palm-only results have no m/s.
      if ((i === 15 || i === 16) && visible) {
        const hand = Array.from({ length: 21 }, () => ({ x: X, y: Y }));
        for (const j of [5, 9, 13, 17]) hand[j] = { x: X + (j - 11) * .005 * scale / width, y: Y - .08 * scale / tall };
        hands.push(hand);
      }
    }
    return { pose, world, hands };
  });
  const pad = Math.round(1.4 * clip.fps);
  for (let i = -pad; i < cycles * frames.length + pad; i++) {
    const { pose, world, hands } = frames[i < 0 || i >= cycles * frames.length ? 0 : i % frames.length];
    const t = (i + pad) / clip.fps;
    stats.frame(t);
    session.push(t, [pose], [world], width, tall, hands);
  }
  const counted = session.reps.filter(r => r.result === 'counted');
  const speeds = [], views = [];
  for (const rep of counted) {
    const v = repConcentric(session.traceOf(rep), rep, session.reps);
    const view = session.viewCheck(rep, v);
    views.push({ score: view.score, reason: view.reason });
    const src = session.sourcesOf(rep, v);
    const standIn = (src.wrist || 0) + (src.elbow || 0) + (src.missing || 0);
    const mps = v && v.mv * session.tracker.unit * clip.height;
    const quality = repQuality({ result: rep.result, mps, viewOk: view.ok, cameraView: view.score,
      estimate: standIn > .3, ...stats.timingIn(v?.start, v?.end, v) }, { source: 'body' });
    if (quality.class === 'reliable') speeds.push(mps);
  }
  return { yaw, height, distance, mode: session.tracker.mode, counted: counted.length, views, speeds };
}

const aggregate = new Map(depths.map(depth => [depth, []]));
function report(label, sample, check) {
  if (!sample.length) return;
  const ok = sample.filter(r => r.complete).length;
  const errors = sample.flatMap(r => r.errors);
  const worst = errors.length ? Math.max(...errors) : NaN;
  console.log(label, 'all reps with speed', ok + '/' + sample.length,
    'mean/max absolute difference (m/s)', mean(errors).toFixed(3), worst.toFixed(3));
  if (check && args.includes('--check45') && (ok !== sample.length || worst > .03)) process.exitCode = 1;
}

for (const id of ['machine-chest-press', 'incline-machine-chest-press', 'decline-machine-chest-press']) {
  for (const sex of ['male', 'female']) {
    const clip = animation(id, sex);
    const baseline = replay(clip, 90, 1.1, 3.5, 1, [], true);
    if (baseline.speeds.length !== cycles) throw Error('Missing side-on reference: ' + JSON.stringify({ id, sex, baseline }));
    for (const depth of depths) {
      const rows = [];
      for (const yaw of yaws) for (const height of heights) for (const distance of distances) {
        const r = replay(clip, yaw, height, distance, depth, hidden);
        const errors = r.speeds.map((v, i) => Math.abs(v - baseline.speeds[i]));
        const complete = r.counted === cycles && r.speeds.length === cycles;
        rows.push({ yaw, complete, errors: complete ? errors : [] });
        if (args.includes('--all')) console.log(JSON.stringify({ id, sex, depth, ...r, baseline: baseline.speeds }));
      }
      aggregate.get(depth).push(...rows);
      report(`${id} ${sex} depth ${depth} side-on ${mean(baseline.speeds).toFixed(3)}`, rows);
    }
  }
}
for (const [depth, rows] of aggregate) {
  report(`Depth ${depth} ±45°`, rows.filter(r => Math.abs(r.yaw) === 45), true);
  report(`Depth ${depth} overall`, rows);
}
