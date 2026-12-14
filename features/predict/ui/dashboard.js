// ARETE Predict dashboard (spec §55–§58): renders the engine's state (services/engine.js predictDashboard) into the
// Velocity page's Predict section. Every number comes from the engine with its display category; nothing is filled
// in to make the page look complete. Text from data is escaped; links are shown only for https URLs.
import { predictionDataset } from '../services/history.js';
import { predictDashboard, profileView, profileExplanation } from '../services/engine.js';
import { experimentalEnabled } from '../services/eligibility.js';
import { appendPredictions } from '../services/store.js';
import { supportMatrix } from '../services/support.js';
import { currentProfiles } from '../services/strength.js';
import { comparabilityKey } from '../services/measurement.js';
import { sameLoad } from '../services/fatigue.js';
import { EXPERIMENTAL_FLAG, STATE_LABELS, PREDICTION_TYPES, MODELS } from '../data/models.js';

export const INPUTS_KEY = 'arete_predict_inputs';
export const TABS = [['strength', 'Strength'], ['set', 'Set performance'], ['readiness', 'Readiness'], ['fatigue', 'Fatigue & recovery'], ['calibration', 'Calibration']];
const CATEGORY_LABEL = { MEASURED: 'Measured', CALCULATED: 'Calculated', PREDICTED: 'Predicted', EXPERIMENTAL: 'Experimental', UNAVAILABLE: 'Unavailable' };
const CATEGORY_NOTE = {
  MEASURED: 'A direct output of the velocity tracker or your log.',
  CALCULATED: 'Exact arithmetic on measured values.',
  PREDICTED: 'A statistical estimate from a released model.',
  EXPERIMENTAL: 'A personal estimate that passed a test on your own later sessions. It still needs independent validation.',
  UNAVAILABLE: 'Not shown: the reasons are listed.',
};
const BASIS = { research: 'Research', statistics: 'Statistics', arete: 'ARETE practice' };
const finite = Number.isFinite;

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
const fmt = (x, d = 1) => (finite(x) ? x.toFixed(d) : '—');
const day = (t) => (finite(t) ? new Date(t).toISOString().slice(0, 10) : '—');
const signed = (x, d = 1) => (finite(x) ? `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}` : '—');

export const badge = (category) => `<span class="pd-badge pd-${esc(String(category).toLowerCase())}" title="${esc(CATEGORY_NOTE[category] ?? '')}">${esc(CATEGORY_LABEL[category] ?? category)}</span>`;

// ── Values ────────────────────────────────────────────────────────────────────────────────────────────────────
const VALUE = {
  e1rm: (it) => ({ main: range(it.range, 1, 'kg') ?? `${fmt(it.value)} kg`, sub: it.range ? `about ${fmt(it.value)} kg` : null }),
  'relative-intensity': (it) => ({ main: range(it.range, 0, '%') ?? `${fmt(it.value, 0)}%`, sub: it.range ? `about ${fmt(it.value, 0)}% of your estimated 1RM` : 'of your estimated 1RM' }),
  'target-load': (it) => it.modelId === 'next-set-load'
    ? { main: esc(it.result?.label ?? ''), sub: finite(it.result?.suggestedLoadKg) ? `${fmt(it.result.suggestedLoadKg)} kg` : null }
    : { main: `${fmt(it.result?.suggestedLoadKg)} kg`, sub: it.range ? `profile: ${fmt(it.value)} kg (${fmt(it.range[0])}–${fmt(it.range[1])})` : `profile: ${fmt(it.value)} kg` },
  'repetition-capacity': (it) => ({ main: it.range ? `${Math.max(it.result?.completed ?? 0, Math.floor(it.range[0]))}–${Math.ceil(it.range[1])} reps` : `about ${Math.round(it.value)} reps`, sub: `in total, ${it.result?.completed ?? 0} completed` }),
  rir: (it) => (it.display?.lower != null ? { main: `${it.display.lower}–${it.display.upper} RIR`, sub: `about ${it.display.central}` } : { main: `about ${Math.round(it.value)} RIR`, sub: 'no range' }),
  'rpe-equivalent': (it) => ({ main: it.range && it.range[0] !== it.range[1] ? `RPE ${fmt(it.range[0], 0)}–${fmt(it.range[1], 0)}` : `RPE ${fmt(it.value ?? it.range?.[0], 0)}`, sub: 'equivalent, not your measured RPE' }),
  'velocity-loss': (it) => ({ main: `${fmt(it.value)}%`, sub: it.result?.current ? `repetition ${it.result.current.index} against the fastest` : null }),
  'performance-recovery': (it) => ({ main: `${signed(it.value)}%`, sub: null }),
  'strength-progression': (it) => ({ main: `${signed(it.value)}%`, sub: it.result?.previous ? `against ${day(it.result.previous.at)}` : null }),
  'performance-readiness': (it) => ({ main: `${signed(it.value)}%`, sub: it.result?.classification ? CLASS[it.result.classification] : null }),
};
const CLASS = { above: 'above your usual variation', within: 'within your usual variation', below: 'below your usual variation', insufficient: 'variation not known yet' };
function range(r, d, unit) {
  if (!r) return null;
  const u = unit === '%' ? '%' : ` ${unit}`;
  return `${fmt(r[0], d)}–${fmt(r[1], d)}${u}`;
}

