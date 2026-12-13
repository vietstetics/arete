#!/usr/bin/env node
// What Claude reads back from the calibration dashboard (calibrate.html), once the phone has sent everything
// with "Send to computer":
//   test-videos/vbt/arete-records.json      calibrationSets: setup, ARETE's original reps, Vitruve readings,
//                                           matching, false and missed reps, errors, versions, notes
//   test-videos/vbt/calibration/<id>.json   each set's raw record: full trace, taps, clip offset
//   test-videos/vbt/<clip> + .note.txt      the original video (the note holds its record id and code)
//
//   npm run calibration:report                     every set, newest first, then totals per exercise
//   npm run calibration:report -- --set CAL-1211-3 one set in full (code or calibration set id)
//   npm run calibration:report -- --json           the joined data as JSON
//   --dir <folder>                                 another test-videos folder (default DEV_VIDEOS_DIR or test-videos)
//
// Read-only: nothing here changes the tracker, the algorithm or the saved sets.

import { readFile, readdir } from 'node:fs/promises';
import { join, extname, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const root = resolve(opt('--dir') || process.env.DEV_VIDEOS_DIR || 'test-videos');
const vbt = join(root, 'vbt');
const VIDEO = new Set(['.mp4', '.mov', '.webm', '.m4v']);

const readJson = async (f) => JSON.parse(await readFile(f, 'utf8'));
const fin = Number.isFinite;
const f2 = (v) => (fin(v) ? v.toFixed(2) : '—');
const f3 = (v) => (fin(v) ? v.toFixed(3) : '—');
const pct = (v) => (fin(v) ? Math.round(v * 100) + '%' : '—');

export async function loadCalibration(dir = vbt) {
  const recs = await readJson(join(dir, 'arete-records.json')).catch(() => null);
  const sets = Array.isArray(recs?.calibrationSets) ? recs.calibrationSets : [];
  const raw = new Map();
  for (const f of await readdir(join(dir, 'calibration')).catch(() => [])) {
    if (!f.endsWith('.json')) continue;
    const e = await readJson(join(dir, 'calibration', f)).catch(() => null);
    if (e?.id) raw.set(e.id, e);
  }
  const clips = [];
  for (const f of await readdir(dir).catch(() => [])) {
    if (!VIDEO.has(extname(f).toLowerCase())) continue;
    let note = null;
    try { note = JSON.parse(await readFile(join(dir, f.slice(0, -extname(f).length) + '.note.txt'), 'utf8')); } catch {}
    clips.push({ file: join(dir, f), name: f, recordId: note?.recordId || null, code: note?.code || null });
  }
  const joined = sets.map((s) => {
    const clip = clips.find((c) => s.recordId && c.recordId === s.recordId) || clips.find((c) => s.code && (c.code === s.code || c.name.startsWith(s.code + ' '))) || null;
    return { set: s, raw: raw.get(s.recordId) || null, clip };
  }).sort((a, b) => b.set.createdAt - a.set.createdAt);
  return { dir, exportedAt: recs?.exportedAt || null, found: !!recs, joined };
}

function setText({ set: s, raw, clip }) {
  const sm = s.summary || {}, lines = [];
  lines.push(`${s.code || s.id}  ${s.exercise || s.exerciseId}  ${s.weightKg ?? '—'} kg  pulley ${s.pulley}  Vitruve on ${s.attachment}  rev ${s.revision}  ${new Date(s.createdAt).toISOString()}`);
  lines.push(`  reps: ${sm.actual} actual, ${sm.detected} detected, ${sm.matched} matched, ${sm.falseReps} false, ${sm.missedReps} missed; precision ${pct(sm.precision)}, recall ${pct(sm.recall)}`);
  lines.push(`  velocity (matched genuine reps): MAE ${f3(sm.maeMs)} m/s, MAPE ${fin(sm.mapePct) ? sm.mapePct.toFixed(1) + '%' : '—'}, RMSE ${f3(sm.rmseMs)} m/s, bias ${f3(sm.biasMs)} m/s (ARETE − Vitruve)`);
  if (!s.comparable) lines.push(`  not comparable: ${s.comparableWhy}`);
  lines.push('  rep  kind      video s  ARETE  Vitruve   diff   err%  status');
  for (const r of s.rows || []) {
    lines.push(`  ${String(r.actualN ?? '×').padStart(3)}  ${(r.kind === 'detected' ? `det ${r.n ?? ''}` : r.kind === 'uncounted' ? `seen ${r.n ?? ''}` : 'missed').padEnd(8)}  ${(fin(r.videoT) ? r.videoT.toFixed(2) : '—').padStart(7)}  ${f2(r.arete).padStart(5)}  ${f2(r.vitruve).padStart(7)}  ${(fin(r.diff) ? (r.diff > 0 ? '+' : '') + r.diff.toFixed(3) : '—').padStart(6)}  ${(fin(r.errPct) ? r.errPct.toFixed(1) : '—').padStart(5)}  ${r.status}${r.reason ? ' (' + r.reason + ')' : ''}`);
  }
  if (s.uncounted?.length) lines.push(`  not counted by ARETE: ${s.uncounted.map((u) => `${fin(u.videoT) ? u.videoT.toFixed(2) + ' s' : '?'} ${u.result}${u.why ? ' ' + u.why : ''}`).join('; ')}`);
  lines.push(`  algorithm: ${s.algorithm?.measurementVersion || '—'}, tracker ${JSON.stringify(s.algorithm?.tracker || null)}, ${fin(s.algorithm?.fps) ? s.algorithm.fps.toFixed(1) + ' fps' : '—'}; profile ${s.trackingProfile ? JSON.stringify(s.trackingProfile) : '—'}`);
  if (s.notes) lines.push(`  notes: ${s.notes}`);
  lines.push(`  raw trace: ${raw ? `calibration/${raw.id}.json (clip offset ${raw.clipT0 ?? 0} s)` : 'not on the computer yet'}`);
  lines.push(`  video: ${clip ? clip.file : 'not on the computer yet'}${clip ? '  (replay: open it and seek to each rep’s video time)' : ''}`);
  return lines.join('\n');
}

function totals(joined) {
  const by = new Map();
  for (const { set: s } of joined) {
    const t = by.get(s.exerciseId) || { exercise: s.exercise || s.exerciseId, sets: 0, actual: 0, detected: 0, falseReps: 0, missedReps: 0, d: [] };
    t.sets++; t.actual += s.summary?.actual || 0; t.detected += s.summary?.detected || 0; t.falseReps += s.summary?.falseReps || 0; t.missedReps += s.summary?.missedReps || 0;
    for (const r of s.rows || []) if (r.status === 'valid') t.d.push({ diff: r.arete - r.vitruve, pct: Math.abs(r.arete - r.vitruve) / r.vitruve * 100 });
    by.set(s.exerciseId, t);
  }
  return [...by.values()].map((t) => {
    const n = t.d.length, mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const tp = t.detected - t.falseReps;
    return { exercise: t.exercise, sets: t.sets, matched: n, precision: t.detected ? tp / t.detected : null, recall: t.actual ? tp / t.actual : null,
      maeMs: n ? mean(t.d.map((x) => Math.abs(x.diff))) : null, mapePct: n ? mean(t.d.map((x) => x.pct)) : null,
      rmseMs: n ? Math.sqrt(mean(t.d.map((x) => x.diff * x.diff))) : null, biasMs: n ? mean(t.d.map((x) => x.diff)) : null };
  });
}

// Calibration fit per exercise and Vitruve setup (pulley + where it's clipped are never pooled): the factor k in
// Vitruve ≈ k × ARETE, how well it fits, and, with 2+ sets, its error on each set left out of the fit. Computed
// for reading only; nothing here changes ARETE's speeds. Ready = 50+ reps from 3+ sets (the validation minimum).
export function fits(joined) {
  const by = new Map();
  for (const { set: s } of joined) {
    if (s.synthetic || s.trackingProfile?.matches === false || s.trackingProfile?.speedOff) continue;
    // In particular, side-on and rear-view dips use different algorithms.
    const mode = s.algorithm?.lift ?? null;
    const key = JSON.stringify([s.exerciseId, s.pulley, s.attachment, s.measured, mode, s.algorithm?.source, s.algorithm?.measurementVersion]);
    const g = by.get(key) || { exercise: s.exercise || s.exerciseId, pulley: s.pulley, attachment: s.attachment, measured: s.measured, mode, sets: new Map() };
    const pairs = (s.rows || []).filter((r) => {
      const d = s.detected?.[r.detIdx];
      return r.status === 'valid' && !d?.excluded && d?.viewOk !== false && fin(r.arete) && fin(r.vitruve) && r.arete > 0 && r.vitruve > 0;
    }).map((r) => [r.arete, r.vitruve]);
    if (pairs.length) g.sets.set(s.code || s.id, pairs);
    by.set(key, g);
  }
  const kOf = (ps) => ps.reduce((a, [x, y]) => a + x * y, 0) / ps.reduce((a, [x]) => a + x * x, 0);
  const mae = (ps, k = 1) => ps.reduce((a, [x, y]) => a + Math.abs(k * x - y), 0) / ps.length;
  return [...by.values()].filter((g) => g.sets.size).map((g) => {
    const all = [...g.sets.values()].flat(), n = all.length, k = kOf(all);
    const mx = all.reduce((a, [x]) => a + x, 0) / n, my = all.reduce((a, [, y]) => a + y, 0) / n;
    const sxy = all.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0), sxx = all.reduce((a, [x]) => a + (x - mx) ** 2, 0), syy = all.reduce((a, [, y]) => a + (y - my) ** 2, 0);
    const held = g.sets.size > 1 ? [...g.sets].map(([code, ps]) => {
      const rest = [...g.sets].filter(([c]) => c !== code).flatMap(([, p]) => p), kr = kOf(rest);
      return { code, n: ps.length, k: kr, maeRaw: mae(ps), maeCal: mae(ps, kr) };
    }) : [];
    return { exercise: g.exercise, mode: g.mode, pulley: g.pulley, attachment: g.attachment, measured: g.measured, sets: g.sets.size, reps: n, k,
      r: sxx && syy ? sxy / Math.sqrt(sxx * syy) : null, maeRaw: mae(all), maeCal: mae(all, k), held, ready: n >= 50 && g.sets.size >= 3 };
  });
}

