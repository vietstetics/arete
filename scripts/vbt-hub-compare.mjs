// ARETE against the Vitruve, rep by rep, for the sets uploaded through the VBT hub ("VBT speeds/<muscle>/<exercise>").
// The videos' landmarks come from scripts/extract-poses.mjs (--out test-videos/.poses/vbt-hub/<CODE>.json); the
// Vitruve readings from the exercise's sheet. Each video is read the way the camera page reads a file (every
// frame at 30 fps, a fresh session), then its reps are lined up with the Vitruve's.
//
//   node scripts/vbt-hub-compare.mjs "Back/Pull-up" pullUp --height=167 [--json=out.json]
//   --ordinal pairs by position only, for reviewed clips with the same number of reps.
//   "Back/T-bar row" row --height=167 --ordinal --tbar-stack checks the TBR-1214 stack estimates.
//   --straight-bar uses linked arms for triceps sets labelled Bar.
//
// Lining up: the Vitruve logs every concentric it sees, ARETE counts reps and calls some short or unclear. The two
// lists are aligned in order (dynamic programming): a pair costs how far its speed ratio is from the set's typical
// ratio, a Vitruve rep with no ARETE rep is "missed by ARETE", an ARETE rep with no Vitruve rep is "extra in ARETE".
// The videos are one person's lifts: they show how ARETE's reading relates to the Vitruve's on this setup, never
// what anyone's numbers should be.
import { readFile, readdir } from 'node:fs/promises';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createLiftSession } from '../features/standard/services/liftSession.js';
import { repConcentric, REP_TAIL_MAX_SECS } from '../features/standard/services/velocity.js';
import { toPose, toWorld } from '../features/standard/services/liftFeatures.js';
import { LIFTS } from '../features/standard/services/liftTrackers.js';
import { readSheet } from './vbt-hub/xlsx.mjs';
import { flyVbtSpeed } from '../features/velocity/services/pecDeck.js';
import { pushdownStackSpeed } from '../features/velocity/services/pushdown.js';
import { createTbarPath } from '../features/velocity/services/tbar.js';
import { createStackPath, STACK_PROFILES } from '../features/velocity/services/machineStack.js';
import { createFrameStats } from '../features/velocity/services/live/frameStats.js';
import { QC } from '../features/velocity/services/measurementQuality.js';

