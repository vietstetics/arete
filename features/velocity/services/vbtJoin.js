// Joins the Vitruve validation pieces so every video is recognised and used (scripts/vbt-batch.mjs):
//   tracker entries  (the user's VBT tracker website: code, Vitruve + Arete numbers per rep, camera spot)
//   Arete records    (set records from the camera pages, carrying the same code and the tracked trace)
//   clips            (the original videos, the code in their name, or matched by name/size/time)
// then checks each one can be trusted, and compares rep start/end rules against the Vitruve's timing.

import { barMetrics, LIFT_THRESHOLD } from './bar3d.js';

/** A video code like BSQ-1205-3 (exercise, month+day, number that day). */
/** A rep one device missed (the tracker saves 'missed'). */
export const isMissed = (v) => /^\s*(missed|miss|x|n\/?a|-)\s*$/i.test(String(v ?? ''));
export const CODE_RE = /\b[A-Z0-9]{2,4}-\d{4}-\d{1,3}\b/;
export const codeIn = (text) => { const m = String(text || '').toUpperCase().match(CODE_RE); return m ? m[0] : null; };
export const validCode = (c) => !!c && CODE_RE.test(String(c).toUpperCase()) && codeIn(c) === String(c).toUpperCase().trim();

// ── Compact traces: heights (m) at full frame rate, small enough to keep in a set record ──
/** [{t, y}] (seconds, metres; y NaN when lost) → { t0, dt: 'ms deltas', y: '0.1 mm deltas, _ for lost' }. */
export function encodeTrace(samples) {
  if (!samples.length) return null;
  const t0 = samples[0].t; let lt = Math.round(t0 * 1000), ly = 0; const dts = [], ys = [];
  for (const s of samples) {
    const tm = Math.round(s.t * 1000); dts.push((tm - lt).toString(36)); lt = tm;
    if (Number.isFinite(s.y)) { const v = Math.round(s.y * 10000); ys.push((v - ly).toString(36)); ly = v; } else ys.push('_');
  }
  return { v: 1, t0: Math.round(t0 * 1000) / 1000, dt: dts.join(','), y: ys.join(',') };
}
export function decodeTrace(enc) {
  if (!enc || !enc.dt) return [];
  const dts = enc.dt.split(','), ys = enc.y.split(',');
  let t = Math.round(enc.t0 * 1000) - parseInt(dts[0], 36), y = 0; const out = [];
  for (let i = 0; i < dts.length; i++) {
    t += parseInt(dts[i], 36);
    if (ys[i] === '_') out.push({ t: t / 1000, y: NaN }); else { y += parseInt(ys[i], 36); out.push({ t: t / 1000, y: y / 10000 }); }
  }
  return out;
}
/** Keep full traces only on the newest `keep` records that have one (storage stays small). */
export function pruneTraces(records, keep = 40) {
  let n = 0;
  for (let i = records.length - 1; i >= 0; i--) {
    const o = records[i] && records[i].observations;
    if (o && o.heights) { if (++n > keep) { delete o.heights; o.trimmed = true; } }
  }
  return records;
}

// ── Joining ──
/** Tracker export ({ exerciseId: { sets } } or [{ id, sets }]) → one entry per video. */
export function trackerEntries(tracker) {
  const docs = Array.isArray(tracker) ? tracker.map((d) => [d.id, d]) : Object.entries(tracker || {});
  const out = [];
  for (const [exId, doc] of docs) for (const s of (doc && doc.sets) || []) out.push({ exId, ...s, code: s.code ? String(s.code).toUpperCase() : null });
  return out;
}
/**
 * entries ↔ Arete records (by code) ↔ clips ({ name, size, path }: by the code in the name, then by the
 * video's name and size as the tracker recorded them). Returns { joined, unmatchedRecords, unmatchedClips }.
 */
export function joinAll({ entries = [], records = [], clips = [] }) {
  const usedR = new Set(), usedC = new Set();
  const joined = entries.map((e) => {
    const record = e.code ? records.find((r, i) => !usedR.has(i) && r && String(r.code || '').toUpperCase() === e.code && (usedR.add(i), true)) || null : null;
    let clip = e.code ? clips.find((c, i) => !usedC.has(i) && codeIn(c.name) === e.code && (usedC.add(i), true)) : null;
    if (!clip && e.video && e.video.name) clip = clips.find((c, i) => !usedC.has(i) && c.name === e.video.name && (!Number.isFinite(e.video.size) || c.size === e.video.size) && (usedC.add(i), true));
    return { entry: e, record, clip: clip || null };
  });
  return {
    joined,
    unmatchedRecords: records.filter((r, i) => !usedR.has(i) && r && r.code),
    unmatchedClips: clips.filter((c, i) => !usedC.has(i)),
  };
}

