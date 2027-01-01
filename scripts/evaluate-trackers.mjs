// How accurately each lift's tracker counts reps on real footage. Replays the cached landmarks
// (scripts/extract-poses.mjs) through the same lift session the camera page runs (liftSession.js: each
// side followed on its own, every frame from the first), and compares the reps found with the rep times
// read off each clip by eye (test-videos/.poses/truth.json).
//
//   node scripts/evaluate-trackers.mjs            every clip with a truth entry
//   node scripts/evaluate-trackers.mjs curl       clips whose path contains "curl"
//   node scripts/evaluate-trackers.mjs -v curl    also print every rep found
//
// The clips are one person's lifts: they test that a tracker follows the movement through real gym
// conditions, never what anyone's numbers should be.
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createLiftSession } from '../features/standard/services/liftSession.js';
import { repConcentric } from '../features/standard/services/velocity.js';
import { toPose, toWorld } from '../features/standard/services/liftFeatures.js';

const truthDir = resolve('test-videos/.poses');
const args = process.argv.slice(2);
// --poses <dir>: the landmarks of another pose model (scripts/extract-poses.mjs --model lite|heavy writes
// test-videos/.poses-lite, .poses-heavy); the truth always comes from test-videos/.poses/truth.json.
const posesAt = args.indexOf('--poses'), dir = posesAt >= 0 ? resolve(args.splice(posesAt, 2)[1]) : truthDir;
// --full includes setting up and leaving. Score the marked interval as
// usual and report any full counts outside it separately.
const full = args.includes('--full');
let outside = 0;
const verbose = args.includes('-v'); const filters = args.filter((a) => a !== '-v' && a !== '--full' && !a.startsWith('--json='));
// --json=<file>: per clip, for the 360° validation runner (scripts/validation-360/run.mjs). Each clip's camera spot
// comes from test-videos/.poses/views.json when it has one (nearSide L/R lets the truth's near/far sides be checked).
const jsonOut = (args.find((a) => a.startsWith('--json=')) || '').slice(7) || null;
const views = JSON.parse(await readFile(join(truthDir, 'views.json'), 'utf8').catch(() => '{}'));
const clips = [];
const truth = JSON.parse(await readFile(join(truthDir, 'truth.json'), 'utf8'));
const TOL = 1.2; // s: a rep found within this of a real rep's top is that rep

/** Reps found in one cached clip by one lift's session, as the camera page would show them at the set's end. */
export function runClip(data, lift, { start = 0, end = Infinity, tolPct = 0.2 } = {}) {
  const s = createLiftSession(lift, { tolPct }); // as the camera page
  const shownAt = new Map();
  for (const fr of data.frames) {
    if (fr.t < start || fr.t > end) continue;
    const poses = fr.poses.map((p) => toPose(p.lm)), worlds = fr.poses.map((p) => toWorld(p.w));
    const hands = fr.hands.map((h) => h.lm.map((q) => ({ x: q[0], y: q[1] })));
    const out = s.push(fr.t, poses, worlds, data.vw, data.vh, hands);
    // The lifter turned out to be someone else (or the measure changed): the count started again.
    if (out.events.some((ev) => ev.type === 'restart')) shownAt.clear();
    for (const ev of out.events) if (ev.rep && !shownAt.has(ev.rep)) shownAt.set(ev.rep, fr.t);
  }
  // Each rep's speed over its whole lift, on its own side's path (as measured once its top is final).
  const fmt = s.tracker.fmt, unit = s.tracker.unit;
  return s.reps.map((rep) => ({
    rep, shownAt: shownAt.get(rep) ?? rep.topT, mv: repConcentric(s.traceOf(rep), rep, s.reps)?.mv,
    unit, t: rep.topT, side: rep.both ? 'both' : rep.side, result: rep.result, bottom: rep.bottom, top: rep.top, fmt,
  })).sort((a, b) => a.t - b.t);
}

function score(found, reps) {
  // Closest pairs first, so one rep found between two real ones goes to the nearer.
  const pairs = [];
  reps.forEach(([t], i) => found.forEach((f, j) => { const d = Math.abs(f.t - t); if (d <= TOL) pairs.push([d, i, j]); }));
  pairs.sort((a, b) => a[0] - b[0]);
  const ti = new Set(), fj = new Set();
  const notCounted = [];
  const matched = [];
  for (const [, i, j] of pairs) if (!ti.has(i) && !fj.has(j)) { ti.add(i); fj.add(j); matched.push([i, j]); if (found[j].result !== 'counted') notCounted.push(reps[i][0]); }
  return { matched, hit: ti.size, notCounted, missed: reps.filter((_, i) => !ti.has(i)).map(([t]) => t), extra: found.filter((_, j) => !fj.has(j)).map((f) => f.t) };
}