const args = process.argv.slice(2);
const opt = (k) => (args.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || null;
const [exDir, lift] = args.filter((a) => !a.startsWith('--'));
if (!exDir || !lift) { console.log('usage: node scripts/vbt-hub-compare.mjs "<Muscle>/<Exercise>" <tracker> --height=<cm>'); process.exit(1); }
const heightCm = +(opt('height') || NaN);
if (!(heightCm >= 120 && heightCm <= 230)) throw new Error('Supply the recorded lifter height in cm with --height= (120–230).');
const dir = resolve('VBT speeds', exDir), posesDir = resolve('test-videos/.poses/vbt-hub');
const sheetFile = (await readdir(dir)).find((f) => f.endsWith(' - VBT speeds.xlsx'));
const table = readSheet(await readFile(join(dir, sheetFile)), 'Reps');
const head = table[0].map((h) => String(h || ''));
const col = (name) => head.findIndex((h) => h.startsWith(name));
const C = { code: col('Video code'), set: col('Set'), rep: col('Rep'), v: col('Vitruve speed'), rom: col('Vitruve ROM') };
const vit = new Map();
const hipVariant = { hipAdduction: 'adduction', hipAbduction: 'abduction' }[lift];
for (const row of table.slice(1)) {
  const code = String(row[C.code] ?? '').trim(); if (!code) continue;
  // Both directions share a workbook. Never compare the opposite action.
  const variant = String(row[col('Variant')] ?? '').trim().toLowerCase();
  if (hipVariant && /^(adduction|abduction)$/.test(variant) && variant !== hipVariant) continue;
  if (!vit.has(code)) vit.set(code, []);
  vit.get(code).push({ rep: row[C.rep], v: Number(row[C.v]), rom: Number(row[C.rom]),
    variant: row[col('Variant')], view: row[col('Camera spot')], loadKg: row[col('Weight (kg)')] });
}

export function readClip(data, liftKey, hCm, linkedBar = false, machine = false) {
  const s = createLiftSession(liftKey, { tolPct: 0.2, linkedBar, traceSecs: Infinity });
  const path = linkedBar && liftKey === 'row' ? createTbarPath() : null;
  const stackPath = machine ? createStackPath(liftKey) : null;
  const timing = createFrameStats();
  const measured = new Map();
  let pending;
  function settle() {
    if (pending && s.reps.includes(pending)) measured.set(pending, repConcentric(s.traceOf(pending), pending, s.reps));
    pending = null;
  }
  for (const fr of data.frames) {
    timing.frame(fr.t);
    const poses = fr.poses.map((p) => toPose(p.lm)), worlds = fr.poses.map((p) => toWorld(p.w));
    const hands = fr.hands.map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] })));
    const out = s.push(fr.t, poses, worlds, data.vw, data.vh, linkedBar && (!path || !s.needsHands) ? null : hands);
    path?.push(fr.t, out.lm, data.vw, data.vh);
    stackPath?.push(fr.t, out.lm, data.vw, data.vh);
    // Match the camera page's timing. Future frames can change the velocity
    // window if we wait until after the set to measure the hand trace.
    if (pending && fr.t >= pending.topT + REP_TAIL_MAX_SECS) settle();
    for (const { rep } of out.events) {
      if (!rep) continue;
      settle();
      const cv = repConcentric(s.traceOf(rep), rep, s.reps);
      measured.set(rep, cv);
      if (!cv && fr.t < rep.topT + REP_TAIL_MAX_SECS) pending = rep;
    }
  }
  settle();
  const unit = s.tracker.unit, k = Number.isFinite(hCm) && Number.isFinite(unit) ? (unit * hCm) / 100 : NaN;
  return s.reps.map((rep) => {
    const cv = measured.get(rep);
    const src = s.sourcesOf(rep, cv), view = s.viewCheck(rep, cv);
    const standIn = (src.wrist || 0) + (src.elbow || 0) + (src.missing || 0);
    const uncertain = !cv || timing.fpsIn(cv.start,cv.end) < QC.goodFps || timing.maxGapIn(cv.start,cv.end) > QC.warnRepGap;
    const stack = path?.speed({ ...rep, vel: { view: view.score, sources: src, estimate: uncertain || standIn > 0.3 || !view.ok } },
      { handMps: cv?.mv * k, loadKg: 30, heightCm: hCm, fps: data.fps, mode: s.tracker.mode });
    const machineStackMps = stackPath?.speed({ ...rep, vel: { dur:cv?.dur, view: view.score, estimate: uncertain || standIn > 0.3 || !view.ok } },
      { bodyMps: cv?.mv*k, heightCm: hCm, loadKg: 30, fps: data.fps });
    return { n: rep.n, result: rep.result, startT: rep.startT, topT: rep.topT, isStandard: !!rep.isStandard, machineStackMps,
      viewOk: view.ok, view: view.score, rate: cv?.mv, ms: cv ? cv.mv * k : null, dist: cv ? cv.mv * cv.dur * k : null, dur: cv ? cv.dur : null,
      standIn, stack, mode: s.tracker.mode, rangeM: !path && Number.isFinite(rep.top) && Number.isFinite(rep.bottom) ? Math.abs(rep.top - rep.bottom) * LIFTS[liftKey].per * k : null };
  });
}

/**
 * Vitruve reps (v) aligned in order with ARETE reps (a, any result). Returns [{vi, ai}] with null for a gap.
 * A pair costs how far its speed ratio is from the set's typical ratio; between two pairs, the time between the
 * ARETE reps should match how many Vitruve reps lie between them (a rep ARETE missed leaves a double-length gap).
 */