const paired = (reps = []) => reps.filter((r) => Number(r.vitruve) > 0 && Number(r.arete) > 0);
/** Plain reasons a video can't be trusted (problems), and what's missing but not fatal (notes). */
export function intakeChecks({ entry, record, clip }, { machine = false } = {}) {
  const problems = [], notes = [];
  if (!entry.code) problems.push('No video code');
  else if (!validCode(entry.code)) problems.push(`Video code “${entry.code}” isn’t in the tracker’s format`);
  const reps = entry.reps || [];
  // A rep one device missed is marked 'missed' on its row, so the rows stay lined up; an unmarked gap means
  // the pairs after it may be off by one.
  const nV = reps.filter((r) => Number(r.vitruve) > 0).length, nA = reps.filter((r) => Number(r.arete) > 0).length;
  const marked = reps.filter((r) => isMissed(r.vitruve) || isMissed(r.arete)).length;
  const gaps = reps.map((r, i) => (!(Number(r.vitruve) > 0) && !isMissed(r.vitruve)) || (!(Number(r.arete) > 0) && !isMissed(r.arete)) ? i + 1 : 0).filter(Boolean);
  if (!paired(reps).length) problems.push('No rep has both a Vitruve and an Arete speed');
  else if (gaps.length) problems.push(`Rep${gaps.length > 1 ? 's' : ''} ${gaps.join(', ')} ha${gaps.length > 1 ? 've' : 's'} an empty speed that isn’t marked as missed (Vitruve ${nV}, Arete ${nA}), so the pairs may be off`);
  if (marked) notes.push(`${reps.filter((r) => isMissed(r.arete)).length} rep(s) the camera missed, ${reps.filter((r) => isMissed(r.vitruve)).length} the Vitruve missed`);
  const checks = entry.checks || {}, missing = ['rom', 'cable', 'view', 'reps'].filter((k) => !checks[k]);
  if (missing.length) notes.push(`Session checks not ticked: ${missing.join(', ')}`);
  if (!entry.angle || !entry.distance || !entry.height || !entry.side) notes.push('Camera spot not fully recorded');
  if (!record) notes.push('No Arete record with this code: only the typed numbers can be checked');
  else {
    if (machine && !(record.observations && record.observations.cal)) problems.push('Machine set saved without its tap calibration: the clip can’t be re-run');
    if (!(record.observations && record.observations.heights)) notes.push('No saved trace: rep-edge rules can’t be compared on this set');
  }
  if (!clip) notes.push('Clip not found on the computer yet (upload it with the Dev sheet, the code in its name)');
  return { ok: !problems.length, problems, notes };
}

// ── Rep start/end rules against the Vitruve ──
export const RULES = [
  { id: 'arete', label: `Arete now (${LIFT_THRESHOLD * 100}% of peak, tail model)`, threshold: LIFT_THRESHOLD },
  { id: 't5-notail', label: '5% of peak, no tail', threshold: 0.05, tail: 0 },
  { id: 't10', label: '10% of peak, tail model', threshold: 0.1 },
  { id: 't10-notail', label: '10% of peak, no tail', threshold: 0.1, tail: 0 },
  { id: 't15-notail', label: '15% of peak, no tail', threshold: 0.15, tail: 0 },
];
/**
 * For sets with a saved trace and Vitruve reps: every rule's speeds, paired in order with the Vitruve's.
 * items: [{ samples: [{t,y}], vitruve: [m/s…], minRom }]. Returns rules ranked by mean absolute % error.
 */
export function compareRules(items) {
  const res = RULES.map((rule) => {
    const errs = [];
    for (const it of items) {
      const opts = { minRom: it.minRom ?? 0.05, threshold: rule.threshold, ...(rule.tail === undefined ? {} : { tail: rule.tail }) };
      const reps = barMetrics(it.samples, opts).reps.filter((r) => r.ok);
      reps.forEach((r, i) => { const v = it.vitruve[i]; if (v > 0) errs.push((r.mcv / v - 1) * 100); });
    }
    const n = errs.length, bias = n ? errs.reduce((a, b) => a + b, 0) / n : NaN, mae = n ? errs.reduce((a, b) => a + Math.abs(b), 0) / n : NaN;
    return { ...rule, n, bias, mae };
  });
  return res.filter((r) => r.n).sort((a, b) => a.mae - b.mae);
}

