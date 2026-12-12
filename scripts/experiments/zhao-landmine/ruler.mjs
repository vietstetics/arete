// Height-free wrist speeds from the landmine bar as a ruler (pivot → bar end measured by hand on full-res frames).
// Usage: node ruler.mjs <zhaoDir> <video> <pxPerMetre> <heightCm>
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
const iMv = head.findIndex((h) => /Mean Velocity/.test(h)), iPv = head.findIndex((h) => /Peak Velocity/.test(h));
const gaReps = ga.filter((l) => l.startsWith('Rep,')).map((l) => l.split(',')).map((c) => ({ mv: +c[iMv], pv: +c[iPv] }));

const lifterOf = (poses) => poses.length <= 1 ? poses[0] : poses.slice().sort((a, b) => Math.abs(a.lm[0][0] - 0.5) - Math.abs(b.lm[0][0] - 0.5))[0];
const s = createLiftSession('shoulderPress', { tolPct: 0.2 });
for (const fr of data.frames) s.push(fr.t, fr.poses.map((p) => toPose(p.lm)), fr.poses.map((p) => toWorld(p.w)), data.vw, data.vh, fr.hands.map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] }))));
const k = (s.tracker.unit * heightCm) / 100;

// Wrist position in metres (x right, y up), smoothed like Arete (Gaussian 0.05 s on a 0.01 s grid).
const raw = data.frames.map((f) => { const p = lifterOf(f.poses)?.lm[16]; return p ? { t: f.t, x: (p[0] * data.vw) / PX, y: -(p[1] * data.vh) / PX } : null; }).filter(Boolean);
const G = 0.01, SM = 0.05, t0 = raw[0].t, n = Math.floor((raw[raw.length - 1].t - t0) / G) + 1;
const lerp = (key, t) => { let i = 0; while (i < raw.length - 2 && raw[i + 1].t < t) i++; const a = raw[i], b = raw[i + 1]; return a[key] + ((t - a.t) / (b.t - a.t)) * (b[key] - a[key]); };
const T = Array.from({ length: n }, (_, i) => t0 + i * G);
const sm = (arr) => arr.map((_, i) => { let sw = 0, sy = 0; for (let j = -15; j <= 15; j++) { const q = i + j; if (q < 0 || q >= n) continue; const w = Math.exp(-0.5 * ((j * G) / SM) ** 2); sw += w; sy += w * arr[q]; } return sy / sw; });
const X = sm(T.map((t) => lerp('x', t))), Y = sm(T.map((t) => lerp('y', t)));
const vel = (A) => A.map((_, i) => (i === 0 || i === n - 1 ? 0 : (A[i + 1] - A[i - 1]) / (2 * G)));
const VY = vel(Y), VX = vel(X), SP = VY.map((vy, i) => Math.hypot(vy, VX[i]));

const f2 = (x) => x.toFixed(2);
console.log(`video ${v}: ruler ${PX} px/m · Arete height ${heightCm} cm`);
console.log('rep | GA mean/peak | Arete mean/peak (window s) | wrist rise m | vertical: mean over Arete window, peak | vertical mean, start at 10% of peak vy → top | wrist 2D path speed: mean (same), peak');
s.reps.filter((r) => r.result === 'counted').forEach((rep, i) => {
  const cv = concentricVelocity(s.traceOf(rep), rep.startT - 0.6, rep.topT + 0.6);
  // Lowest point before and highest point after the rep's peak upward speed, around Arete's rep.
  const lo = T.findIndex((t) => t >= rep.startT - 0.3), hi = T.findIndex((t) => t >= rep.topT + 0.5);
  let ip = lo; for (let j = lo; j < hi; j++) if (VY[j] > VY[ip]) ip = j;
  let ib = ip; while (ib > lo && VY[ib - 1] > 0) ib--;
  let it = ip; while (it < hi && VY[it + 1] > 0) it++;
  const pvy = VY[ip];
  let a = ip; while (a > ib && VY[a] > 0.1 * pvy) a--;
  const rise = Y[it] - Y[ib];
  const vmean10 = (Y[it] - Y[a]) / (T[it] - T[a]);
  let path = 0; for (let j = a + 1; j <= it; j++) path += Math.hypot(X[j] - X[j - 1], Y[j] - Y[j - 1]);
  let pk = 0; for (let j = a; j <= it; j++) pk = Math.max(pk, SP[j]);
  let awMean = null;
  if (cv) { const ia = T.findIndex((t) => t >= cv.start), ie = T.findIndex((t) => t >= cv.end); awMean = (Y[ie] - Y[ia]) / (T[ie] - T[ia]); }
  const g = gaReps[i] || {};
  console.log([i + 1, `${g.mv}/${g.pv}`, cv ? `${f2(cv.mv * k)}/${f2(cv.pv * k)} (${f2(cv.start)}–${f2(cv.end)})` : 'none', f2(rise),
    `${awMean == null ? '–' : f2(awMean)}, ${f2(pvy)}`, `${f2(vmean10)} (${f2(T[a])}–${f2(T[it])}, ${f2(T[it] - T[a])} s)`, `${f2(path / (T[it] - T[a]))}, ${f2(pk)}`].join(' | '));
});
