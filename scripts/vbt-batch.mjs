// The Vitruve batch: every video recognised and used.
// Joins the VBT tracker's entries (test-videos/vbt/tracker.json, pulled by Claude: scripts/vbt-pull.md), Arete's
// set records (test-videos/vbt/arete-records.json, from Speed accuracy → "Export for Claude") and the clips in
// test-videos/ (the video code in the name, or matched by the name and size the tracker recorded), checks each
// video can be trusted, compares rep start/end rules with the Vitruve's timing, and writes
// test-videos/vbt/REPORT.md.
//
//   node scripts/vbt-batch.mjs            join, check, compare, report
//   node scripts/vbt-batch.mjs --rerun    also re-run machine clips through the machine camera (headless Chrome)
//
// Personal clips test the method; they never become anyone else's defaults.
import { readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve, extname, sep, relative } from 'node:path';
import { trackerEntries, joinAll, intakeChecks, compareRules, decodeTrace, agreementPct, pairsOf, isMissed, velocityStats, countStats, rejectedStats, splitOf, repRows, toCsv, diagnoseErrors, MAE_TARGET, MIN_VERDICT_PAIRS } from '../features/velocity/services/vbtJoin.js';
import { vbtExercise } from '../features/velocity/data/vbtExercises.js';
import { minRomFor } from '../features/velocity/services/machineSet.js';

// VBT_DIR / VBT_VIDEOS point it elsewhere (dry runs); by default the user's test-videos.
const root = resolve('.'), dir = resolve(process.env.VBT_DIR || 'test-videos/vbt'), videos = resolve(process.env.VBT_VIDEOS || 'test-videos');
const RERUN = process.argv.includes('--rerun');
const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const readJson = async (f, d) => { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return d; } };

async function listClips(d) {
  const out = [];
  let items = []; try { items = await readdir(d, { withFileTypes: true }); } catch { return out; }
  for (const it of items) {
    if (it.name.startsWith('.')) continue;
    const p = join(d, it.name);
    if (it.isDirectory()) out.push(...await listClips(p));
    else if (VIDEO.has(extname(it.name).toLowerCase())) out.push({ name: it.name, size: (await stat(p)).size, path: p });
  }
  return out;
}

const METHOD = { bar: 'Plate on a bar', stack: 'Weight stack', sled: 'Sled / belt', lever: 'Lever (plate horn)', free: 'Free weight in an arc', body: 'Bodyweight (belt)', none: 'Not by speed' };
const f1 = (v) => Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(2) + '%' : '–';
const ms = (v) => Number.isFinite(v) ? (v > 0 ? '+' : '') + v.toFixed(3) : '–'; // m/s, signed
const abs3 = (v) => Number.isFinite(v) ? v.toFixed(3) : '–'; // m/s, never negative (MAE, RMSE)
const pc = (x) => Number.isFinite(x) ? (x * 100).toFixed(1) + '%' : '–';
const row = (cells) => '| ' + cells.join(' | ') + ' |';

