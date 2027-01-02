import test from 'node:test';
import assert from 'node:assert/strict';
import { createPatchTracker } from '../services/vision/patchTracker.js';
import { calibrate, heightsFrom, machinePatchSize, measureMachineSet, minRomFor } from '../services/machineSet.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

// A made-up machine: a static textured frame with a textured "top plate" (a rectangle with an edge, holes
// and a printed number's worth of detail) that moves by a sub-pixel offset. Continuous textures, so a shift
// of 0.3 px really is 0.3 px.
const bg = (x, y) => 90 + 25 * Math.sin(0.09 * x + 0.05 * y) + 15 * Math.sin(0.21 * y);
const plateTex = (u, v) => 150 + 40 * Math.sin(0.35 * u) * Math.cos(0.27 * v) + 30 * Math.tanh((v - 12) * 1.5) + (Math.hypot(u - 30, v - 22) < 5 ? -70 : 0) + 20 * Math.sin(0.8 * u + 0.4 * v);
function frame(w, h, plate, { noise = 0, gain = 1, rand = Math.random, cover = null } = {}) {
  const d = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = i - plate.x, v = j - plate.y;
    let a = u >= 0 && u < plate.w && v >= 0 && v < plate.h ? plateTex(u, v) : bg(i, j);
    if (cover && i >= cover.x && i < cover.x + cover.w && j >= cover.y && j < cover.y + cover.h) a = 60;
    d[j * w + i] = gain * a + noise * (rand() - 0.5) * 2;
  }
  return { w, h, data: d };
}
const crop = (img, r) => { const d = new Float32Array(r.sw * r.sh); for (let j = 0; j < r.sh; j++) for (let i = 0; i < r.sw; i++) d[j * r.sw + i] = img.data[(r.sy + j) * img.w + r.sx + i]; return { w: r.sw, h: r.sh, data: d, ox: r.sx, oy: r.sy }; };

test('the patch tracker follows a plate to a fraction of a pixel, through noise and a lighting change', () => {
  const W = 220, H = 260, rand = rng(4), t = createPatchTracker({ size: 31 });
  const start = { x: 60, y: 150, w: 90, h: 60 };
  assert.ok(t.init(frame(W, H, start), start.x + 40, start.y + 25));
  let worst = 0;
  for (let k = 1; k <= 90; k++) {
    // Up 80 px and back, with sub-pixel steps; brightness drifts by 15%.
    const dy = -80 * Math.sin((Math.PI * k) / 90), dx = 0.4 * Math.sin(k / 7);
    const plate = { ...start, x: start.x + dx, y: start.y + dy };
    const img = frame(W, H, plate, { noise: 4, gain: 1 - 0.15 * (k / 90), rand });
    const p = t.track(crop(img, t.plan(W, H)), k / 60);
    assert.ok(p.ok, `frame ${k}: score ${p.score}`);
    worst = Math.max(worst, Math.abs(p.y - (start.y + 25 + dy)), Math.abs(p.x - (start.x + 40 + dx)));
  }
  assert.ok(worst < 0.35, `worst error ${worst.toFixed(3)} px`);
});

