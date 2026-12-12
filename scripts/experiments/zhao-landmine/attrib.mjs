// Where Arete's landmine speed loses against GymAware: (1) wrist measured from the shoulder, (2) the
// tracker's median + One Euro smoothing, (3) height scale. Ruler = the landmine bar, pivot to bar end.
// Usage: node attrib.mjs <zhaoDir> <video> <pxPerMetre> <heightCm>
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const imp = (p) => import(pathToFileURL(join(REPO, p)).href);
const { createLiftSession } = await imp('features/standard/services/liftSession.js');
const { concentricVelocity } = await imp('features/standard/services/velocity.js');
const { toPose, toWorld } = await imp('features/standard/services/liftFeatures.js');

const [zdir, v, pxArg, hArg] = process.argv.slice(2);
const PX = +pxArg, heightCm = +hArg || 175;
const data = JSON.parse(await readFile(join(zdir, 'poses', `${v}.50.json`), 'utf8'));
const ga = (await readFile(join(zdir, 'extracted/LP_data/GymAware_rawdata', `${v}.csv`), 'utf8')).split(/\r?\n/);
const head = ga[ga.findIndex((l) => l.startsWith('Row Type'))].split(',');
const iMv = head.findIndex((h) => /Mean Velocity/.test(h));
const gaMv = ga.filter((l) => l.startsWith('Rep,')).map((l) => +l.split(',')[iMv]);
const lifterIdx = (poses) => poses.length <= 1 ? 0 : poses.map((p, i) => [Math.abs(p.lm[0][0] - 0.5), i]).sort((a, b) => a[0] - b[0])[0][1];

function arete(hideLeft) {
  const s = createLiftSession('shoulderPress', { tolPct: 0.2 });
  for (const fr of data.frames) {
    const poses = fr.poses.map((p) => {
      const lm = hideLeft ? p.lm.map((q, i) => ([11, 13, 15, 17, 19, 21].includes(i) ? [q[0], q[1], q[2], 0] : q)) : p.lm;
      return toPose(lm);
    });
    s.push(fr.t, poses, fr.poses.map((p) => toWorld(p.w)), data.vw, data.vh, fr.hands.map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] }))));
  }
  const k = (s.tracker.unit * heightCm) / 100;
  return s.reps.filter((r) => r.result === 'counted').map((rep) => {
    const cv = concentricVelocity(s.traceOf(rep), rep.startT - 0.6, rep.topT + 0.6);
    return cv ? { ms: cv.mv * k, start: cv.start, end: cv.end, startT: rep.startT, topT: rep.topT, k, trace: s.traceOf(rep) } : { ms: null, startT: rep.startT, topT: rep.topT };
  });
}

// Image-plane traces in metres from the bar ruler, unfiltered except Arete's own Gaussian in concentricVelocity.
const pts = data.frames.map((f) => { const p = f.poses[lifterIdx(f.poses)]; if (!p) return null; const W = p.lm[16], S = p.lm[12]; return { t: f.t, wx: (W[0] * data.vw) / PX, wy: -(W[1] * data.vh) / PX, sx: (S[0] * data.vw) / PX, sy: -(S[1] * data.vh) / PX }; }).filter(Boolean);
// The main direction of the wrist's motion relative to the shoulder over the clip (like travelAxis, in 2D).
function axisOf(xs, ys) {
  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;
  let cxx = 0, cyy = 0, cxy = 0; for (let i = 0; i < n; i++) { cxx += (xs[i] - mx) ** 2; cyy += (ys[i] - my) ** 2; cxy += (xs[i] - mx) * (ys[i] - my); }
  const th = 0.5 * Math.atan2(2 * cxy, cxx - cyy); let e = [Math.cos(th), Math.sin(th)]; if (e[1] < 0) e = e.map((q) => -q); return e;
}
const relX = pts.map((p) => p.wx - p.sx), relY = pts.map((p) => p.wy - p.sy);
const eRel = axisOf(relX, relY), eAbs = axisOf(pts.map((p) => p.wx), pts.map((p) => p.wy));
const traceRel = pts.map((p, i) => ({ t: p.t, y: relX[i] * eRel[0] + relY[i] * eRel[1] }));
const traceAbs = pts.map((p) => ({ t: p.t, y: p.wx * eAbs[0] + p.wy * eAbs[1] }));
const traceVert = pts.map((p) => ({ t: p.t, y: p.wy }));

const both = arete(false);
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '–');
const cvAt = (tr, r) => concentricVelocity(tr, r.startT - 0.6, r.topT + 0.6);
console.log(`video ${v} (ruler ${PX} px/m, height ${heightCm} cm) · axis tilt from horizontal: wrist-from-shoulder ${(Math.atan2(eRel[1], Math.abs(eRel[0])) * 180 / Math.PI).toFixed(0)}°, wrist in room ${(Math.atan2(eAbs[1], Math.abs(eAbs[0])) * 180 / Math.PI).toFixed(0)}°`);
console.log('rep | GymAware | Arete (window widened to ±0.6 s) | ruler: wrist-from-shoulder along axis | ruler: wrist in room along axis | ruler: wrist in room, vertical');
both.forEach((r, i) => {
  const a = cvAt(traceRel, r), b = cvAt(traceAbs, r), c = cvAt(traceVert, r);
  const w = (x) => (x ? `${f2(x.mv)} (${f2(x.start)}–${f2(x.end)})` : '–');
  console.log([i + 1, f2(gaMv[i]), `${f2(r.ms)} (${f2(r.start)}–${f2(r.end)})`, w(a), w(b), w(c)].join(' | '));
});