export async function runBatch({ rerun = RERUN } = {}) {
  await mkdir(dir, { recursive: true });
  const tracker = await readJson(join(dir, 'tracker.json'), null);
  const arete = await readJson(join(dir, 'arete-records.json'), { records: [] });
  // Vitruve clips live in test-videos/vbt (Dev sheet uploads, and clips pulled from the tracker into vbt/clips);
  // older training clips and the sandbox are left out. VBT_VIDEOS (dry runs) points straight at a clip folder.
  const clips = await listClips(process.env.VBT_VIDEOS ? videos : join(videos, 'vbt'));
  const entries = tracker ? trackerEntries(tracker) : [];
  const { joined, unmatchedRecords, unmatchedClips } = joinAll({ entries, records: arete.records || [], clips });

  const accepted = [], rejected = [], notes = [];
  for (const j of joined) {
    const ex = vbtExercise(j.entry.exId);
    const chk = intakeChecks(j, { machine: ex?.camera === 'machine' });
    (chk.ok ? accepted : rejected).push({ ...j, ex, chk });
    if (chk.ok && chk.notes.length) notes.push({ ...j, ex, chk });
  }

  // Agreement, split by exercise, method, camera spot; spot checks separately.
  const group = (keyFn) => { const m = new Map(); for (const a of accepted) { const k = keyFn(a); if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(...pairsOf(a.entry)); } return m; };
  // The stack/bar/belt comparison: an exercise's own sets, not variations, calibration sets or handle checks.
  const main = (a) => !a.entry.spot && a.entry.kind !== 'calibration' && a.entry.clip !== 'handle';
  const own = accepted.filter(main);
  const handSets = accepted.filter((a) => !a.entry.spot && a.entry.kind !== 'calibration' && a.entry.clip === 'handle');
  const calSets = accepted.concat(rejected).filter((a) => a.entry.kind === 'calibration');
  const byEx = new Map(); for (const a of own) { const k = a.ex?.name || a.entry.exId; if (!byEx.has(k)) byEx.set(k, { pairs: [], videos: 0, days: new Set(), sessions: new Set(), reps: 0, missed: 0 }); const g = byEx.get(k); g.reps += (a.entry.reps || []).length; g.missed += (a.entry.reps || []).filter((x) => isMissed(x.arete)).length; g.pairs.push(...pairsOf(a.entry)); g.videos++; g.days.add(a.entry.date); g.sessions.add(`${a.entry.date}#${a.entry.visit || 1}`); }
  const byMethod = group((a) => !main(a) ? null : METHOD[a.ex?.how] || 'Unknown');
  const bySpot = group((a) => !main(a) ? null : a.entry.angle ? `${a.entry.angle} · ${a.entry.distance || '?'} · ${a.entry.height || '?'}` : null);
  const spots = group((a) => a.entry.spot ? `${a.ex?.name || a.entry.exId} → ${a.entry.spot}` : null);

  // Distance vs timing, from range of motion.
  const split = (pairs) => { const p = pairs.filter((x) => x.vitruveRom > 0 && x.areteRom > 0); if (p.length < 5) return null;
    const avg = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
    return { n: p.length, dist: avg(p.map((x) => (x.areteRom / x.vitruveRom - 1) * 100)), time: avg(p.map((x) => ((x.areteRom / x.arete) / (x.vitruveRom / x.vitruve) - 1) * 100)) }; };

  // Rep start/end rules from saved traces.
  const ruleItems = (filter) => accepted.filter(filter).filter((a) => a.record?.observations?.heights).map((a) => ({
    samples: decodeTrace(a.record.observations.heights),
    vitruve: (a.entry.reps || []).map((r) => Number(r.vitruve)).filter((v) => v > 0),
    minRom: a.ex?.camera === 'machine' ? minRomFor(a.entry.exId) : 0.12,
  }));
  const rulesAll = compareRules(ruleItems(() => true));

  // Re-run machine clips with their saved taps: same answer as the set (consistency), and against the Vitruve.
  const reruns = [];
  if (rerun) reruns.push(...await rerunMachine(accepted.filter((a) => a.clip && a.record?.observations?.cal && a.ex?.camera === 'machine')));

  // ── Report ──
  const L = [];
  L.push(`# Vitruve batch report`, '', `${new Date().toISOString().slice(0, 16).replace('T', ' ')} · ${entries.length} tracker videos · ${(arete.records || []).filter((r) => r.code).length} Arete sets with a code · ${clips.length} clips on the computer`, '');
  if (!tracker) L.push('**No tracker.json yet.** Ask Claude to pull the tracker (scripts/vbt-pull.md).', '');
  L.push(`## Videos`, '', `- **Used:** ${accepted.length}`, `- **Rejected:** ${rejected.length}`, `- **Arete sets with a code but no tracker entry:** ${unmatchedRecords.length}`, `- **Clips not matched to any entry:** ${unmatchedClips.length}`, '');
  if (rejected.length) { L.push('### Rejected (fix these, or re-film)', ''); for (const r of rejected) L.push(`- **${r.entry.code || 'no code'}** · ${r.ex?.name || r.entry.exId} · ${r.entry.date || ''}: ${r.chk.problems.join('; ')}`); L.push(''); }
  if (notes.length) { L.push('### Used, with gaps worth closing', ''); for (const r of notes) L.push(`- **${r.entry.code}** · ${r.ex?.name || r.entry.exId}: ${r.chk.notes.join('; ')}`); L.push(''); }
  if (unmatchedClips.length) { L.push('### Clips with no tracker entry', ''); for (const c of unmatchedClips.slice(0, 40)) L.push(`- ${relative(videos, c.path)}`); L.push(''); }

  // The accuracy target (MAE ≤ MAE_TARGET m/s) is judged on validation sessions only: tuning sessions are the
  // ones rules and constants may be chosen on (splitOf: a fixed third of sessions held out).
  const verdictText = (v) => v.verdict === 'few' ? `no verdict (${v.n} of ${MIN_VERDICT_PAIRS} reps)` : v.verdict === 'met' ? `MAE within ${MAE_TARGET} m/s` : `MAE over ${MAE_TARGET} m/s`;
  const loaText = (v) => Number.isFinite(v.sd) ? `${ms(v.loa[0])} to ${ms(v.loa[1])}` : '–';
  const vRow = (label, pairs) => { const v = velocityStats(pairs); return row([label, v.n, ms(v.bias), abs3(v.mae), abs3(v.rmse), loaText(v), Number.isFinite(v.maePct) ? v.maePct.toFixed(1) + '%' : '–', verdictText(v)]); };
  L.push('## Accuracy against the Vitruve', '', `Target: mean absolute error ≤ ${MAE_TARGET} m/s, judged on validation sessions only. Speeds in m/s; the limits of agreement are Bland–Altman 95% (bias ± 1.96 SD of the differences).`, '',
    row(['Sessions', 'Paired reps', 'Bias', 'MAE', 'RMSE', '95% limits of agreement', 'MAE (% of Vitruve)', 'Verdict']), row(Array(8).fill('---')),
    vRow('Validation (held out)', own.filter((a) => splitOf(a.entry) === 'validation').flatMap((a) => pairsOf(a.entry))),
    vRow('Tuning', own.filter((a) => splitOf(a.entry) === 'tuning').flatMap((a) => pairsOf(a.entry))),
    vRow('All', own.flatMap((a) => pairsOf(a.entry))), '');
  const cs = countStats(own.map((a) => ({ rows: a.entry.reps || [], counted: Number.isFinite(a.record?.counted) ? a.record.counted : null })));
  const rj = rejectedStats(own.map((a) => a.record).filter(Boolean));
  L.push('## Rep counting', '', `- **Reps done:** ${cs.reps} in ${cs.sets} sets`, `- **Missed by the camera:** ${cs.missed} (${pc(cs.missedRate)})`,
    `- **Extra reps counted:** ${cs.extra} (${pc(cs.falsePositiveRate)} of Arete's count; seen only on the ${cs.withRecord} sets with an Arete record)`,
    `- **Sets counted exactly:** ${cs.exact} of ${cs.withRecord} with a record (${pc(cs.exactRate)})`,
    `- **Counted reps without a trusted speed:** ${rj.noSpeed + rj.badView} of ${rj.counted} (${Number.isFinite(rj.pct) ? rj.pct.toFixed(1) + '%' : '–'}: ${rj.noSpeed} with no speed, ${rj.badView} filmed from a spot that can't read this lift)`, '');

  L.push('## Per exercise', '', row(['Exercise', 'Videos', 'Sessions · days', 'Paired reps', 'Average (Arete vs Vitruve)', '95% range of the average', 'Single reps (SD)', 'MAE (m/s)', '95% limits (m/s)', 'Distance', 'Timing', 'Camera missed']), row(Array(12).fill('---')));
  for (const [k, g] of [...byEx].sort((a, b) => b[1].pairs.length - a[1].pairs.length)) { const a = agreementPct(g.pairs), v = velocityStats(g.pairs), s = split(g.pairs); L.push(row([k, g.videos, `${g.sessions.size} · ${g.days.size}`, a.n, f1(a.bias), Number.isFinite(a.ci) ? '±' + a.ci.toFixed(2) + '%' : '–', Number.isFinite(a.sd) ? a.sd.toFixed(1) + '%' : '–', abs3(v.mae), loaText(v), s ? f1(s.dist) : '–', s ? f1(s.time) : '–', g.reps ? `${g.missed} of ${g.reps} (${(g.missed / g.reps * 100).toFixed(1)}%)` : '–'])); }
  L.push('', '## Per measuring method', '', row(['Method', 'Paired reps', 'Average', 'Single reps (SD)']), row(Array(4).fill('---')));
  for (const [k, p] of byMethod) { const a = agreementPct(p); L.push(row([k, a.n, f1(a.bias), Number.isFinite(a.sd) ? a.sd.toFixed(1) + '%' : '–'])); }
  L.push('', '## Per camera spot', '', row(['Angle · distance · height', 'Paired reps', 'Average', 'Single reps (SD)', 'Camera missed']), row(Array(5).fill('---')));
  const spotMiss = new Map(); for (const a of own) { if (!a.entry.angle) continue; const k = `${a.entry.angle} · ${a.entry.distance || '?'} · ${a.entry.height || '?'}`; const m = spotMiss.get(k) || { reps: 0, missed: 0 }; m.reps += (a.entry.reps || []).length; m.missed += (a.entry.reps || []).filter((x) => isMissed(x.arete)).length; spotMiss.set(k, m); }
  for (const [k, p] of bySpot) { const a = agreementPct(p), m = spotMiss.get(k); L.push(row([k, a.n, f1(a.bias), Number.isFinite(a.sd) ? a.sd.toFixed(1) + '%' : '–', m?.reps ? `${m.missed} of ${m.reps}` : '–'])); }
  if (handSets.length) {
    L.push('', '## Hand speed (Vitruve on the handle, tripod)', '', row(['Exercise', 'Videos', 'Paired reps', 'Average (Arete vs Vitruve)', 'Single reps (SD)']), row(Array(5).fill('---')));
    const byH = new Map(); for (const a of handSets) { const k = a.ex?.name || a.entry.exId; if (!byH.has(k)) byH.set(k, { pairs: [], videos: 0 }); byH.get(k).pairs.push(...pairsOf(a.entry)); byH.get(k).videos++; }
    for (const [k, g] of byH) { const a = agreementPct(g.pairs); L.push(row([k, g.videos, a.n, f1(a.bias), Number.isFinite(a.sd) ? a.sd.toFixed(1) + '%' : '–'])); }
  }
  if (calSets.length) {
    L.push('', '## Calibration sets (machine maps: not counted in the agreement)', '');
    const byC = new Map(); for (const a of calSets) { const k = a.ex?.name || a.entry.exId; byC.set(k, [...(byC.get(k) || []), a.entry.code || 'no code']); }
    for (const [k, codes] of byC) L.push(`- **${k}:** ${codes.length} (${codes.join(', ')})${codes.length < 2 ? ' · film at least 2' : ''}`);
  }
  if (spots.size) { L.push('', '## Variations (1 set each: does the transfer hold?)', '', row(['Covered by → exercise', 'Paired reps', 'Average', 'Verdict']), row(Array(4).fill('---')));
    for (const [k, p] of spots) { const a = agreementPct(p); L.push(row([k, a.n, f1(a.bias), a.n < 3 ? `${a.n} reps (film 1 set)` : Math.abs(a.bias) <= 2 ? 'Transfers' : 'Own entry needed'])); } }
  L.push('', '## Rep start/end rule against the Vitruve', '');
  if (rulesAll.length) { L.push(row(['Rule', 'Reps', 'Average', 'Mean |error|']), row(Array(4).fill('---'))); for (const r of rulesAll) L.push(row([r.label, r.n, f1(r.bias), r.mae.toFixed(2) + '%'])); L.push('', `Best match so far: **${rulesAll[0].label}**. Only switch rules once this holds on sessions it wasn't chosen on.`); }
  else L.push('No saved traces yet: they come with sets filmed after this update (the code field on the camera pages).');
  if (reruns.length) { L.push('', '## Machine clips re-run from their saved taps', '', row(['Video', 'Reps (set → re-run)', 'Same answer (max diff)', 'Re-run vs Vitruve']), row(Array(4).fill('---'))); for (const r of reruns) L.push(row([r.code, `${r.setReps} → ${r.rerunReps}`, r.maxDiff, r.vsVitruve])); }

  // Systematic errors (stage 8), diagnosed on tuning sessions only: the held-out sessions judge a fix, never choose it.
  const diag = diagnoseErrors(own.filter((a) => splitOf(a.entry) === 'tuning').flatMap((a) => repRows(a.entry, a.record, a.ex?.name)));
  L.push('', '## Systematic errors (tuning sessions only)', '', ...diag.findings.map((x) => `- ${x}`), '');
  if (diag.fit) L.push(`Arete = ${diag.fit.intercept.toFixed(3)} + ${diag.fit.slope.toFixed(3)} × Vitruve over ${diag.n} reps (${diag.fit.speedRange[0].toFixed(2)}–${diag.fit.speedRange[1].toFixed(2)} m/s), residual SD ${diag.fit.residualSd.toFixed(3)} m/s.`, '');
  if (diag.factors.length) {
    L.push(row(['Factor', 'Share of the spread (η²)', 'Groups (bias · MAE · reps)']), row(Array(3).fill('---')));
    for (const fx of diag.factors) L.push(row([fx.factor, `${Math.round(fx.eta2 * 100)}%`, fx.groups.map((g) => `${g.value}: ${f1(g.biasPct)} · ${g.maePct.toFixed(1)}% · ${g.n}`).join('; ')]));
    L.push('', 'A factor only counts once its groups have 5+ reps each. A big share with few sessions can still be chance: confirm on the validation sessions.');
  }

  // What to fix next, from the numbers.
  const fixes = [];
  if (['proportional', 'constant', 'both', 'bias'].includes(diag.kind)) fixes.push(diag.findings[0]);
  const all = agreementPct(own.flatMap((a) => pairsOf(a.entry)));
  const sAll = split(own.flatMap((a) => pairsOf(a.entry)));
  if (sAll && Math.max(Math.abs(sAll.dist), Math.abs(sAll.time)) >= 0.5) fixes.push(Math.abs(sAll.dist) >= Math.abs(sAll.time) ? `Distance reads ${f1(sAll.dist)}: scale (plate size, lens field of view, tap distance)` : `Timing reads ${f1(sAll.time)}: where reps start and end (see the rule table)`);
  if (rulesAll.length && rulesAll[0].id !== 'arete') fixes.push(`The Vitruve's timing matches "${rulesAll[0].label}" better than Arete's rule (${rulesAll[0].mae.toFixed(2)}% vs ${(rulesAll.find((r) => r.id === 'arete')?.mae ?? NaN).toFixed(2)}%)`);
  const worstSpot = [...bySpot].map(([k, p]) => [k, agreementPct(p)]).filter(([, a]) => a.n >= 20).sort((a, b) => Math.abs(b[1].bias) - Math.abs(a[1].bias))[0];
  if (worstSpot && Math.abs(worstSpot[1].bias) > 1) fixes.push(`Camera spot "${worstSpot[0]}" reads ${f1(worstSpot[1].bias)}: the tracker isn't yet placement-proof there`);
  const worstEx = [...byEx].map(([k, g]) => [k, agreementPct(g.pairs)]).filter(([, a]) => a.n >= 20).sort((a, b) => Math.abs(b[1].bias) - Math.abs(a[1].bias))[0];
  if (worstEx && Math.abs(worstEx[1].bias) > 1) fixes.push(`${worstEx[0]} reads ${f1(worstEx[1].bias)} overall`);
  // Body sandbox (body-sandbox.html): each definition, its best camera spot, and every try with its clip.
  const sandbox = await readJson(join(videos, 'sandbox', 'sandbox.json'), null);
  if (sandbox) {
    const sbxClips = await listClips(join(videos, 'sandbox'));
    L.push('', '## Body sandbox (no weight: what the camera sees each joint do)', '', row(['Exercise / action', 'Joint(s)', 'Camera spot', 'Tries', 'Best seen', 'Range · peak speed (best try)']), row(Array(6).fill('---')));
    const keys = [...new Set([...Object.keys(sandbox.definitions || {}), ...(sandbox.tries || []).map((t) => t.key)])];
    for (const k of keys) {
      const d = sandbox.definitions?.[k], tries = (sandbox.tries || []).filter((t) => t.key === k);
      const best = tries.slice().sort((a, b) => (b.result?.score ?? 0) - (a.result?.score ?? 0))[0];
      const m = best?.result?.marked?.[0];
      L.push(row([k.replace(/^(ex|act):/, ''), (d?.joints || best?.joints || []).join(' + ') + (d ? '' : ' (not saved)'), d?.view || best?.view || '', tries.length, best ? Math.round((best.result?.score ?? 0) * 100) + '%' : '', m ? `${m.rangeDeg}° · ${m.peakDegPerSec}°/s` : '']));
    }
    const noClip = (sandbox.tries || []).filter((t) => t.video && !sbxClips.some((c) => c.name.toUpperCase().includes(t.code)));
    L.push('', `${(sandbox.tries || []).length} tries, ${sbxClips.length} sandbox clips on the computer.${noClip.length ? ' Tries whose video isn’t here: ' + noClip.map((t) => t.code).join(', ') + '.' : ''}`);
  }
  L.push('', '## Top things to fix next', '', ...(fixes.length ? fixes.slice(0, 3).map((x, i) => `${i + 1}. ${x}`) : [all.n ? 'Nothing stands out yet: keep filming across camera spots.' : 'No paired reps yet.']), '');
  await writeFile(join(dir, 'REPORT.md'), L.join('\n'));
  // Every rep, for checking by hand or in a spreadsheet: both devices' numbers, the camera spot, how Arete
  // measured and how sure it was, and which side of the tuning/validation split its session is on.
  await writeFile(join(dir, 'reps.csv'), toCsv(accepted.concat(rejected).flatMap((a) => repRows(a.entry, a.record, a.ex?.name))));
  return { accepted: accepted.length, rejected: rejected.length, unmatchedRecords: unmatchedRecords.length, unmatchedClips: unmatchedClips.length, rules: rulesAll, reruns, report: join(dir, 'REPORT.md'), csv: join(dir, 'reps.csv') };
}