test('the same plate moves at 0.50 m/s against a detailed stationary background at 1× and 0.5×', () => {
  const tap = { x: 360, y: 600 };
  for (const scale of [1, 0.5]) {
    const pxPerM = 500 * scale;
    const cal = calibrate(tap, { x: tap.x, y: tap.y + 0.6 * pxPerM }, 0.6);
    const tracker = createPatchTracker({ size: machinePatchSize(720, cal) });
    // Sample only the crop the live tracker requests. At half scale the moving
    // plate is 22 px high and a 43 px patch can lock onto the background.
    function render({ sx, sy, sw, sh }, lift) {
      const data = new Float32Array(sw * sh);
      for (let i = 0; i < data.length; i++) {
        const x = (sx + i % sw) / scale, y = (sy + Math.floor(i / sw)) / scale;
        const u = x - tap.x / scale + 45, v = y - (tap.y - lift * pxPerM) / scale + 22;
        data[i] = u >= 0 && u < 90 && v >= 0 && v < 44 ? plateTex(u, v)
          : 130 + 85 * Math.sin(x * 0.33) * Math.cos(y * 0.27) + 35 * Math.cos(y * 0.31);
      }
      return { w: sw, h: sh, data, ox: sx, oy: sy };
    }
    assert.ok(tracker.init(render({ sx: 300, sy: 550, sw: 130, sh: 100 }, 0), tap.x, tap.y));
    const track = [];
    for (let i = 0; i < 140; i++) {
      const t = i / 60, phase = Math.min(2, Math.max(0, (t - 0.35) / 0.72));
      const lift = 0.18 * (1 - Math.cos(Math.PI * phase));
      const p = tracker.track(render(tracker.planAt(720, 1280, t), lift), t);
      assert.ok(p.ok && Math.abs(p.y - (tap.y - lift * pxPerM)) < 0.5, `${scale}× frame ${i}`);
      track.push(p);
    }
    const { reps } = measureMachineSet(track, cal);
    assert.equal(reps.length, 1);
    assert.ok(reps[0].ok && Math.abs(reps[0].mcv - 0.50) < 0.01);
  }
});

test('a machine crop follows the elapsed video time across a dropped frame burst', () => {
  const tr = createPatchTracker({ size: 31 });
  const at = (k) => frame(220, 260, { x: 60, y: 160 - k * 6, w: 90, h: 60 });
  assert.ok(tr.init(at(0), 100, 185));
  for (const k of [1, 2, 3, 4, 5, 11]) {
    const p = tr.track(crop(at(k), tr.planAt(220, 260, k / 60)), k / 60);
    assert.ok(p.ok && Math.abs(p.y - (185 - k * 6)) < 0.4);
  }
});

test('covered or flat: lost, never a guess, and found again when it reappears', () => {
  const W = 200, H = 200, t = createPatchTracker({ size: 31 }), plate = { x: 50, y: 80, w: 90, h: 60 };
  assert.ok(t.init(frame(W, H, plate), 90, 105));
  const hidden = t.track(crop(frame(W, H, plate, { cover: { x: 60, y: 85, w: 70, h: 50 } }), t.plan(W, H)), 1 / 60);
  assert.equal(hidden.ok, false); assert.ok(Number.isNaN(hidden.y));
  const back = t.track(crop(frame(W, H, { ...plate, y: plate.y - 6 }), t.plan(W, H)), 2 / 60);
  assert.ok(back.ok && Math.abs(back.y - 99) < 0.5, `${back.y}`);
  const flat = createPatchTracker({ size: 31 });
  const blank = { w: 100, h: 100, data: new Float32Array(10000).fill(120) };
  assert.equal(flat.init(blank, 50, 50), false);
});

// A stack lifted D metres in Tc seconds (smooth velocity), held, lowered; filmed at 60 fps side-on.
function stackTrack({ reps = 3, D = 0.6, Tc = 0.8, fps = 60, pxPerM = 500, noisePx = 0.15, seed = 1, angleDeg = 90 }) {
  const rand = rng(seed), out = [], ux = Math.cos((angleDeg * Math.PI) / 180), uy = -Math.sin((angleDeg * Math.PI) / 180);
  const seg = []; let t = 0;
  seg.push({ t0: 0, t1: 0.6, y: () => 0 }); t = 0.6;
  for (let r = 0; r < reps; r++) {
    const a = t; seg.push({ t0: a, t1: a + Tc, y: (s) => D * (1 - Math.cos((Math.PI * (s - a)) / Tc)) / 2 }); t += Tc;
    seg.push({ t0: t, t1: t + 0.3, y: () => D }); t += 0.3;
    const b = t; seg.push({ t0: b, t1: b + 1.4, y: (s) => D * (1 + Math.cos((Math.PI * (s - b)) / 1.4)) / 2 }); t += 1.4;
    seg.push({ t0: t, t1: t + 0.5, y: () => 0 }); t += 0.5;
  }
  const g = () => (rand() - 0.5) * 2 * noisePx;
  for (let k = 0; k * (1 / fps) <= t; k++) {
    const s = k / fps, sg = seg.find((q) => s >= q.t0 && s <= q.t1) || seg[seg.length - 1], h = sg.y(s);
    out.push({ t: s, x: 300 + ux * h * pxPerM + g(), y: 400 + uy * h * pxPerM + g(), ok: true });
  }
  return { track: out, truth: D / Tc, pxPerM, ux, uy };
}