let tot = { truth: 0, hit: 0, extra: 0 };
for (const [key, tr] of Object.entries(truth)) {
  if (key === '_' || (filters.length && !filters.some((f) => key.toLowerCase().includes(f.toLowerCase())))) continue;
  const file = join(dir, key + '.json');
  if (!(await stat(file).catch(() => null))) { console.log(`${key}: no landmarks yet`); continue; }
  const data = JSON.parse(await readFile(file, 'utf8'));
  const seen = runClip(data, tr.lift, full ? {} : { start: tr.start, end: tr.end });
  const inside = x => x.t >= (tr.start ?? 0) && x.t <= (tr.end ?? Infinity);
  const found = full ? seen.filter(inside) : seen;
  if (full) {
    const other = seen.filter(x => !inside(x) && x.result === 'counted');
    outside += other.length;
    if (other.length) console.log(key, 'outside the marked set', other.map(x => x.t.toFixed(1)).join(' '));
  }
  const fmt = (xs) => xs.map((x) => x.toFixed(1)).join(' ');
  if (tr.approx) {
    console.log(`${key.padEnd(34)} ${tr.lift.padEnd(10)} about ${tr.approx} reps (estimate) · found ${found.length}`);
  } else {
    const hidden = tr.reps.filter((r) => r[2] === 'hidden'), partial = tr.reps.filter((r) => r[2] === 'partial'), visible = tr.reps.filter((r) => !r[2]);
    const s = score(found, visible);
    // A hidden rep found anyway isn't an extra.
    s.extra = s.extra.filter((t) => ![...hidden, ...partial].some(([h]) => Math.abs(h - t) <= TOL));
    tot.truth += visible.length; tot.hidden = (tot.hidden || 0) + hidden.length; tot.hit += s.hit; tot.extra += s.extra.length; tot.nc = (tot.nc || 0) + s.notCounted.length;
    // Extras the lifter would see counted (a short or unclear extra adds nothing to the count).
    tot.extraCounted = (tot.extraCounted || 0) + found.filter((f) => s.extra.includes(f.t) && f.result === 'counted').length;
    // Part-reps (marked in the truth) must never count as full reps.
    for (const [pt] of partial) { const f = found.find((x) => Math.abs(x.t - pt) <= TOL); tot.partials = (tot.partials || 0) + 1; if (f && f.result === 'counted') { tot.partialCounted = (tot.partialCounted || 0) + 1; console.log(`  ! ${key}: part-rep at ${pt}s counted as full`); } }
    // Side: the truth's near/far against the side each matched rep was put on, where the clip's near side is known.
    const v = views[key] || null, far = v?.nearSide === 'L' ? 'R' : v?.nearSide === 'R' ? 'L' : null;
    let sideChecked = 0, sideWrong = 0;
    if (far) for (const [i, j] of s.matched) { const want = visible[i][1] === 'near' ? v.nearSide : visible[i][1] === 'far' ? far : null, got = found[j].side; if (want && (got === 'L' || got === 'R')) { sideChecked++; if (got !== want) sideWrong++; } }
    clips.push({ key, lift: tr.lift, visible: visible.length, hidden: hidden.length, hit: s.hit, counted: s.hit - s.notCounted.length, missed: s.missed.length, extra: s.extra.length,
      extraCounted: found.filter((x) => s.extra.includes(x.t) && x.result === 'counted').length, partials: partial.length, partialCounted: partial.filter(([pt]) => found.some((x) => Math.abs(x.t - pt) <= TOL && x.result === 'counted')).length,
      sideChecked, sideWrong, view: v, note: tr.note || '', tol: TOL });
    console.log(`${key.padEnd(34)} ${tr.lift.padEnd(10)} ${s.hit}/${visible.length} found, ${s.extra.length} extra${hidden.length ? ` (+${hidden.length} out of sight)` : ''}${s.notCounted.length ? ` · found but judged short/unclear ${fmt(s.notCounted)}` : ''}${s.missed.length ? ` · missed ${fmt(s.missed)}` : ''}${s.extra.length ? ` · extra ${fmt(s.extra)}` : ''}`);
  }
  if (verbose) for (const f of found) console.log(`    ${f.t.toFixed(2)}s (shown ${f.shownAt.toFixed(2)}s) ${f.side ?? ''} ${f.result} ${f.fmt(f.bottom)} → ${f.fmt(f.top)}${Number.isFinite(f.mv) ? ` · ${f.mv.toFixed(2)} limb lengths/s` : ''}`);
}
if (tot.truth) {
  console.log(`\nAll: ${tot.hit}/${tot.truth} reps found (${Math.round((100 * tot.hit) / tot.truth)}%), ${tot.extra} extra.`);
  // Full reps (not marked partial) the lifter would see counted: found, and judged 'counted'.
  console.log(`Counted as full reps: ${tot.hit - tot.nc}/${tot.truth} (${Math.round((100 * (tot.hit - tot.nc)) / tot.truth)}%), ${tot.extraCounted} extra counted.`);
  if (tot.partials) console.log(`Part-reps counted as full: ${tot.partialCounted || 0} of ${tot.partials}.`);
}
if (full) console.log('Full reps outside the marked intervals:', outside);
if (jsonOut) (await import('node:fs')).writeFileSync(jsonOut, JSON.stringify({ generator: 'evaluate-trackers', poses: dir, tol: TOL, clips, ...(full ? { full, outside } : {}) }));