async function rerunMachine(list) {
  if (!list.length) return [];
  const { default: puppeteer } = await import('puppeteer-core');
  const clipsById = new Map(list.map((a, i) => [String(i), a.clip.path]));
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://local');
    try {
      if (u.pathname.startsWith('/__clip/')) { const p = clipsById.get(u.pathname.slice(8)); res.setHeader('Content-Type', 'video/mp4'); res.end(await readFile(p)); return; }
      const path = resolve(root, '.' + decodeURIComponent(u.pathname));
      if (!path.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      res.setHeader('Content-Type', ({ '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' })[extname(path)] || 'application/octet-stream');
      res.end(await readFile(path));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const out = [];
  try {
    for (const [i, a] of list.entries()) {
      const page = await browser.newPage();
      await page.evaluateOnNewDocument(() => { let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } }); localStorage.setItem('arete_session', JSON.stringify({ email: 'batch@example.test' })); });
      await page.goto(`${base}/machine-cam.html`, { waitUntil: 'load' });
      let res = null;
      try { res = await page.evaluate((url, cal, ex) => window.__machine.runFile(url, cal, ex).then((r) => ({ reps: r.reps.filter((x) => x.ok).map((x) => x.mcv) })), `/__clip/${i}`, a.record.observations.cal, a.entry.exId); } catch (e) { res = { error: String(e.message || e) }; }
      await page.close();
      const setReps = (a.record.reps || []).filter((r) => r.velocity === 'ok').map((r) => r.mcvOwn ?? r.mcv);
      const vit = (a.entry.reps || []).map((r) => Number(r.vitruve)).filter((v) => v > 0);
      const re = res.reps || [];
      const diffs = re.map((v, k) => Number.isFinite(setReps[k]) ? Math.abs(v / setReps[k] - 1) * 100 : NaN).filter(Number.isFinite);
      const vs = re.map((v, k) => vit[k] > 0 ? (v / vit[k] - 1) * 100 : NaN).filter(Number.isFinite);
      out.push({ code: a.entry.code, setReps: setReps.length, rerunReps: res.error ? 'error' : re.length, maxDiff: diffs.length ? Math.max(...diffs).toFixed(2) + '%' : (res.error || '–'), vsVitruve: vs.length ? f1(vs.reduce((s, v) => s + v, 0) / vs.length) : '–' });
    }
  } finally { await browser.close(); server.close(); }
  return out;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}` || process.argv[1].endsWith('vbt-batch.mjs')) {
  const r = await runBatch();
  console.log(`Used ${r.accepted}, rejected ${r.rejected}; unmatched Arete sets ${r.unmatchedRecords}, unmatched clips ${r.unmatchedClips}.`);
  if (r.rules.length) console.log(`Best rep-edge rule so far: ${r.rules[0].label} (${r.rules[0].mae.toFixed(2)}%)`);
  if (r.reruns.length) for (const x of r.reruns) console.log(`Re-run ${x.code}: ${x.setReps} → ${x.rerunReps} reps, same answer within ${x.maxDiff}, vs Vitruve ${x.vsVitruve}`);
  console.log('Report: ' + relative(root, r.report) + ' · every rep: ' + relative(root, r.csv));
}
