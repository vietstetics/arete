// The velocity-tracker repair checks on the calibration clips (test-videos/vbt), from their cached landmarks
// (node scripts/extract-poses.mjs vbt): every frame at 30 fps, the way the camera page now reads a video
// (stepped frame by frame, fresh models, nothing dropped).
//
//   node scripts/tracker-repair.mjs               every calibration clip with landmarks
//   node scripts/tracker-repair.mjs CAL-1211-11   clips whose name contains this
//   node scripts/tracker-repair.mjs --json=<file> also write the per-rep rows
//
// Per clip:
//   repeatability  the clip read 5 times, each by a fresh session: reps, results, times and speeds must match exactly
//   reps           counted reps against the reps the developer recorded (Vitruve readings, the calibration rows)
//   sources        how much of each rep's lift was read from a stand-in point (the hand hidden)
//   Vitruve        each rep's speed against the paired Vitruve reading, with what the Vitruve measured (on the
//                  handle: the same motion; on the stack: a different quantity, never pooled with the handle)
//
// The clips are one person's lifts: they show whether tracking follows real gym footage, never what anyone's
// numbers should be. No correction is fitted here.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createLiftSession } from '../features/standard/services/liftSession.js';
import { concentricVelocity } from '../features/standard/services/velocity.js';
import { toPose, toWorld } from '../features/standard/services/liftFeatures.js';

const args = process.argv.slice(2);
const jsonOut = (args.find((a) => a.startsWith('--json=')) || '').slice(7) || null;
const filters = args.filter((a) => !a.startsWith('--'));
const posesDir = resolve('test-videos/.poses/vbt'), vbtDir = resolve('test-videos/vbt');
const RUNS = 5, SYNC = 1.0; // s: a rep starting within this of the developer's rep is that rep
// The tracker each calibration exercise runs (as the camera page opens it from the exercise's tracking profile).
const LIFT_OF = { 'lat-pulldown': 'pulldown', 'shoulder-press-machine': 'shoulderPress', 'triceps-pushdown': 'triceps', 'pec-deck': 'fly', 'cable-curl': 'curl' };

const records = JSON.parse(await readFile(join(vbtDir, 'arete-records.json'), 'utf8'));
const sets = new Map((records.calibrationSets || []).map((s) => [s.code, s]));

/** One read of a clip by a fresh session, as the camera page shows it at the set's end. */
function readClip(data, lift, heightCm) {
  const s = createLiftSession(lift, { tolPct: 0.2 });
  for (const fr of data.frames) {
    const poses = fr.poses.map((p) => toPose(p.lm)), worlds = fr.poses.map((p) => toWorld(p.w));
    const hands = fr.hands.map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] })));
    s.push(fr.t, poses, worlds, data.vw, data.vh, hands);
  }
  const unit = s.tracker.unit, k = heightCm && Number.isFinite(unit) ? (unit * heightCm) / 100 : NaN;
  return s.reps.map((rep) => {
    const cv = concentricVelocity(s.traceOf(rep), rep.startT - 0.15, rep.topT + 0.15);
    const src = s.sourcesOf(rep), stand = (src.wrist || 0) + (src.elbow || 0) + (src.missing || 0);
    return { n: rep.n, result: rep.result, startT: rep.startT, topT: rep.topT, side: rep.both ? 'both' : rep.side,
      ms: cv && Number.isFinite(k) ? cv.mv * k : null, dist: cv && Number.isFinite(k) ? cv.mv * cv.dur * k : null, dur: cv ? cv.dur : null, src, standIn: stand };
  });
}
const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null);
const key = (reps) => JSON.stringify(reps.map((r) => [r.result, r3(r.startT), r3(r.topT), r3(r.ms)]));

/** The developer's reps (calibration rows, in order) paired one-to-one with the reps read now. */
function pair(rows, reps) {
  const counted = reps.filter((r) => r.result === 'counted');
  const used = new Set(), out = rows.map((row) => ({ row, rep: null }));
  // Rows with a time (the rep the original analysis found): the nearest rep starting within SYNC.
  for (const o of out) {
    if (!Number.isFinite(o.row.videoT)) continue;
    let best = null, bd = SYNC;
    for (const r of counted) { const d = Math.abs(r.startT - o.row.videoT); if (!used.has(r) && d <= bd) { bd = d; best = r; } }
    if (best) { o.rep = best; used.add(best); }
  }
  // Rows without one (the original analysis missed or blanked that rep): the one unpaired rep between the
  // paired reps either side, if there is exactly one.
  for (let i = 0; i < out.length; i++) {
    if (out[i].rep || Number.isFinite(out[i].row.videoT)) continue;
    const prev = out.slice(0, i).reverse().find((o) => o.rep)?.rep, next = out.slice(i + 1).find((o) => o.rep)?.rep;
    const between = counted.filter((r) => !used.has(r) && (!prev || r.startT > prev.startT) && (!next || r.startT < next.startT));
    if (between.length === 1) { out[i].rep = between[0]; used.add(between[0]); }
  }
  // The original analysis's rep times can be wrong (it played the video in real time and dropped frames): when
  // under half its timed reps pair, the reps are paired in order instead, and the clip says so.
  const timed = out.filter((o) => Number.isFinite(o.row.videoT));
  if (timed.length && out.filter((o) => o.rep && Number.isFinite(o.row.videoT)).length < timed.length / 2) {
    const byOrder = rows.map((row, i) => ({ row, rep: counted[i] || null }));
    return { pairs: byOrder, extra: counted.slice(rows.length), byOrder: true };
  }
  return { pairs: out, extra: counted.filter((r) => !used.has(r)) };
}