async function main() {
  const data = await loadCalibration();
  if (!data.found) { console.log(`No calibration data in ${data.dir} yet. On the phone: Calibrate → Send to computer (home Wi-Fi, dev server running).`); return; }
  const want = opt('--set');
  const list = want ? data.joined.filter((j) => j.set.code === want || j.set.id === want) : data.joined;
  if (args.includes('--json')) { console.log(JSON.stringify({ exportedAt: data.exportedAt, sets: list, totals: totals(list) }, null, 2)); return; }
  if (want && !list.length) { console.log(`No calibration set ${want}.`); process.exitCode = 1; return; }
  console.log(`Calibration sets in ${data.dir} (phone export ${data.exportedAt || 'unknown'}): ${list.length}\n`);
  for (const j of list) console.log(setText(j) + '\n');
  if (!want && list.length) {
    console.log('Per exercise (genuine matched reps only):');
    for (const t of totals(list)) console.log(`  ${t.exercise}: ${t.sets} sets, ${t.matched} matched reps, precision ${pct(t.precision)}, recall ${pct(t.recall)}, MAE ${f3(t.maeMs)} m/s, MAPE ${fin(t.mapePct) ? t.mapePct.toFixed(1) + '%' : '—'}, RMSE ${f3(t.rmseMs)}, bias ${f3(t.biasMs)}`);
    console.log('\nCalibration fit, Vitruve ≈ k × ARETE (computed, not applied):');
    for (const f of fits(list)) {
      console.log(`  ${f.exercise} · ARETE ${f.measured || '?'}${f.mode ? ' (' + f.mode + ')' : ''} vs Vitruve on ${f.attachment}, pulley ${f.pulley}: ${f.reps} reps, ${f.sets} set${f.sets === 1 ? '' : 's'}; k ${f3(f.k)}, r ${f2(f.r)}; MAE ${f3(f.maeRaw)} → ${f3(f.maeCal)} m/s fitted${f.ready ? '' : ' · too few to calibrate (needs 50+ reps from 3+ sets)'}`);
      for (const h of f.held) console.log(`      ${h.code} left out: k ${f3(h.k)} from the others; its MAE ${f3(h.maeRaw)} → ${f3(h.maeCal)} m/s`);
    }
  }
}
if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('calibration-report.mjs')) main();