export function align(v, a, ratio) {
  const GAP = 1.2, TIME = 1.5;
  const ts = a.map((r) => r.startT).filter(Number.isFinite);
  const T = median(ts.slice(1).map((t, i) => t - ts[i])) || 1.5;
  const pairCost = (i, j) => { const x = a[j].ms; const sp = !Number.isFinite(x) || !(v[i].v > 0) ? 0.6 : Math.min(2, Math.abs(Math.log(x / (v[i].v * ratio)))); return sp + (a[j].result === 'counted' ? 0 : 0.35); };
  const skipA = (j0, j1) => { let c = 0; for (let j = j0; j < j1; j++) c += a[j].result === 'counted' ? GAP : 0.3; return c; };
  const n = v.length, m = a.length;
  // D[i][j]: best cost with Vitruve rep i paired to ARETE rep j (both the last pair so far).
  const D = Array.from({ length: n }, () => new Array(m).fill(Infinity)), B = D.map((r) => r.map(() => null));
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    let best = i * GAP + skipA(0, j) + TIME * Math.max(0, i - Math.max(0, a[j].startT) / T - 0.5), from = null;
    for (let i0 = 0; i0 < i; i0++) for (let j0 = 0; j0 < j; j0++) {
      if (D[i0][j0] === Infinity) continue;
      const dt = a[j].startT - a[j0].startT;
      const c = D[i0][j0] + (i - i0 - 1) * GAP + skipA(j0 + 1, j) + TIME * Math.min(1, Math.abs(dt / T - (i - i0))); // capped: a slow last rep is still a rep
      if (c < best) { best = c; from = [i0, j0]; }
    }
    D[i][j] = best + pairCost(i, j); B[i][j] = from;
  }
  let end = null, bestEnd = n * GAP + skipA(0, m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const c = D[i][j] + (n - i - 1) * GAP + skipA(j + 1, m); if (c < bestEnd) { bestEnd = c; end = [i, j]; } }
  const pairs = [];
  for (let at = end; at; at = B[at[0]][at[1]]) pairs.unshift(at);
  const out = []; let pi = 0, pj = 0;
  for (const [i, j] of pairs) {
    while (pi < i || pj < j) {
      // Gaps between pairs, in time order: an ARETE rep before the next missed Vitruve rep if it came first.
      if (pj < j && (pi >= i || true)) { out.push({ vi: null, ai: pj++ }); continue; }
      out.push({ vi: pi++, ai: null });
    }
    out.push({ vi: i, ai: j }); pi = i + 1; pj = j + 1;
  }
  while (pi < n) out.push({ vi: pi++, ai: null });
  while (pj < m) out.push({ vi: null, ai: pj++ });
  return out;
}

const median = (xs) => { const s = xs.filter(Number.isFinite).sort((p, q) => p - q); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '  - ');