test('a stack lifted 0.6 m in 0.8 s reads 0.75 m/s, rep after rep', () => {
  const { track, truth, pxPerM } = stackTrack({});
  const cal = calibrate({ x: 300, y: 400 }, { x: 300, y: 400 + 0.6 * pxPerM }, 0.6, 'away');
  const res = measureMachineSet(track, cal);
  const ok = res.reps.filter((r) => r.ok);
  assert.equal(ok.length, 3, JSON.stringify(res.reps.map((r) => r.why)));
  for (const r of ok) assert.ok(Math.abs(r.mcv / truth - 1) < 0.01, `mcv ${r.mcv.toFixed(4)} vs ${truth}`);
  assert.deepEqual(res.flags, []);
});

test('an angled sled reads the same as a vertical stack; "toward" works; scale and axis from the taps', () => {
  const { track, truth, pxPerM, ux, uy } = stackTrack({ angleDeg: 35, D: 0.6, Tc: 0.8, seed: 7, noisePx: 0 });
  // Reference 0.5 m behind the start, along the rail.
  const away = calibrate({ x: 300, y: 400 }, { x: 300 - ux * 0.5 * pxPerM, y: 400 - uy * 0.5 * pxPerM }, 0.5, 'away');
  const r1 = measureMachineSet(track, away).reps.filter((r) => r.ok);
  assert.equal(r1.length, 3);
  for (const r of r1) assert.ok(Math.abs(r.mcv / truth - 1) < 0.01, `${r.mcv} vs ${truth}`);
  // The same lift filmed straight up gives the same speeds: the axis, not the angle, decides.
  const v = stackTrack({ angleDeg: 90, D: 0.6, Tc: 0.8, seed: 7, noisePx: 0 });
  const vert = measureMachineSet(v.track, calibrate({ x: 300, y: 400 }, { x: 300, y: 400 + 0.5 * pxPerM }, 0.5)).reps.filter((r) => r.ok);
  r1.forEach((r, i) => assert.ok(Math.abs(r.mcv - vert[i].mcv) < 1e-6));
  // Reference ahead instead: lifting moves toward it.
  const toward = calibrate({ x: 300, y: 400 }, { x: 300 + ux * 0.5 * pxPerM, y: 400 + uy * 0.5 * pxPerM }, 0.5, 'toward');
  const r2 = measureMachineSet(track, toward).reps.filter((r) => r.ok);
  assert.equal(r2.length, 3);
  assert.equal(calibrate({ x: 0, y: 0 }, { x: 10, y: 0 }, 0.5), null);   // taps too close together
  assert.ok(Math.abs(away.mPerPx - 1 / pxPerM) < 1e-9);
  assert.deepEqual(heightsFrom([{ t: 0, x: 1, y: 1, ok: false }], away), []);   // never seen: nothing to measure
});

test('lost tracking and small machines', () => {
  const { track, pxPerM } = stackTrack({ seed: 3 });
  const holey = track.map((f, i) => (i % 3 === 0 ? { ...f, ok: false, x: NaN, y: NaN } : f));
  const cal = calibrate({ x: 300, y: 400 }, { x: 300, y: 700 }, 300 / pxPerM);
  assert.ok(measureMachineSet(holey, cal).flags.includes('lostOften'));
  assert.equal(minRomFor('standing-calf-machine'), 0.02);
  assert.equal(minRomFor('lat-pulldown'), 0.05);
  const calf = stackTrack({ D: 0.06, Tc: 0.4, seed: 9 });
  const reps = measureMachineSet(calf.track, cal, { minRom: minRomFor('standing-calf-machine') }).reps.filter((r) => r.ok);
  assert.equal(reps.length, 3);
});
