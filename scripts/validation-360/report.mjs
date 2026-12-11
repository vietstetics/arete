// REPORT.md for the 360° validation run (scripts/validation-360/run.mjs). Generated from matrix.json and
// cells.json only: every number here points back to a row or cell there.
import { writeFile } from 'node:fs/promises';

const SYM = { PASS: '✓', FAIL: '✗', UNSUPPORTED: '–', 'NOT TESTED': '?' };
const fin = Number.isFinite;
const f3 = (x) => (fin(x) ? x.toFixed(3) : '–');
const pct = (x) => (fin(x) ? `${Math.round(100 * x)}%` : '–');
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const row = (cells) => `| ${cells.map(esc).join(' | ')} |`;
const head = (cells) => [row(cells), row(cells.map(() => '---'))];
const code = (k) => `${SYM[k.ident.status]}${SYM[k.reps.status]}${SYM[k.vel.status]}${SYM[k.repeat.status]}`;

export async function writeReport(file, m, cells) {
  const P = m.provenance, C = m.criteria, rows = m.rows;
  const sim = rows.filter((r) => r.evidence === 'software-sim'), real = rows.filter((r) => r.evidence === 'real-video'), phys = rows.filter((r) => r.evidence.startsWith('physical'));
  const trackers = [...new Set(sim.map((r) => r.tracker))].sort(); // trackers this run covered
  const usedBy = (t) => m.setups.filter((s) => s.tracker === t && (s.status === 'speed' || s.status === 'reps-only'));
  const L = [];
  L.push('# ARETE 360° velocity validation report', '');
  L.push(`Generated ${P.generatedAt} by \`npm run validation:360\`${P.quick ? ' **(QUICK grid: for checking the runner, not a result)**' : ''}. Do not edit by hand.`, '');
  L.push('## Summary', '');
  L.push('- **There is no physical velocity validation yet.** Every real-world velocity claim, for every exercise and camera position, is NOT TESTED. ARETE needs held-out recordings against a reference that measures the same quantity.');
  L.push('- **Most PASS results here are software-only.** They come from a made-up lifter, a model of the pose model\'s errors and exact plate outlines, all run through the production lift session and plate path. They show what the tracking logic does from each camera position. They do not show what the pose model or the rim finder does on real video.');
  L.push(`- **Real video evidence covers rep counting and side only.** There are ${m.real.length} cached clips of one person with by-eye rep times. Camera positions were drafted from free-text notes and have not been checked. They have no velocity reference.`);
  L.push(`- **Physical reference data is ${m.physical.length ? m.physical.length + ' Vitruve calibration set(s)' : 'none'}.** ${m.physical.some((p) => !p.compatible) ? 'Some of them compare a body landmark with a Vitruve on the weight stack, which are different quantities, so they are reported apart and never counted as accuracy.' : ''}`);
  L.push(`- **Software determinism:** ${P.deterministic === null ? 'not run' : P.deterministic ? 'identical output on a repeated run' : '**not deterministic**'}. **Plate unit tests:** ${P.unitTests.summary || 'no summary'} (exit ${P.unitTests.code}).`, '');
  L.push('Status key, in the order identification, reps, velocity, repeatability: ✓ PASS · ✗ FAIL · – UNSUPPORTED (the product declares it, or refuses that view) · ? NOT TESTED (no evidence, or not enough).', '');

  L.push('## Reproduce', '');
  L.push('```', 'npm run validation:360            # full grid, about 10 to 20 minutes on 12 cores', 'npm run validation:360 -- --quick  # 2 trackers, small grid (checks the runner)', '```', '');
  L.push(...head(['Item', 'Value']));
  L.push(row(['Git', `${P.git.sha}${P.git.dirty ? ' (uncommitted changes present)' : ''}`]), row(['Node / platform', `${P.node} · ${P.platform}`]), row(['Config', `v${P.configVersion} · sha ${P.configSha}`]), row(['Registry', P.registry]), row(['Run time', `${P.secs} s`]));
  L.push(row(['Grid', `yaws ${P.grid.yaws.join('/')}° plus boundary offsets · pitch ${P.grid.pitches.join('/')}° · ${P.grid.dists.join('/')} m · ${P.grid.seeds} seeds · pose-depth model ${P.grid.depth}`]));
  L.push(row(['Harness hashes', Object.entries(P.harness).map(([k, v]) => `${k.split('/').pop()} ${v}`).join(', ')]), '');
  L.push('Yaw is measured around the lifter: 0° = the phone in front of them, 90° = their left side, 180° = behind, 270° = their right side. Pitch is the phone above (+) or below (−) the middle of the body.', '');

  L.push('## Acceptance criteria (predeclared in config.json)', '');
  L.push(...head(['Outcome', 'Criterion']));
  L.push(row(['Target identification', `target landmark seen in ≥ ${pct(C.identificationShare)} of rep frames; no wrong-side reps`]));
  L.push(row(['Rep detection', `precision ≥ ${pct(C.repPrecision)} and recall ≥ ${pct(C.repRecall)} (sim: rep top within the true rep ±${C.repTolSim} s; real: within 1.2 s of the by-eye top)`]));
  L.push(row(['Velocity', `MAE ≤ ${C.maeMps} m/s, |bias| ≤ ${C.absBiasMps} m/s, ≥ ${pct(C.within010Share)} of valid reps within 0.10 m/s, ≥ ${pct(C.availability)} of reps with a valid speed`]));
  L.push(row(['Repeatability', `deterministic; set-to-set SD ≤ ${C.typicalErrorMps} m/s (software); typical error and ICC(2,1) for physical trials`]));
  L.push(row(['Enough evidence', `real-video ≥ ${C.minRepsReal} labelled reps; physical ≥ ${C.minPairsPhysical} held-out, quantity-matched pairs; otherwise NOT TESTED`]), '');
  L.push('In the software simulation the velocity truth is the **same pipeline reading the same set with perfect 3D from the side**. It tests whether the speed changes with camera position. It does not validate the speed model itself, for example whether elbow angle × 0.2 × height equals the real wrist speed.', '');

  // Inventory
  const byStatus = {};
  for (const s of m.setups) byStatus[s.status] = (byStatus[s.status] || 0) + 1;
  L.push(`## Exercise inventory (${m.setups.length} setups)`, '');
  L.push(Object.entries(byStatus).map(([k, v]) => `${k} ${v}`).join(' · '), '');
  L.push('<details><summary>Every setup with a speed or rep plan: quantity, target, side rule and assumptions</summary>', '');
  L.push(...head(['Exercise', 'Status', 'Tracker', 'Physical quantity', 'Side rule', 'How the speed is formed (assumption)']));
  for (const s of m.setups.filter((x) => x.status === 'speed' || x.status === 'reps-only')) L.push(row([s.variant ? `${s.name} · ${s.variant}` : s.name, s.status, s.tracker || '–', s.quantity, s.sideRule, s.form]));
  L.push('', '</details>', '');
  L.push('<details><summary>Setups without camera speed (UNSUPPORTED or NOT TESTED by design)</summary>', '');
  L.push(...head(['Exercise', 'Status', 'Why']));
  for (const s of m.setups.filter((x) => x.status !== 'speed' && x.status !== 'reps-only')) L.push(row([s.variant ? `${s.name} · ${s.variant}` : s.name, s.status, s.why || '–']));
  L.push('', '</details>', '');

  // Matrix: tracker × main yaw (software, base)
  const yaws = P.grid.yaws;
  L.push('## Coverage matrix: software simulation, by tracker and yaw', '');
  L.push('Each cell reads identification, reps, velocity, repeatability, taken as the worst over every pitch and distance at that yaw. A tracker\'s row stands for every setup that uses it (listed). The full per-setup matrix, boundary yaws included, is in `matrix.csv`.', '');
  L.push(...head(['Tracker (setups)', ...yaws.map((y) => `${y}°`)]));
  for (const t of [...trackers, ...(cells.plate ? [] : [])]) {
    const s0 = usedBy(t)[0]; if (!s0) continue;
    const cellsAt = (y) => sim.find((r) => r.tracker === t && r.setup === s0.key && r.yaw === y && r.condition.startsWith('base'));
    L.push(row([`${t} (${usedBy(t).length})`, ...yaws.map((y) => { const r = cellsAt(y); return r ? code(r) : '?'; })]));
  }
  L.push('');

  // Boundary and secondary conditions
  L.push('### Around the supported-view boundary', '');
  L.push('These are the finer yaws added where each tracker\'s plane leaves the view the product supports. Velocity status by yaw (✓ PASS, – flagged or refused, ✗ FAIL):', '');
  for (const t of trackers) {
    const s0 = usedBy(t)[0]; if (!s0) continue;
    const list = sim.filter((r) => r.tracker === t && r.setup === s0.key && r.condition.startsWith('base')).sort((a, b) => a.yaw - b.yaw);
    L.push(`- **${t}**: ${list.map((r) => `${r.yaw}°${SYM[r.vel.status]}`).join(' ')}`);
  }
  L.push('');
  L.push('### Secondary conditions (8 main yaws, pitch 0°, 2.6 m)', '');
  const conds = [...new Set(sim.map((r) => r.condition).filter((c) => !c.startsWith('base')))];
  if (conds.length) {
    L.push(...head(['Tracker', ...conds]));
    for (const t of trackers) {
      const s0 = usedBy(t)[0]; if (!s0 || t === 'plate') continue;
      L.push(row([t, ...conds.map((c) => { const rs = sim.filter((r) => r.tracker === t && r.setup === s0.key && r.condition === c); if (!rs.length) return '?'; const k = ['ident', 'reps', 'vel', 'repeat']; return k.map((x) => SYM[rs.map((r) => r[x].status).reduce((a, b) => ({ FAIL: 3, 'NOT TESTED': 2, UNSUPPORTED: 1, PASS: 0 }[b] > { FAIL: 3, 'NOT TESTED': 2, UNSUPPORTED: 1, PASS: 0 }[a] ? b : a), 'PASS')]).join(''); })]));
    }
    L.push('', 'Each cell is the worst over the 8 yaws. Velocity is "–" wherever the view check flags the spot, as in the base grid.', '');
  }

  // Stress
  L.push('## Rep counting under trouble (software stress)', '');
  const st = Object.entries(m.stress);
  if (st.length) {
    const scen = [...new Set(st.flatMap(([, r]) => r.map((x) => x.scenario)))];
    const fails = st.flatMap(([, r]) => r.filter((x) => x.status === 'FAIL'));
    L.push(`${st.length} trackers × ${scen.length} scenarios × 3 seeds. Failing combinations (${fails.length}):`, '');
    if (fails.length) { L.push(...head(['Tracker', 'Who', 'Scenario', 'Runs right', 'Finished reps counted', 'Extra', 'Doubled', 'Part-reps counted', 'Wrong side'])); for (const x of fails) L.push(row([x.lift, x.who, x.scenario, `${x.ok}/${x.runs}`, `${x.counted}/${x.done}`, x.extra, x.doubled, x.part, x.wrongSide])); }
    else L.push('None.');
    L.push('', `Repro: \`node scripts/stress-reps.mjs <tracker> --scen=<scenario>\`, or \`DBG=<tracker>/<who>/<scenario>/<seed>\` for rep events.`, '');
  }

  // Real video
  L.push('## Real video (rep detection and side only)', '');
  L.push(`These are one person's clips, as cached landmarks replayed through the production lift session. They test that tracking follows real gym footage. They never set norms or defaults for other users. Camera positions come from \`${P.viewsFile}\`.`, '');
  L.push(...head(['Tracker', 'Yaw (folded)', 'Reps found', 'Precision (95% CI)', 'Recall (95% CI)', 'Side', 'Rep status', 'Reason']));
  const seenRealT = new Set();
  for (const r of real) { const k = `${r.tracker}|${r.yaw}`; if (seenRealT.has(k)) continue; seenRealT.add(k);
    L.push(row([r.tracker, r.yaw, r.n, `${f3(r.precisionMin)} (${r.precisionCi?.join('–')})`, `${f3(r.recallMin)} (${r.recallCi?.join('–')})`, `${SYM[r.ident.status]} ${r.ident.reason}`, SYM[r.reps.status] + ' ' + r.reps.status, r.reps.reason])); }
  L.push('');

  // Physical
  L.push('## Physical reference data', '');
  if (!m.physical.length) L.push('None recorded.', '');
  else {
    L.push(...head(['Set', 'Exercise', 'ARETE measures', 'Vitruve on', 'Pulley', 'Pairs', 'Bias (m/s)', 'MAE (m/s)', 'Status']));
    for (const p of m.physical) L.push(row([p.code, p.name, p.measured, p.attachment, p.pulley || '–', p.n, f3(p.agreement?.bias), f3(p.agreement?.mae), p.compatible ? 'compatible quantity, development data' : 'different quantity: not accuracy']));
    L.push('', 'Not one of these sets is held out, and none records the camera position. Pairs between a body landmark and a Vitruve on the weight stack show how two different quantities relate. They are not ARETE\'s error.', '');
  }

  // Confidence
  L.push('## Does the view check predict error? (software)', '');
  let fv = 0, fr = 0, kept = 0, cut = 0;
  for (const [t, conds2] of Object.entries(cells)) for (const list of Object.values(conds2)) for (const c of list) { if (t === 'plate') continue; fv += c.falseValid || 0; fr += c.falseReject || 0; kept += (c.measured || 0) - (c.flagged || 0); cut += c.flagged || 0; }
  L.push(`- Over every simulated spot, ${kept} rep speeds were shown as valid and ${cut} were flagged as estimates by \`viewCheck\`.`);
  L.push(`- **Wrongly accepted:** ${fv} valid-looking reps were off by more than 0.10 m/s.`);
  L.push(`- **Wrongly rejected:** ${fr} flagged reps were actually within ${C.maeMps} m/s.`);
  L.push('- On real video this check is untested. Real-video rows above carry no velocity reference.', '');

  // Failures
  L.push('## Prioritized failures (reproducible)', '');
  const sig = new Map();
  for (const r of rows.filter((x) => x.evidence === 'software-sim')) for (const k of ['ident', 'reps', 'vel', 'repeat']) {
    if (r[k].status !== 'FAIL') continue;
    const reason = String(r[k].reason).replace(/ \(worst:.*\)$/, '').replace(/[\d.]+/g, '#');
    const key = `${r.tracker}|${k}|${r.condition.startsWith('base') ? 'base' : r.condition}|${reason}`;
    const e = sig.get(key) || { tracker: r.tracker, outcome: k, condition: r.condition.startsWith('base') ? 'base' : r.condition, example: r[k].reason, yaws: new Set(), setups: new Set(), repro: r.repro };
    e.yaws.add(r.yaw); e.setups.add(r.setup); sig.set(key, e);
  }
  const ranked = [...sig.values()].map((e) => ({ ...e, weight: e.yaws.size * e.setups.size })).sort((a, b) => b.weight - a.weight);
  if (!ranked.length) L.push('No software failures.', '');
  else {
    L.push('These are ranked by yaws × setups affected. Failures inside a view the product supports matter most, since a flagged view shows "–" instead.', '');
    L.push(...head(['#', 'Tracker', 'Outcome', 'Condition', 'Yaws', 'Setups', 'Example', 'Repro']));
    ranked.slice(0, 40).forEach((e, i) => L.push(row([i + 1, e.tracker, e.outcome, e.condition, [...e.yaws].sort((a, b) => a - b).join(' '), e.setups.size, e.example, `\`${e.repro}\``])));
    L.push('');
  }

  // Recommendations
  L.push('## Recommended camera positions (software evidence only)', '');
  L.push('These are the yaws where every outcome passed at every pitch and distance in the simulation. Treat them as hypotheses for filming. They are not proven.', '');
  L.push(...head(['Tracker', 'All ✓ (base grid)', 'Velocity ✓ only']));
  for (const t of trackers) {
    const s0 = usedBy(t)[0]; if (!s0) continue;
    const list = sim.filter((r) => r.tracker === t && r.setup === s0.key && r.condition.startsWith('base'));
    L.push(row([t, list.filter((r) => ['ident', 'reps', 'vel', 'repeat'].every((k) => r[k].status === 'PASS')).map((r) => r.yaw + '°').join(' ') || 'none', list.filter((r) => r.vel.status === 'PASS').map((r) => r.yaw + '°').join(' ') || 'none']));
  }
  L.push('');

  L.push('## Known limitations and proposed fixes (not applied)', '');
  L.push('- **Speed accuracy pools wrist speed with stack speed.** It counts body-landmark against Vitruve-on-stack pairs toward the 300-rep target (since commit 4805da7). The spec says a nominal 1:1 pulley does not make wrist path speed equal stack speed. **Proposed fix:** count only quantity-matched pairs, or validate the wrist-to-stack mapping separately on held-out machines.');
  L.push('- **The simulation shares the tracker\'s assumptions.** The lifter is made up: one body build, a smooth 1 s lift, and an occlusion model of the torso and limbs only. Equipment occlusion, clothing, lighting, blur, camera motion and multiple people are not modelled in the angle grid. Stress tests cover a bystander, swaps and dropouts for rep counting only.');
  L.push('- **The plate sweep uses exact outlines with rim-fit noise.** It does not test rim finding at steep angles, where the ellipse is thin, or the lifter or rack hiding the plate. Refusal edge-on is the only negative control.');
  L.push('- **Real-clip camera positions come from free-text notes.** Their yaw is folded to 0–180° because the side is unknown. Correct `views.json` by watching each clip, and set its source to "checked".');
  L.push('- **Live body sets depend on the first rep.** In `buildLiveSetRecord` (features/velocity/services/record.js), if the set\'s standard rep, the first counted rep, has no complete speed, every rep in the set is saved with velocity "unclear" ("Original reference measurement unavailable"). That matches real calibration sets CAL-1211-3 and CAL-1211-4, where every rep was unclear. The failure is unavailable output, not false numbers. **Proposed fix:** measure each rep on its own, and use the reference rep only for relative velocity loss.');
  L.push('- **First-rep ROM.** The stress scenarios include slow or explosive first reps, a set started at the top and part-reps (see the table above). Whether later reps are forced into the first rep\'s ROM has not been tested against independently measured ROM.', '');

  L.push('## Data needed to finish empirical validation', '');
  L.push('1. **Simultaneous multi-phone recordings.** Film each claimed exercise with 3–4 phones at once, at 0/45/90/135° (and their mirrors where the movement is one-sided), at level height and 2–3 m. That isolates the effect of viewpoint on the same reps.');
  L.push('2. **A reference that measures the same quantity.** Use a Vitruve or LPT on the bar for plate lifts. For a stack machine, use it on the stack, and only to validate a stack-equivalent output. For wrist or limb arcs, use calibrated multi-view video or optical motion capture.');
  L.push('3. **Independent annotation.** Rep events, target visibility and side need someone other than the person reviewing ARETE\'s output to label them.');
  L.push('4. **Provenance on every set.** Record yaw, height, distance, orientation, device and fps. The calibrate page records these now.');
  L.push('5. **A proposed pilot.** Run 5 participants × 2 sessions × 3 sets of 5 reps for each exercise and view condition, with participants split between development and held-out. This is a pilot, not a certification sample.', '');

  L.push('## Release recommendation', '');
  L.push('Do not claim validated camera velocity for any exercise or camera position yet. What the evidence supports today is limited:');
  L.push('- the tracking logic is viewpoint-stable inside the views it accepts, and it flags or refuses views outside them (software only);');
  L.push('- rep counting works on the real clips listed (one person).');
  L.push('Physical accuracy claims wait for held-out, quantity-matched reference data per exercise and view, judged against the criteria above.', '');
  await writeFile(file, L.join('\n'));
}