const out = [];
const sets = [];
// Missing or unalignable recordings still count against coverage. Never guess
// which rep was lost, or shift all later speeds to manufacture pairs.
function unpaired(code, readings, check) {
  for (const r of readings) out.push({ code, vitRep: r.rep, vitruve: r.v, rom: r.rom,
    areteRep: null, arete: null, check, flyVbtMps: null, tbarStackMps: null });
}
for (const [code, v] of vit) {
  const data = JSON.parse(await readFile(join(posesDir, `${code}.json`), 'utf8').catch(() => 'null'));
  if (!data) { console.log(`${code}: no landmarks yet`); unpaired(code, v, 'No landmarks'); continue; }
  const tbar = args.includes('--tbar-stack') && args.includes('--ordinal') && lift === 'row' &&
    /^TBR-1214-[1-5]$/.test(code) && v.every(r => r.variant === 'Chest-supported' && r.view === 'Side-on' && +r.loadKg === 30);
  const machine = args.includes('--machine-stack') && args.includes('--ordinal') && /^[A-Z]{3}-\d{4}-\d+$/.test(code) && STACK_PROFILES[lift]?.id.startsWith(code.slice(0,8)) &&
    v.every(r => +r.loadKg === 30 && r.variant === STACK_PROFILES[lift].variant);
  const linkedBar = tbar || machine || (args.includes('--straight-bar') && lift === 'triceps' && v.every(r => r.variant === 'Bar'));
  // Reviewed boundaries are supplied explicitly in video seconds. Always
  // keep full-clip detections in the report, even when scoring a trimmed set.
  const window = (opt('windows') || '').split(',').map(s=>s.split(':')).find(([id])=>id===code);
  const full = readClip(data, lift, heightCm, linkedBar, machine);
  let reps = full;
  if (window) {
    const [,start,end] = window;
    if (!(+end > +start && +start >= 0)) throw Error('Expected CODE:start:end in seconds');
    reps = full.filter(r=>r.topT>=+start && r.topT<=+end);
  }
  const again = readClip(data, lift, heightCm, linkedBar, machine);
  const same = JSON.stringify(full) === JSON.stringify(again);
  sets.push({ code, references:v.length, detections:reps.length, counted:reps.filter(r=>r.result==='counted').length, same,
    ...(window ? { window, fullCounted:full.filter(r=>r.result==='counted').length } : {}) });
  let al;
  if (args.includes('--ordinal')) {
    // Only after manual review: ignore a trailing short movement on release.
    if (reps.length === v.length+1 && reps.at(-1).result === 'short' &&
        (opt('reviewed-release') || '').split(',').includes(code)) reps.pop();
    if (v.length !== reps.length) {
      console.warn(`${code}: excluded from paired statistics (${v.length} readings, ${reps.length} detections, ${reps.filter(r => r.result === 'counted').length} counted). Review framing and alignment.`);
      unpaired(code, v, 'Review alignment');
      continue;
    }
    al = v.map((_, i) => ({ vi: i, ai: i }));
  } else {
    // Estimate a typical ratio, then refine it once using the paired reps.
    let ratio = median(reps.filter((r) => r.result === 'counted').map((r, i) => (v[i] ? r.ms / v[i].v : NaN))) || 1;
    al = align(v, reps, ratio);
    ratio = median(al.filter((p) => p.vi != null && p.ai != null).map((p) => reps[p.ai].ms / v[p.vi].v)) || ratio;
    al = align(v, reps, ratio);
  }
  const counts = { counted: reps.filter((r) => r.result === 'counted').length, short: reps.filter((r) => r.result === 'short').length, unclear: reps.filter((r) => r.result === 'unclear').length };
  const brief = args.includes('--brief');
  const pr = al.filter((p) => p.vi != null && p.ai != null && reps[p.ai].result === 'counted' &&
    reps[p.ai].viewOk && Number.isFinite(reps[p.ai].ms) && v[p.vi].v > 0 && Number.isFinite(v[p.vi].v));
  const rat = pr.map((p) => reps[p.ai].ms / v[p.vi].v), medR = median(rat);
  const sp = (xs) => { const m = xs.reduce((x, y) => x + y, 0) / xs.length; return Math.sqrt(xs.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
  const r = (() => { const xs = pr.map((p) => reps[p.ai].ms), ys = pr.map((p) => v[p.vi].v); const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length; let sxy = 0, sxx = 0, syy = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; }); return sxy / Math.sqrt(sxx * syy); })();
  const nMiss = al.filter((p) => p.ai == null).length, nExtra = al.filter((p) => p.vi == null && reps[p.ai].result === 'counted').length;
  const nMatch = al.filter((p) => p.vi != null && p.ai != null && reps[p.ai].result === 'counted').length;
  if (brief) { console.log(`${code}  Vit ${String(v.length).padStart(2)}  counted+matched ${String(nMatch).padStart(2)}  short/unclear on a real rep ${String(al.filter((p) => p.vi != null && p.ai != null && reps[p.ai].result !== 'counted').length).padStart(2)}  missed ${nMiss}  extra ${nExtra}  · speed ratio median ${f2(medR)} spread(SD) ${f2(sp(rat))}  r ${f2(r)}  n ${pr.length}`); }
  if (!brief) console.log(`\n${code}: Vitruve ${v.length} reps (ROM ${v[0]?.rom} cm) · ARETE ${counts.counted} counted, ${counts.short} short, ${counts.unclear} unclear · ${same ? 'same on a second read' : 'SECOND READ DIFFERS'} · ${data.frames.length} frames`);
  if (!brief) console.log('  Vit#  Vit m/s  ARETE#  result    t(s)   ARETE m/s  ratio  range cm  dur s');
  for (const p of al) {
    const vr = p.vi != null ? v[p.vi] : null, ar = p.ai != null ? reps[p.ai] : null;
    const flyVbtMps = lift === 'fly' && /^PDF-1214-[1345]$/.test(code) && vr?.variant === 'Fly' && vr.view === 'Front' && ar
      ? flyVbtSpeed(ar.rate, { loadKg: vr.loadKg, result: ar.result, view: ar.view, estimate: ar.standIn > 0.3 || !ar.viewOk }) : null;
    const check = vr && ar ? (ar.result === 'counted' ? 'Match' : `ARETE ${ar.result}`) : vr ? 'Missed by ARETE' : 'Extra in ARETE';
    const pushdownStackMps = lift === 'triceps' && linkedBar && ar && vr && vr.view === 'Side-on'
      ? pushdownStackSpeed(Math.round(ar.ms * 1000) / 1000, { loadKg: +vr.loadKg, heightCm, fps: data.fps,
        mode: ar.mode, result: ar.result, view: ar.view, estimate: ar.standIn > 0.3 || !ar.viewOk }) : null;
    if (!brief) console.log(`  ${String(vr ? vr.rep : '').padStart(4)}  ${vr ? f2(vr.v).padStart(7) : '       '}  ${String(ar ? ar.n : '').padStart(6)}  ${(ar ? ar.result : '').padEnd(8)} ${ar ? ar.startT.toFixed(2).padStart(6) : '      '}  ${ar ? f2(ar.ms).padStart(9) : '         '}  ${vr && ar ? f2(ar.ms / vr.v).padStart(5) : '     '}  ${ar ? f2(ar.rangeM * 100).padStart(8) : '        '}  ${ar ? f2(ar.dur).padStart(5) : '     '}  ${check}`);
    out.push({ code, vitRep: vr?.rep ?? null, vitruve: vr?.v ?? null, rom: vr?.rom ?? null, areteRep: ar?.n ?? null, result: ar?.result ?? null, startT: ar?.startT ?? null, topT: ar?.topT ?? null, arete: ar?.ms ?? null, dist: ar?.dist ?? null, rangeM: ar?.rangeM ?? null, dur: ar?.dur ?? null, standIn: ar?.standIn ?? null, view: ar?.view ?? null, viewOk: ar?.viewOk ?? null, check, machineStackMps: ar?.machineStackMps, flyVbtMps, pushdownStackMps, tbarStackMps: ar?.stack });
  }
}
// Pooled over every rep both counted (ARETE counted, Vitruve logged), no correction applied.
{
  const m = out.filter((o) => o.check === 'Match' && o.viewOk && o.standIn <= 0.3 && Number.isFinite(o.arete) && Number.isFinite(o.vitruve) && o.vitruve > 0);
  const excluded = out.filter((o) => o.check === 'Match' && o.viewOk === false).length;
  if (excluded) console.log(`${excluded} matched reps excluded from speed statistics for camera angle.`);
  if (m.length) {
    console.log('Raw landmark comparison only. Different attachment points can move at different speeds. Do not use this as a validation score.');
    const d = m.map((o) => o.arete - o.vitruve), mean = d.reduce((a, b) => a + b, 0) / d.length;
    const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, d.length - 1));
    const mae = d.reduce((a, b) => a + Math.abs(b), 0) / d.length, ratio = median(m.map((o) => o.arete / o.vitruve));
    const pct = median(m.map((o) => Math.abs(o.arete / o.vitruve - 1) * 100));
    const counts = (c) => out.filter((o) => o.check === c).length;
    console.log(`\nAll sets: ${out.filter((o) => o.vitRep != null).length} Vitruve reps · ${counts('Match')} counted by both · ${counts('ARETE short') + counts('ARETE unclear')} ARETE short/unclear · ${counts('Missed by ARETE')} missed · ${counts('Extra in ARETE')} extra · ${counts('Review alignment') + counts('No landmarks')} unpaired`);
    console.log(`Speed (${m.length} reps with both): bias ${mean >= 0 ? '+' : ''}${mean.toFixed(3)} m/s · SD ${sd.toFixed(3)} · limits of agreement ${(mean - 1.96 * sd).toFixed(2)} to +${(mean + 1.96 * sd).toFixed(2)} m/s · MAE ${mae.toFixed(3)} m/s · median ratio ${ratio.toFixed(3)} · median error ${pct.toFixed(1)}%`);
  }
}
const opJson = opt('json');
const pushdown = lift === 'triceps' && args.includes('--straight-bar');
if (args.includes('--ordinal') && (pushdown || lift === 'fly' || args.includes('--tbar-stack'))) {
  const series = pushdown ? 'TPU-1214' : lift === 'fly' ? 'PDF-1214' : 'TBR-1214';
  const key = pushdown ? 'pushdownStackMps' : lift === 'fly' ? 'flyVbtMps' : 'tbarStackMps';
  const valid = out.filter(r => r.check === 'Match' && r.viewOk && r.standIn <= 0.3 && Number.isFinite(r[key]) && r.vitruve > 0);
  console.log(`Development recordings only. Stack estimates available for ${valid.length}/${out.filter(r => r.vitruve > 0).length} reference reps.`);
  if (valid.length) {
    const errors = valid.map(r => r[key] - r.vitruve);
    const average = xs => (xs.reduce((sum, x) => sum + x, 0) / xs.length).toFixed(4);
    const changes = valid.flatMap((r,i) => {
      const prev = valid[i-1];
      return prev && prev.code === r.code && +r.vitRep === +prev.vitRep + 1 && prev.vitruve !== r.vitruve
        ? [(r[key]-prev[key]) * (r.vitruve-prev.vitruve) > 0] : [];
    });
    console.log(`Stack MAE ${average(errors.map(Math.abs))} m/s · bias ${average(errors)} m/s · within ±0.05 ${errors.filter(x => Math.abs(x) <= 0.05 + 1e-12).length}/${valid.length} · correct direction on adjacent changes ${changes.filter(Boolean).length}/${changes.length}`);
  }
  for (const fit of [true, false]) {
    const group = valid.filter(r => (r.code === series + '-1') === fit);
    if (!group.length) continue;
    const avg = fn => (group.reduce((sum, r) => sum + fn(r), 0) / group.length).toFixed(4);
    console.log(`${series} ${fit ? 'first clip' : 'remaining clips'} n=${group.length} · MAE ${avg(r => Math.abs(r[key]-r.vitruve))} m/s · bias ${avg(r => r[key]-r.vitruve)} m/s · MAPE ${avg(r => 100*Math.abs(r[key]/r.vitruve-1))}%`);
  }
}
if (args.includes('--machine-stack') || args.includes('--tbar-stack')) {
  for (const set of sets) {
    const pairs = out.filter(r => r.code === set.code && r.check === 'Match' && r.vitruve > 0 && Number.isFinite(r.machineStackMps ?? r.tbarStackMps));
    const errors = pairs.map(r => (r.machineStackMps ?? r.tbarStackMps) - r.vitruve);
    const mean = xs => xs.length ? +(xs.reduce((a,b)=>a+b,0)/xs.length).toFixed(4) : null;
    Object.assign(set, { paired: pairs.length, mae: mean(errors.map(Math.abs)), bias: mean(errors),
      within05: errors.filter(e=>Math.abs(e)<=0.05+1e-12).length });
    console.log(JSON.stringify(set));
  }
}
if (opJson) await writeFile(opJson, JSON.stringify({ exercise: exDir, lift, heightCm, sets, rows: out }, null, 1));