// ── One card ──────────────────────────────────────────────────────────────────────────────────────────────────
/** A result card: label, category badge, the value (or the empty state) and an expandable explanation. */
export function renderItem(it, { title = it.label, sub = '', wide = false, extra = '' } = {}) {
  const cat = it.category;
  const numeric = finite(it.value) || !!it.range || it.result?.label != null;
  const value = it.shown && numeric ? (VALUE[it.type] ?? ((x) => ({ main: `${fmt(x.value)} ${esc(x.units ?? '')}`, sub: null })))(it) : null;
  const body = it.shown
    ? `${value ? `<div class="pd-value${cat === 'EXPERIMENTAL' ? ' pd-value-exp' : ''}"><strong>${value.main}</strong>${value.sub ? `<span>${esc(value.sub)}</span>` : ''}</div>` : ''}${it.explanation ? `<p>${esc(it.explanation)}</p>` : ''}`
    : `<div class="pd-empty"><strong>${esc(it.headline ?? 'Unavailable.')}</strong>${reasonList(it.reasons)}</div>`;
  return `<div class="slot pd-item pd-cat-${esc(cat.toLowerCase())}${wide ? ' wide' : ''}"><div class="slot-top"><div><h3>${esc(title)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${badge(cat)}</div>${body}${extra}${explain(it)}</div>`;
}
function reasonList(reasons = []) {
  const lines = [...new Set(reasons.map((r) => r.detail || r.message))];
  return lines.length ? `<ul class="pd-reasons">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : '';
}
/** The expandable scientific explanation (spec §55, §58). */
export function explain(it) {
  const u = it.uncertainty, parts = [];
  if (it.why) parts.push(`<p>${esc(it.why)}</p>`);
  if (it.equation) parts.push(`<p class="pd-eq">${esc(it.equation)}</p>`);
  if (u?.state === 'interval') {
    parts.push(`<p><b>Range.</b> ${esc(u.method)} at ${Math.round((u.level ?? 0.95) * 100)}%. Covers ${esc(u.covers.join(', '))}; leaves out ${esc(u.excludes.join(', '))}.${u.widening ? ` ${esc(u.widening)}` : ''}</p>`);
  } else if (u?.state === 'unquantified') parts.push(`<p><b>Range.</b> ${esc(u.reason)}</p>`);
  else if (u?.state === 'typical-error') parts.push(`<p><b>Variation.</b> ${esc(u.note)}</p>`);
  else if (u?.state === 'calculation') parts.push(`<p><b>Precision.</b> ${esc(u.note)}</p>`);
  if (it.uncertaintyText) parts.push(`<p><b>Checked on your data.</b> ${esc(it.uncertaintyText)}</p>`);
  if (it.passRule) parts.push(`<p><b>Shown only after.</b> ${esc(it.passRule)}</p>`);
  if (it.validationStatus) parts.push(`<p><b>Status.</b> ${esc(it.stateLabel ?? STATE_LABELS[it.validationStatus] ?? it.validationStatus)}.</p>`);
  if (it.assumptions?.length) parts.push(`<p><b>Assumes.</b> ${esc(it.assumptions.join(' '))}</p>`);
  if (it.limitations?.length) parts.push(`<p><b>Limits.</b> ${esc(it.limitations.join(' '))}</p>`);
  if (it.sources?.length) parts.push(`<p><b>Sources.</b> ${it.sources.map((s) => (safeUrl(s.url) ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>` : esc(s.label))).join(' · ')}</p>`);
  return parts.length ? `<details class="pd-more"><summary>How this is worked out</summary>${parts.join('')}</details>` : '';
}

// ── Charts (quiet, data only) ─────────────────────────────────────────────────────────────────────────────────
const svg = (w, h, body, label) => `<svg class="pd-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const pad = ([lo, hi], f = 0.08) => { const d = hi - lo || Math.abs(hi) || 1; return [lo - d * f, hi + d * f]; };

/** The load–velocity profile: your calibration sets (measured) and the fitted line over the weights calibrated. */
export function profileChart(view, previous = null) {
  const all = [...view.points, ...(previous?.points ?? [])];
  const [x0, x1] = pad([Math.min(...all.map((p) => p.loadKg)), Math.max(...all.map((p) => p.loadKg))]);
  const [y0, y1] = pad([Math.min(...all.map((p) => p.velocity)), Math.max(...all.map((p) => p.velocity))], 0.12);
  const W = 320, H = 190, P = { l: 42, r: 10, t: 10, b: 34 };
  const X = (L) => P.l + (L - x0) / (x1 - x0) * (W - P.l - P.r), Y = (v) => H - P.b - (v - y0) / (y1 - y0) * (H - P.t - P.b);
  const line = (p, cls) => `<line class="${cls}" x1="${X(p.loadRange[0]).toFixed(1)}" y1="${Y(p.a + p.b * p.loadRange[0]).toFixed(1)}" x2="${X(p.loadRange[1]).toFixed(1)}" y2="${Y(p.a + p.b * p.loadRange[1]).toFixed(1)}"/>`;
  const dots = (p, cls) => p.points.map((q) => `<circle class="${cls}" cx="${X(q.loadKg).toFixed(1)}" cy="${Y(q.velocity).toFixed(1)}" r="4"><title>${esc(`${q.loadKg} kg · ${q.velocity.toFixed(3)} m/s · ${day(q.at)}`)}</title></circle>`).join('');
  const loads = all.map((p) => p.loadKg), speeds = all.map((p) => p.velocity);
  const [lMin, lMax, vMin, vMax] = [Math.min(...loads), Math.max(...loads), Math.min(...speeds), Math.max(...speeds)];
  const axes = `<path class="pd-axis" d="M${P.l},${P.t} V${H - P.b} H${W - P.r}"/>`
    + `<text x="${X(lMin).toFixed(1)}" y="${H - 14}" text-anchor="middle" class="pd-tick">${esc(fmt(lMin, 0))}</text><text x="${X(lMax).toFixed(1)}" y="${H - 14}" text-anchor="middle" class="pd-tick">${esc(fmt(lMax, 0))} kg</text>`
    + `<text x="${P.l - 6}" y="${(Y(vMax) + 3).toFixed(1)}" text-anchor="end" class="pd-tick">${esc(fmt(vMax, 2))}</text><text x="${P.l - 6}" y="${(Y(vMin) + 3).toFixed(1)}" text-anchor="end" class="pd-tick">${esc(fmt(vMin, 2))}</text>`
    + `<text x="${(W + P.l) / 2}" y="${H - 2}" text-anchor="middle" class="pd-tick">Weight (kg) · speed (m/s, mean concentric)</text>`;
  return svg(W, H, axes + (previous ? line(previous, 'pd-line-prev') + dots(previous, 'pd-dot-prev') : '') + line(view, 'pd-line') + dots(view, 'pd-dot'), 'Load–velocity profile: speed against weight');
}

/** Within-set velocity loss per repetition, with the programme's threshold when one is set. */
export function lossChart(perRep = [], thresholdPct = null) {
  if (!perRep.length) return '';
  const W = 320, H = 120, P = { l: 30, r: 8, t: 16, b: 22 }, top = Math.max(10, ...perRep.map((p) => p.vlPct), thresholdPct ?? 0) * 1.1;
  const bw = (W - P.l - P.r) / perRep.length;
  const Y = (v) => H - P.b - Math.max(0, v) / top * (H - P.t - P.b);
  const bars = perRep.map((p, i) => `<rect class="pd-bar" x="${(P.l + i * bw + bw * 0.18).toFixed(1)}" y="${Y(p.vlPct).toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${(H - P.b - Y(p.vlPct)).toFixed(1)}" rx="3"><title>${esc(`Repetition ${p.index}: ${fmt(p.vlPct)}%`)}</title></rect>`
    + `<text x="${(P.l + i * bw + bw / 2).toFixed(1)}" y="${(Y(p.vlPct) - 4).toFixed(1)}" text-anchor="middle" class="pd-tick">${esc(fmt(p.vlPct, 0))}%</text>`
    + `<text x="${(P.l + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="pd-tick">${esc(p.index)}</text>`).join('');
  const th = finite(thresholdPct) ? `<line class="pd-threshold" x1="${P.l}" x2="${W - P.r}" y1="${Y(thresholdPct).toFixed(1)}" y2="${Y(thresholdPct).toFixed(1)}"/><text x="${W - P.r}" y="${(Y(thresholdPct) - 3).toFixed(1)}" text-anchor="end" class="pd-tick">${esc(fmt(thresholdPct, 0))}% threshold</text>` : '';
  return svg(W, H, `<path class="pd-axis" d="M${P.l},${P.t} V${H - P.b} H${W - P.r}"/>` + bars + th, 'Velocity loss per repetition');
}

/** Today's warm-up speed against the baseline and the smallest detectable change (SDC95) either side. */
export function readinessChart(r) {
  if (!finite(r?.today) || !finite(r?.baseline)) return '';
  const band = finite(r.sdc95) ? r.sdc95 : null, values = [r.today, r.baseline, ...(band ? [r.baseline - band, r.baseline + band] : [])];
  const [x0, x1] = pad([Math.min(...values), Math.max(...values)], 0.25), W = 320, H = 64, X = (v) => 10 + (v - x0) / (x1 - x0) * (W - 20);
  const bandEl = band ? `<rect class="pd-band" x="${X(r.baseline - band).toFixed(1)}" y="18" width="${(X(r.baseline + band) - X(r.baseline - band)).toFixed(1)}" height="18" rx="9"/>` : '';
  return svg(W, H, `<line class="pd-axis" x1="10" x2="${W - 10}" y1="27" y2="27"/>${bandEl}<line class="pd-line-prev" x1="${X(r.baseline).toFixed(1)}" x2="${X(r.baseline).toFixed(1)}" y1="12" y2="42"/>`
    + `<circle class="pd-dot" cx="${X(r.today).toFixed(1)}" cy="27" r="6"/><text x="${X(r.baseline).toFixed(1)}" y="56" text-anchor="middle" class="pd-tick">usual ${esc(fmt(r.baseline, 2))} m/s</text>`
    + `<text x="${X(r.today).toFixed(1)}" y="10" text-anchor="middle" class="pd-tick">today ${esc(fmt(r.today, 2))}</text>`, 'Today’s warm-up speed against your usual range');
}

/** Speed at one weight over sessions (one observation per session). */
export function seriesChart(series) {
  if (!series?.length) return '';
  const W = 320, H = 120, P = { l: 36, r: 10, t: 10, b: 22 };
  const [y0, y1] = pad([Math.min(...series.map((o) => o.value)), Math.max(...series.map((o) => o.value))], 0.2);
  const X = (i) => P.l + (series.length === 1 ? 0.5 : i / (series.length - 1)) * (W - P.l - P.r), Y = (v) => H - P.b - (v - y0) / (y1 - y0) * (H - P.t - P.b);
  const path = series.map((o, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(o.value).toFixed(1)}`).join(' ');
  return svg(W, H, `<path class="pd-axis" d="M${P.l},${P.t} V${H - P.b} H${W - P.r}"/><path class="pd-line" d="${path}" fill="none"/>`
    + series.map((o, i) => `<circle class="pd-dot" cx="${X(i).toFixed(1)}" cy="${Y(o.value).toFixed(1)}" r="3.5"><title>${esc(`${day(o.at)}: ${o.value.toFixed(3)} m/s`)}</title></circle>`).join('')
    + `<text x="${P.l - 4}" y="${P.t + 8}" text-anchor="end" class="pd-tick">${esc(fmt(y1, 2))}</text><text x="${P.l - 4}" y="${H - P.b}" text-anchor="end" class="pd-tick">${esc(fmt(y0, 2))}</text>`
    + `<text x="${P.l}" y="${H - 6}" class="pd-tick">${esc(day(series[0].at))}</text><text x="${W - P.r}" y="${H - 6}" text-anchor="end" class="pd-tick">${esc(day(series.at(-1).at))}</text>`, 'Speed at the same weight over sessions');
}

// ── Sections ──────────────────────────────────────────────────────────────────────────────────────────────────
function strengthSection(s, inputs) {
  const st = s.strength, p = st.progression;
  // The latest working weight's history when it has one, else the weight lifted in the most sessions.
  const best = p.series.find((l) => sameLoad(l.loadKg, p.loadKg) && l.series.length > 1) ?? p.series.slice().sort((a, b) => b.series.length - a.series.length)[0];
  const progressionCategory = p.latest.shown ? p.latest.category : best?.series.length > 1 ? 'MEASURED' : 'UNAVAILABLE';
  const form = `<div class="slot wide pd-form"><h3>Targets from your programme or coach</h3><p>ARETE does not choose targets. Enter them to see the matching weight from your own profile.</p>
    <div class="pd-fields"><label>Target speed <span><input type="number" inputmode="decimal" step="0.01" min="0.05" max="3" data-pd-input="targetVelocity" value="${esc(inputs.targetVelocity ?? '')}" placeholder="m/s"></span></label>
    <label>Target %1RM <span><input type="number" inputmode="decimal" step="1" min="1" max="100" data-pd-input="targetPercent" value="${esc(inputs.targetPercent ?? '')}" placeholder="%"></span></label>
    <label>Weight step <span><input type="number" inputmode="decimal" step="0.25" min="0.25" max="50" data-pd-input="incrementKg" value="${esc(inputs.incrementKg ?? '')}" placeholder="kg"></span></label></div></div>`;
  const measured = p.measured.length ? `<p class="pd-small">${badge('MEASURED')} Tested 1RMs: ${p.measured.map((m) => esc(`${fmt(m.value)} kg`)).join(', ')}. Estimates never replace them.</p>` : '';
  const trend = p.trend.shown && p.trend.estimates.length ? `<p class="pd-small">${badge('EXPERIMENTAL')} Estimated 1RMs logged: ${p.trend.estimates.slice(-6).map((e) => esc(`${day(e.at)} ${fmt(e.value)} kg`)).join(' · ')}.</p>` : '';
  return renderItem(st.e1rm, { title: 'Estimated 1RM', sub: 'From your load–velocity profile at your own 1RM speed', wide: true })
    + renderItem(st.relativeIntensity, { title: 'Estimated relative intensity', sub: st.relativeIntensity.result?.loadKg ? `${fmt(st.relativeIntensity.result.loadKg)} kg, your latest working weight` : 'Your latest working weight' })
    + renderItem(st.targetVelocity, { title: 'Target training weight', sub: finite(inputs.targetVelocity) ? `For ${fmt(+inputs.targetVelocity, 2)} m/s` : 'For a target speed' })
    + renderItem(st.targetPercent, { title: 'Target training weight', sub: finite(inputs.targetPercent) ? `For ${fmt(+inputs.targetPercent, 0)}% of your estimated 1RM` : 'For a target %1RM' })
    + `<div class="slot pd-item"><div class="slot-top"><div><h3>Strength progression</h3><p>${best ? esc(`Speed at ${fmt(best.loadKg)} kg, one value per session`) : 'Speed at the same weight over time'}</p></div>${badge(progressionCategory)}</div>`
    + (best?.series.length > 1 ? seriesChart(best.series) : '<div class="pd-empty"><strong>More comparable sessions required.</strong><ul class="pd-reasons"><li>Lift the same weight with full effort in two or more sessions.</li></ul></div>')
    + (p.latest.shown ? `<p>${esc(p.latest.explanation ?? '')}</p>` : '') + measured + trend + explain(p.latest) + '</div>'
    + form;
}
function setSection(s) {
  const sp = s.setPerformance, set = sp.set;
  const head = `<div class="slot wide pd-context"><p>${badge('MEASURED')} Latest set on this setup: ${esc(day(set.at))}, ${esc(set.loadKg != null ? `${fmt(set.loadKg)} kg` : 'weight not recorded')}, ${esc(set.reps)} repetitions (${esc(set.validReps)} with a valid speed). Repetition estimates refer to ${esc(set.endpoint)} failure.</p></div>`;
  const vl = sp.velocityLoss;
  return head
    + renderItem(sp.rtf, { title: 'Estimated repetition capacity', sub: 'Total repetitions to failure at this weight' })
    + renderItem(sp.rir, { title: 'Estimated RIR', sub: 'Repetitions in reserve when the set ended' })
    + renderItem(sp.rpe, { title: 'Estimated RPE equivalent', sub: 'From the RIR range on the RIR-based RPE scale' })
    + renderItem(vl, { title: 'Current velocity loss', sub: 'Last repetition against the fastest of the set', extra: vl.shown ? lossChart(vl.result?.perRep ?? [], sp.threshold.result?.thresholdPct ?? null) : '' })
    + renderItem(sp.threshold, { title: 'Set termination threshold', sub: 'From your programme or coach' });
}
function readinessSection(s) {
  const r = s.readiness, dev = r.deviation;
  const variation = r.variation;
  return `<div class="slot pd-item"><div class="slot-top"><div><h3>Current warm-up velocity</h3><p>${r.set ? esc(`${fmt(r.set.loadKg)} kg, ${day(r.set.at)}`) : 'First comparable set today'}</p></div>${badge(r.today.shown ? 'MEASURED' : 'UNAVAILABLE')}</div>`
    + (r.today.shown ? `<div class="pd-value"><strong>${esc(fmt(r.today.value, 2))} m/s</strong><span>${esc(r.today.explanation ?? '')}</span></div>` : '<div class="pd-empty"><strong>No comparable warm-up set yet.</strong></div>') + '</div>'
    + `<div class="slot pd-item"><div class="slot-top"><div><h3>Historical baseline</h3><p>${esc(`${r.baseline.sessions} earlier session${r.baseline.sessions === 1 ? '' : 's'} at this weight`)}</p></div>${badge(r.baseline.category)}</div>`
    + (r.baseline.category === 'CALCULATED' ? `<div class="pd-value"><strong>${esc(fmt(r.baseline.value, 2))} m/s</strong><span>mean of earlier comparable sessions</span></div>` : '<div class="pd-empty"><strong>More comparable warm-up sessions required.</strong></div>') + '</div>'
    + renderItem(dev, { title: 'Observed performance deviation', sub: 'Today against your usual speed at this weight', wide: true,
      extra: (dev.shown ? readinessChart(dev.result) : '') + (r.actions.length ? `<ul class="pd-actions">${r.actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : '') })
    + `<div class="slot pd-item wide"><div class="slot-top"><div><h3>Comparable historical variation</h3><p>Your typical error between comparable sessions</p></div>${badge(variation.category)}</div>`
    + (variation.category === 'CALCULATED' ? `<div class="pd-value"><strong>±${esc(fmt(variation.typicalError, 3))} m/s</strong><span>${esc(`typical error (${fmt(variation.typicalErrorPct)}%); a change beyond ±${fmt(variation.sdc95, 3)} m/s (SDC95) is outside it`)}</span></div>`
      : `<div class="pd-empty"><strong>${esc(variation.headline)}</strong><ul class="pd-reasons"><li>${esc(`${variation.sessions} of the 3 comparable sessions needed so far.`)}</li></ul></div>`) + '</div>';
}
function fatigueSection(s) {
  const f = s.fatigue;
  const rows = f.betweenSet.map((r, i) => ({ ...r, number: i + 1 })).filter((r) => r.shown);
  const between = `<div class="slot pd-item wide"><div class="slot-top"><div><h3>Between-set starting velocity change</h3><p>First repetition of each set against the first comparable set at that weight today</p></div>${badge(rows.length ? 'CALCULATED' : 'UNAVAILABLE')}</div>`
    + (rows.length ? `<table class="pd-table"><thead><tr><th>Set</th><th>Change</th><th>Relative start</th><th>Rest before</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.number)}</td><td>${esc(signed(r.value))}%</td><td>${esc(fmt(r.ratioPct))}%</td><td>${esc(finite(r.restSec) ? `${Math.round(r.restSec)} s` : '—')}</td></tr>`).join('')}</tbody></table><p>${esc(rows[0].explanation ?? '')}</p>`
      : '<div class="pd-empty"><strong>No comparable sets at the same weight in the latest session.</strong></div>') + (rows[0] ? explain(rows[0]) : '') + '</div>';
  const recovery = `<div class="slot pd-item"><div class="slot-top"><div><h3>Observed performance recovery</h3><p>Starting speed relative to the first comparable set, with the rest taken</p></div>${badge(f.recovery.length ? 'CALCULATED' : 'UNAVAILABLE')}</div>`
    + (f.recovery.length ? `<ul class="pd-list">${f.recovery.map((o) => `<li>${esc(`${fmt(o.ratioPct)}% of the reference start after ${finite(o.restSec) ? `${Math.round(o.restSec)} s` : 'unrecorded'} rest`)}</li>`).join('')}</ul><p>Not the percentage of physiological recovery.</p>`
      : '<div class="pd-empty"><strong>No observations in the latest session.</strong></div>') + '</div>';
  return renderItem(f.withinSet, { title: 'Within-set velocity loss', sub: 'Latest set', extra: f.withinSet.shown ? lossChart(f.withinSet.result?.perRep ?? []) : '' })
    + recovery + between + renderItem(f.restPrediction, { title: 'Recovery predictions', sub: 'Rest time before the next set' });
}

/** The calibration wizard: each workflow, why it exists, what to record, and this setup's progress against it. */
export function wizard(state) {
  const c = state.sections?.calibration, summary = c?.summary, reps = c?.repetitions ?? [], ready = state.sections?.readiness;
  const check = (ok, text) => `<li class="${ok ? 'pd-ok' : 'pd-todo'}"><span aria-hidden="true">${ok ? '✓' : '○'}</span> ${esc(text)}</li>`;
  const progress = {
    'load-velocity': summary ? [check(summary.calibrationSets > 0, `${summary.calibrationSets} calibration set${summary.calibrationSets === 1 ? '' : 's'} labelled`),
      check((summary.latestDistinctLoads ?? 0) >= 3, `${summary.latestDistinctLoads ?? 0} different weights in the latest calibration session (3 or more)`),
      check(summary.sessions >= 2, `${summary.sessions} calibration session${summary.sessions === 1 ? '' : 's'} (a second one tests the first)`),
      check(c.profile.fit?.scaleValidated === true, 'Camera speed checked against a reference device (needed for target speeds)')] : [check(false, 'No calibration sets on this setup yet')],
    'one-rm-velocity': summary ? [check(summary.oneRmSpeeds > 0, `${summary.oneRmSpeeds} successful 1RM single${summary.oneRmSpeeds === 1 ? '' : 's'} tracked with the camera`),
      check(!!summary.oneRmError, 'A later measured 1RM to test the estimate')] : [check(false, 'Calibrate this setup first')],
    'repetition-capacity': reps.length ? reps.map((e) => check(e.sessions >= 2, `${e.sets} confirmed ${e.endpoint}-failure sets over ${e.sessions} session${e.sessions === 1 ? '' : 's'} (two or more to test)`)) : [check(false, 'No confirmed failure sets on this setup')],
    'rir-velocity': reps.length ? reps.map((e) => check(e.rir.passed, `${e.endpoint} failure: ${e.rir.passed ? 'tested on your latest session' : 'not yet passed on a later session'}`)) : [check(false, 'Uses the same confirmed failure sets')],
    readiness: [check((ready?.variation.sessions ?? 0) >= 3, `${ready?.variation.sessions ?? 0} of 3 comparable warm-up sessions`)],
    progression: [check((state.sections?.strength.progression.series ?? []).some((l) => l.series.length > 1), 'The same weight lifted in two or more sessions')],
  };
  return state.workflows.map((w) => `<details class="slot wide pd-wizard"${w.id === 'load-velocity' ? ' open' : ''}><summary><span><b>${esc(w.title)}</b>${w.optional ? ' <small>optional</small>' : ''}</span><span class="pd-step">${esc((progress[w.id] ?? []).filter((x) => x.includes('pd-ok')).length)}/${esc((progress[w.id] ?? []).length)}</span></summary>`
    + `<p>${esc(w.why)}</p><ul class="pd-check">${(progress[w.id] ?? []).join('')}</ul>`
    + `<h4>What to record</h4><ol>${w.record.map((r) => `<li>${esc(r)}</li>`).join('')}</ol>`
    + `<h4>Protocol</h4><ul>${w.protocol.map((p) => `<li>${esc(p.text)} <span class="pd-basis">${esc(BASIS[p.basis] ?? p.basis)}</span></li>`).join('')}</ul>`
    + (w.conditions.length ? `<h4>Conditions</h4><ul>${w.conditions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')
    + (w.safety.length ? `<h4>Safety</h4><ul>${w.safety.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '')
    + `<h4>How it is used</h4><ul>${w.use.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
    + `<p class="pd-small">Applies to: ${esc(w.exercises.map((e) => e.variantLabel ? `${e.name} (${e.variantLabel})` : e.name).join(', ') || 'no exercise yet')}.</p></details>`).join('');
}
function calibrationSection(state) {
  const c = state.sections.calibration, prof = c.profile;
  const evalLine = prof.evaluation.n ? `<p class="pd-small">Tested on ${esc(prof.evaluation.n)} later set${prof.evaluation.n === 1 ? '' : 's'}: ${esc(prof.evaluation.passed ? 'passed.' : prof.evaluation.reasons.map((r) => r.detail || r.message).join(' '))}</p>` : '';
  const chart = prof.fit ? `${profileChart(prof.fit, prof.previous)}<p class="pd-small">Dots are your calibration sets (measured); the line is fitted to them${prof.previous ? '; the dashed line is your previous profile' : ''}.${prof.fit.needsReview ? ' One set moves this profile a lot on its own: check it.' : ''}</p>` : '';
  const profile = renderItem(prof.item, { title: 'Load–velocity profile', sub: prof.fit ? `${prof.fit.distinctLoads} weights, ${day(prof.fit.calibratedAt)}` : 'Your calibration sets', wide: true, extra: chart + evalLine });
  const repCard = (kind, title) => `<div class="slot pd-item"><div class="slot-top"><div><h3>${esc(title)}</h3><p>From confirmed failure sets</p></div><span class="pd-state">${c.repetitions.some((e) => e[kind].passed) ? 'Passed a later-session test' : 'Not passed yet'}</span></div>`
    + (c.repetitions.length ? `<ul class="pd-list">${c.repetitions.map((e) => `<li>${esc(`${e.endpoint} failure: ${e.sets} sets, ${e.sessions} sessions. ${e[kind].passed ? `Passed on your latest session (mean error ${fmt(e[kind].finalMae)} repetitions${finite(e[kind].overestimates) ? `, ${Math.round(e[kind].overestimates * 100)}% of estimates too high` : ''}).` : e[kind].reasons.map((r) => r.detail || r.message).join(' ')}`)}</li>`).join('')}</ul>`
      : `<div class="pd-empty"><strong>${esc(c.repetitionsHeadline)}</strong></div>`) + '</div>';
  const support = c.support ? `<div class="slot wide pd-item"><div class="slot-top"><div><h3>Supported predictions: ${esc(c.support.name)}${c.support.variantLabel ? ` (${esc(c.support.variantLabel)})` : ''}</h3><p>Measured as ${esc(c.support.quantity ?? 'unknown')} at the ${esc(c.support.point ?? 'unknown')}</p></div></div>`
    + `<div class="pd-scroll"><table class="pd-table"><tbody>${PREDICTION_TYPES.map((t) => `<tr><td>${esc(t.label)}</td><td>${esc(STATE_LABELS[c.support.types[t.id].state])}</td><td class="pd-small">${esc(c.support.types[t.id].why)}</td></tr>`).join('')}</tbody></table></div></div>` : '';
  return profile + repCard('rir', 'RIR calibration') + repCard('rtf', 'Repetition-capacity calibration') + support
    + `<h3 class="pd-h">Calibration guide</h3>` + wizard(state) + supportedExercises() + limitations(state);
}
function supportedExercises() {
  const m = supportMatrix(), cols = ['e1rm', 'target-load', 'rir', 'performance-readiness', 'velocity-loss'];
  const short = { unsupported: '—', 'research-candidate': 'Research', 'personal-calibration-required': 'Calibrate', 'experimental-personal': 'Experimental', 'independently-evaluated': 'Evaluated', 'release-eligible': 'Yes' };
  return `<details class="slot wide pd-more-block"><summary>Supported exercises (${m.length})</summary><div class="pd-scroll"><table class="pd-table"><thead><tr><th>Exercise</th>${cols.map((c) => `<th>${esc(PREDICTION_TYPES.find((t) => t.id === c).label)}</th>`).join('')}</tr></thead><tbody>`
    + m.map((r) => `<tr><td>${esc(r.name)}${r.variantLabel ? ` <small>${esc(r.variantLabel)}</small>` : ''}</td>${cols.map((c) => `<td>${esc(short[r.types[c].state])}</td>`).join('')}</tr>`).join('')
    + '</tbody></table></div><p class="pd-small">“Calibrate” means a personal calibration is required first; “Research” means kept out of training views until its compatibility and accuracy are shown.</p></details>';
}
function limitations(state) {
  const consumer = MODELS.filter((m) => m.consumer !== false && m.status !== 'unsupported');
  return `<details class="slot wide pd-more-block"><summary>Model limitations</summary><ul class="pd-list">${consumer.map((m) => `<li><b>${esc(m.name)}</b> (${esc(STATE_LABELS[m.status])}): ${esc(m.limitations.join(' '))}</li>`).join('')}</ul></details>`
    + `<details class="slot wide pd-more-block"><summary>What ARETE does not predict</summary><p>${esc(state.prohibited.join('; '))}.</p></details>`;
}

/** The whole Predict section for one engine state. */
export function renderDashboard(state, { tab = 'strength', inputs = {} } = {}) {
  const exp = `<label class="pd-switch"><input type="checkbox" data-pd-exp${state.experimental ? ' checked' : ''}><span><b>Experimental predictions</b><small>Show personal estimates that passed a test on your own later sessions. Off by default; nothing is released yet.</small></span></label>`;
  if (!state.sections) return `<div class="pd-top">${exp}</div><div class="slot wide pd-empty-page"><h3>Nothing to predict from yet</h3><p>${esc(state.empty)}</p></div>${wizardOnly(state)}`;
  const setup = state.setups.length > 1 ? `<label class="pd-setup">Exercise setup <select data-pd-setup>${state.setups.map((s) => `<option value="${esc(s.key)}"${s.key === state.key ? ' selected' : ''}>${esc(s.label)} (${esc(s.sets)} sets)</option>`).join('')}</select></label>`
    : `<p class="pd-setup">${esc(state.setup.label)} · ${esc(state.setup.sets)} sets</p>`;
  const tabs = `<div class="pd-tabs" role="tablist" aria-label="Predict sections">${TABS.map(([id, label]) => `<button role="tab" data-pd-tab="${id}" aria-selected="${id === tab}"${id === tab ? ' class="on"' : ''}>${esc(label)}</button>`).join('')}</div>`;
  const body = tab === 'set' ? setSection(state.sections) : tab === 'readiness' ? readinessSection(state.sections) : tab === 'fatigue' ? fatigueSection(state.sections)
    : tab === 'calibration' ? calibrationSection(state) : strengthSection(state.sections, inputs);
  const legend = `<ul class="pd-legend">${['MEASURED', 'CALCULATED', 'PREDICTED', 'EXPERIMENTAL', 'UNAVAILABLE'].map((c) => `<li>${badge(c)}${esc(CATEGORY_NOTE[c])}${c === 'PREDICTED' ? ' None yet: no model has passed independent validation.' : ''}</li>`).join('')}</ul>`;
  return `<div class="pd-top">${setup}${exp}</div>${tabs}<div class="grid pd-grid">${body}</div>${legend}`;
}
function wizardOnly(state) {
  return `<h3 class="pd-h">Calibration guide</h3>${wizard(state)}${supportedExercises()}${limitations(state)}`;
}

// ── Mounting on the page ──────────────────────────────────────────────────────────────────────────────────────
const readJson = (storage, key) => { try { return JSON.parse(storage.getItem(key) || 'null') || {}; } catch { return {}; } };
const number = (v) => (v === '' || v == null || !finite(+v) ? null : +v);

/** Mount the dashboard in root. Reads the person's own data from storage; logs the estimates it computes. */
export function mountPredict(root, { storage = globalThis.localStorage, now = () => Date.now() } = {}) {
  let tab = 'strength', key = null, state = null;
  const inputsFor = (k) => readJson(storage, INPUTS_KEY)[k ?? '-'] ?? {};
  function compute() {
    const dataset = predictionDataset(storage), inputs = inputsFor(key);
    state = predictDashboard(dataset, { key, experimental: experimentalEnabled(storage), targetVelocity: number(inputs.targetVelocity), targetPercent: number(inputs.targetPercent),
      incrementKg: number(inputs.incrementKg), now: now() });
    key = state.key;
    if (state.records?.length) appendPredictions(storage, state.records);
    return inputsFor(key);
  }
  function render() { const inputs = compute(); root.innerHTML = renderDashboard(state, { tab, inputs }); }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pd-tab]');
    if (b) { tab = b.dataset.pdTab; root.innerHTML = renderDashboard(state, { tab, inputs: inputsFor(key) }); }
  });
  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-pd-exp]')) { try { if (t.checked) storage.setItem(EXPERIMENTAL_FLAG, '1'); else storage.removeItem(EXPERIMENTAL_FLAG); } catch {} render(); }
    else if (t.matches('[data-pd-setup]')) { key = t.value; render(); }
    else if (t.matches('[data-pd-input]')) {
      const all = readJson(storage, INPUTS_KEY), k = key ?? '-';
      all[k] = { ...(all[k] ?? {}), [t.dataset.pdInput]: number(t.value) };
      try { storage.setItem(INPUTS_KEY, JSON.stringify(all)); } catch {}
      render();
    }
  });
  render();
  return { refresh: render, state: () => state };
}

/** The logger's analytics: the current load–velocity profile(s) for one exercise, drawn from calibration sets only. */
export function exerciseProfileHtml(storage, exerciseName) {
  const norm = (x) => String(x ?? '').trim().toLowerCase();
  const { sets } = predictionDataset(storage);
  const own = sets.filter((s) => norm(s.exercise.name) === norm(exerciseName) && comparabilityKey(s));
  const profiles = [...currentProfiles(own).values()];
  const shown = profiles.filter((p) => p.status === 'available' && p.distinctLoads >= 3 && !p.needsReview).slice(0, 3);
  const link = '<a href="velocity.html#profile">Open profile</a>';
  if (!shown.length) {
    const why = profiles.at(-1)?.reasons?.map((r) => r.detail || r.message).join(' ') || 'Mark rested sets at three or more weights as load–velocity calibration sets.';
    return `<div class="velocity-summary velocity-detail">Load–velocity profile: build it from calibration sets. ${esc(why)} ${link}</div>`;
  }
  return shown.map((p) => `<div class="velocity-summary"><b>Load–velocity profile</b> ${badge('CALCULATED')}${profileChart(profileView(p))}<div class="velocity-detail">${esc(profileExplanation(p))} ${link}</div></div>`).join('');
}