const files = (await readdir(posesDir).catch(() => [])).filter((f) => f.endsWith('.json') && filters.every((x) => f.includes(x))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
if (!files.length) { console.log('No calibration landmarks yet: node scripts/extract-poses.mjs vbt'); process.exit(0); }
const rowsOut = [], summary = [];
for (const f of files) {
  const code = f.match(/^(CAL-\d{4}-\d+)/)?.[1];
  const set = sets.get(code);
  const note = JSON.parse(await readFile(join(vbtDir, f.replace(/\.json$/, '.note.txt')), 'utf8').catch(() => '{}'));
  const exerciseId = set?.exerciseId || note.exerciseId, lift = LIFT_OF[exerciseId];
  if (!lift) { console.log(`${code}: no tracker for ${exerciseId}`); continue; }
  const raw = set?.recordId || note.recordId ? JSON.parse(await readFile(join(vbtDir, 'calibration', `${set?.recordId || note.recordId}.json`), 'utf8').catch(() => 'null')) : null;
  const heightCm = raw?.record?.calibration?.heightCm ?? null;
  const data = JSON.parse(await readFile(join(posesDir, f), 'utf8'));
  // Repeatability: RUNS independent reads.
  const runs = Array.from({ length: RUNS }, () => readClip(data, lift, heightCm));
  const same = runs.every((r) => key(r) === key(runs[0]));
  const reps = runs[0], counted = reps.filter((r) => r.result === 'counted');
  const orig = raw?.record?.reps || [];
  const origCounted = orig.filter((r) => r.result === 'counted').length, origSpeed = orig.filter((r) => r.result === 'counted' && Number.isFinite(r.mcv)).length;
  const line = [`${code.padEnd(12)} ${lift.padEnd(13)} ${same ? 'repeat 5/5 identical' : 'REPEAT DIFFERS'}`, `counted ${counted.length} (was ${origCounted}, ${origSpeed} with speed)`];
  const est = counted.filter((r) => r.standIn > 0.3).length;
  if (est) line.push(`${est} read mostly from a stand-in`);
  // Against the developer's reps (the calibration rows: one per real rep, Vitruve where typed).
  let paired = null;
  if (set?.rows?.length) {
    const rows = set.rows.filter((r) => r.kind !== 'missed' || Number.isFinite(r.vitruve)).filter((r) => !r.isFalse && r.status !== 'false');
    const { pairs, extra, byOrder } = pair(rows, reps);
    const found = pairs.filter((p) => p.rep).length;
    line.push(`real reps ${rows.length}: ${found} paired${byOrder ? ' IN ORDER (the original times were off)' : ''}, ${rows.length - found} not, ${extra.length} after them`);
    paired = pairs;
    for (const p of pairs) {
      rowsOut.push({ code, lift, exerciseId, attachment: set.attachment, pulley: set.pulley, comparable: set.comparable, byOrder: !!byOrder, n: p.row.actualN ?? p.row.n,
        vitruve: p.row.vitruve ?? null, before: p.row.arete ?? null, after: p.rep ? r3(p.rep.ms) : null, startT: p.rep ? r3(p.rep.startT) : null,
        dist: p.rep ? r3(p.rep.dist) : null, dur: p.rep ? r3(p.rep.dur) : null, standIn: p.rep ? r3(p.rep.standIn) : null });
    }
  } else line.push('no calibration rows (no Vitruve readings saved)');
  console.log(line.join(' · '));
  summary.push({ code, lift, exerciseId, repeatable: same, counted: counted.length, origCounted, origSpeed, heightCm, reps: reps.map((r) => ({ ...r, ms: r3(r.ms), dist: r3(r.dist) })) });
}

// Speed against the Vitruve, per tracker and per what the Vitruve was on. No pooling across attachments.
const groups = new Map();
for (const r of rowsOut) { if (!Number.isFinite(r.vitruve)) continue; const g = `${r.lift} · Vitruve on ${r.attachment || '?'}${r.attachment === 'stack' ? ` (pulley ${r.pulley})` : ''}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
const stats = (xs) => xs.length ? { n: xs.length, bias: r3(xs.reduce((a, b) => a + b, 0) / xs.length), mae: r3(xs.reduce((a, b) => a + Math.abs(b), 0) / xs.length) } : { n: 0, bias: null, mae: null };
if (groups.size) console.log('\nSpeed − Vitruve (m/s): before = the saved live analysis; after = this read (no correction)');
for (const [g, rs] of groups) {
  const b = stats(rs.filter((r) => Number.isFinite(r.before)).map((r) => r.before - r.vitruve));
  const a = stats(rs.filter((r) => Number.isFinite(r.after)).map((r) => r.after - r.vitruve));
  const ratio = rs.filter((r) => Number.isFinite(r.after)).map((r) => r.after / r.vitruve);
  const med = ratio.length ? ratio.sort((x, y) => x - y)[ratio.length >> 1] : NaN;
  console.log(`  ${g.padEnd(46)} before n ${b.n} bias ${b.bias} MAE ${b.mae} · after n ${a.n} bias ${a.bias} MAE ${a.mae} · median ratio ${r3(med)} · sets ${[...new Set(rs.map((r) => r.code))].join(' ')}`);
}
if (jsonOut) await writeFile(jsonOut, JSON.stringify({ summary, rows: rowsOut }, null, 1));
