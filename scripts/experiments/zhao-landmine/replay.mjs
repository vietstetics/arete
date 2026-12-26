// Replays the Zhao landmine landmarks through Arete's shoulder-press session and compares each rep's speed
// with the GymAware CSV of the same trial number. Usage: node replay.mjs <zhaoDir> <heightCm> [rate...]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const imp = (p) => import(pathToFileURL(join(REPO, p)).href);
const { createLiftSession } = await imp('features/standard/services/liftSession.js');
const { repConcentric } = await imp('features/standard/services/velocity.js');
const { toPose, toWorld } = await imp('features/standard/services/liftFeatures.js');

const [zdir, hArg, ...rates] = process.argv.slice(2);
const heightCm = +hArg || 175;
const RATES = rates.length ? rates : ['50', '30'];
const VIDEOS = ['001', '002', '003', '050'];

function gymaware(text) {
  const lines = text.split(/\r?\n/);
  const hi = lines.findIndex((l) => l.startsWith('Row Type'));
  const head = lines[hi].split(',');
  const col = (re) => head.findIndex((h) => re.test(h));
  const iMv = col(/Mean Velocity/), iPv = col(/Peak Velocity/);
  const meta = lines[0];
  const load = +(meta.match(/total weight \(kg\): ([\d.]+)/) || [])[1];
  const ex = (meta.match(/exercise: ([^,]+)/) || [])[1];
  const reps = lines.slice(hi + 1).filter((l) => l.startsWith('Rep,')).map((l) => { const c = l.split(','); return { n: +c[1], mv: +c[iMv], pv: +c[iPv] }; });
  return { load, ex, reps };
}

/** The lifter: the pose nearest the frame's centre (video 050 has a seated onlooker at the left edge). */
const lifterOf = (poses) => poses.length <= 1 ? poses[0] : poses.slice().sort((a, b) => Math.abs(a.lm[0][0] - 0.5) - Math.abs(b.lm[0][0] - 0.5))[0];

function run(data) {
  const s = createLiftSession('shoulderPress', { tolPct: 0.2 });
  for (const fr of data.frames) {
    const poses = fr.poses.map((p) => toPose(p.lm)), worlds = fr.poses.map((p) => toWorld(p.w));
    const hands = fr.hands.map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] })));
    s.push(fr.t, poses, worlds, data.vw, data.vh, hands);
  }
  const k = (s.tracker.unit * heightCm) / 100;
  return { k, reps: s.reps.map((rep) => {
    const cv = repConcentric(s.traceOf(rep), rep, s.reps);
    // The pressing wrist's straight-line direction over the concentric, in the image (camera side-on).
    let vert = null;
    if (cv) {
      const idx = rep.side === 'L' ? 15 : 16;
      const win = data.frames.filter((f) => f.t >= cv.start && f.t <= cv.end && f.poses.length);
      if (win.length >= 2) {
        const P = (f) => { const p = lifterOf(f.poses).lm[idx]; return [p[0] * data.vw, p[1] * data.vh]; };
        const a = P(win[0]), b = P(win[win.length - 1]);
        const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy);
        vert = d > 0 ? -dy / d : null; // share of the wrist's path that is vertical (sin of its angle)
      }
    }
    return { result: rep.result, side: rep.both ? 'both' : rep.side, startT: rep.startT, topT: rep.topT,
      mv: cv ? cv.mv * k : null, pv: cv ? cv.pv * k : null, dur: cv ? cv.dur : null, vert };
  }) };
}

const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '–');
const out = [];
for (const v of VIDEOS) {
  // The stances in 002 and 003 conflict with the CSV descriptions.
  const ga = ['001','050'].includes(v)
    ? gymaware(await readFile(join(zdir, 'extracted/LP_data/GymAware_rawdata', `${v}.csv`), 'utf8'))
    : { ex:'unpaired', load:'—', reps:[] };
  for (const r of RATES) {
    let data; try { data = JSON.parse(await readFile(join(zdir, 'poses', `${v}.${r}.json`), 'utf8')); } catch { continue; }
    const seen = data.frames.filter((f) => f.poses.length).length;
    const a = run(data), b = run(data);
    const repeat = JSON.stringify(a.reps) === JSON.stringify(b.reps);
    const counted = a.reps.filter((x) => x.result === 'counted');
    console.log(`\n== video ${v} @ ${r} fps · ${data.frames.length} frames, person found in ${seen} · GymAware ${ga.ex}, ${ga.load} kg · Arete reps: ${a.reps.map((x) => x.result + '/' + x.side).join(', ') || 'none'} · repeat ${repeat ? 'identical' : 'DIFFERS'}`);
    console.log('rep | GA mean | GA peak | Arete mean | Arete peak | ratio mean | wrist path vertical share | Arete vertical mean | ratio | start s | dur s');
    const n = Math.max(ga.reps.length, counted.length);
    for (let i = 0; i < n; i++) {
      const g = ga.reps[i], c = counted[i];
      const vm = c && Number.isFinite(c.mv) && Number.isFinite(c.vert) ? c.mv * c.vert : null;
      console.log([i + 1, f2(g?.mv), f2(g?.pv), f2(c?.mv), f2(c?.pv), g && c?.mv ? (c.mv / g.mv).toFixed(2) : '–', f2(c?.vert), f2(vm), g && vm ? (vm / g.mv).toFixed(2) : '–', f2(c?.startT), f2(c?.dur)].join(' | '));
      out.push({ video: v, rate: r, rep: i + 1, gaMv: g?.mv ?? null, gaPv: g?.pv ?? null, areteMv: c?.mv ?? null, aretePv: c?.pv ?? null, vertShare: c?.vert ?? null, areteVertMv: vm, startT: c?.startT ?? null, side: c?.side ?? null });
    }
  }
}
console.log('\nJSON ' + JSON.stringify({ heightCm, rows: out }));