/** Bias, 95% interval and spread (in %) of paired reps. */
export function agreementPct(pairs) {
  const p = pairs.map((x) => (x.arete / x.vitruve - 1) * 100), n = p.length;
  if (!n) return { n: 0, bias: NaN, ci: NaN, sd: NaN };
  const bias = p.reduce((a, b) => a + b, 0) / n, sd = n > 1 ? Math.sqrt(p.reduce((s, x) => s + (x - bias) ** 2, 0) / (n - 1)) : NaN;
  return { n, bias, sd, ci: n > 1 ? 1.96 * sd / Math.sqrt(n) : NaN };
}
export const pairsOf = (entry) => paired(entry.reps).map((r) => ({ vitruve: Number(r.vitruve), arete: Number(r.arete), vitruveRom: Number(r.vitruveRom), areteRom: Number(r.areteRom) }));

/**
 * What has reached Claude, set by set (Speed accuracy's "What Claude can see"). records: this phone's
 * Arete set records; sandboxTries: this phone's sandbox tries; status: the dev server's vbt-status (null
 * when not on the dev server). Every problem names the set or clip, so nothing is guessed.
 * Returns { phone, computer, problems: [{ kind, code?, text }], allGood }.
 */
export function claudeSees({ records = [], sandboxTries = [], status = null, phoneClips = [] } = {}) {
  const coded = records.filter((r) => validCode(r?.code));
  // The machine camera is only used for Vitruve checks, so its sets need a code; ordinary workout sets don't.
  const uncoded = records.filter((r) => r && !validCode(r.code) && r.source === 'machine');
  const problems = [];
  for (const r of uncoded) problems.push({ kind: 'noCode', text: `A set from ${r.at ? new Date(r.at).toLocaleString() : 'an unknown time'} has no video code, so its clip can’t be matched` });
  // Videos still on the phone (clip vault): none of them has reached Claude yet.
  for (const c of phoneClips) problems.push({ kind: 'clipOnPhone', code: c.code || undefined, text: `${c.code || 'A video with no code'}: still on this phone (tap Send everything to the computer)` });
  const phone = { sets: coded.length, uncoded: uncoded.length, sandboxTries: sandboxTries.length, clips: phoneClips.length };
  if (!status) return { phone, computer: null, problems, allGood: false };
  const exported = new Set(status.records?.codes || []);
  const clipCodes = new Map();
  for (const c of status.clips || []) for (const k of c.codes || []) clipCodes.set(k, c);
  const tracker = new Set(status.tracker?.codes || []);
  for (const r of coded) {
    const k = String(r.code).toUpperCase();
    if (!exported.has(k)) problems.push({ kind: 'notExported', code: k, text: `${k}: the set isn’t on the computer yet (tap Send everything to the computer)` });
    if (!clipCodes.has(k) && phoneClips.some((c) => c.code === k)) continue;
    if (!clipCodes.has(k)) problems.push({ kind: 'noClip', code: k, text: `${k}: no clip on the computer with this code in its name or note (send it from the phone that filmed it, or upload it with the Dev sheet into the vbt folder)` });
    else if (!clipCodes.get(k).framesRead) problems.push({ kind: 'framesNotRead', code: k, text: `${k}: the clip is there, but its frames haven’t been read yet (tap Analyse on it in the Dev sheet)` });
  }
  const mine = new Set(coded.map((r) => String(r.code).toUpperCase()));
  for (const c of status.clips || []) if (!c.codes?.length) problems.push({ kind: 'clipNoCode', text: `${c.name}: this clip has no video code in its name or note` });
  for (const k of tracker) if (!mine.has(k) && !exported.has(k)) problems.push({ kind: 'trackerOnly', code: k, text: `${k}: on the tracker, but no Arete set has this code` });
  const sbxOnComputer = new Set(status.sandbox?.codes || []);
  const sbxClips = new Set((status.sandboxClips || []).flatMap((c) => c.codes || []));
  for (const t of sandboxTries) {
    if (!sbxOnComputer.has(t.code)) problems.push({ kind: 'sandboxNotSent', code: t.code, text: `${t.code}: sandbox try not on the computer yet (Send to Claude on the sandbox page)` });
    else if (t.video && !sbxClips.has(t.code)) problems.push({ kind: 'sandboxNoClip', code: t.code, text: `${t.code}: the try’s numbers are there, but not its video` });
  }
  const computer = {
    setsExported: status.records?.count ?? 0, exportedAt: status.records?.exportedAt || null,
    clips: (status.clips || []).length, clipsRead: (status.clips || []).filter((c) => c.framesRead).length,
    trackerSets: status.tracker?.sets ?? 0, trackerAt: status.tracker?.at || null,
    sandboxTries: status.sandbox?.tries ?? 0, sandboxClips: (status.sandboxClips || []).length,
    reportAt: status.report?.at || null,
  };
  return { phone, computer, problems, allGood: problems.length === 0 };
}
