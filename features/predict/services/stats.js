// Deterministic statistics for ARETE Predict: least squares with full inference, Student t quantiles, inverse
// prediction and validation metrics. No randomness; the offline Python reference (scripts/predict/python, npm run predict:benchmark) agrees to 1e-9.
const finite = Number.isFinite;

export const mean = (xs) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN;
export function variance(xs) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1);
}
export const sd = (xs) => Math.sqrt(variance(xs));
export function median(xs) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
export function quantile(xs, p) {
  if (!xs.length || !(p >= 0 && p <= 1)) return NaN;
  const s = [...xs].sort((a, b) => a - b), h = (s.length - 1) * p, lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[Math.min(lo + 1, s.length - 1)]) - s[lo]);
}

// ── Student t (exact, through the regularised incomplete beta function) ────────────────────────────────────
function logGamma(z) {
  // Lanczos (g = 7, n = 9): ~15 significant digits for z > 0.
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
    12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}
function betaContinuedFraction(a, b, x) {
  const TINY = 1e-300;
  let c = 1, d = 1 - (a + b) * x / (a + 1);
  d = Math.abs(d) < TINY ? TINY : d; d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = m * (b - m) * x / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; d = Math.abs(d) < TINY ? TINY : d; c = 1 + aa / c; c = Math.abs(c) < TINY ? TINY : c; d = 1 / d; h *= d * c;
    aa = -(a + m) * (a + b + m) * x / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; d = Math.abs(d) < TINY ? TINY : d; c = 1 + aa / c; c = Math.abs(c) < TINY ? TINY : c; d = 1 / d;
    const del = d * c; h *= del;
    if (Math.abs(del - 1) < 1e-15) break;
  }
  return h;
}
/** Regularised incomplete beta I_x(a, b). */
export function incompleteBeta(x, a, b) {
  if (!(x >= 0 && x <= 1)) return NaN;
  if (x === 0 || x === 1) return x;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? front * betaContinuedFraction(a, b, x) / a : 1 - front * betaContinuedFraction(b, a, 1 - x) / b;
}
/** P(T ≤ t) for Student t with df degrees of freedom. */
export function tCdf(t, df) {
  if (!(df > 0) || Number.isNaN(t)) return NaN;
  if (t === Infinity) return 1;
  if (t === -Infinity) return 0;
  const tail = 0.5 * incompleteBeta(df / (df + t * t), df / 2, 0.5);
  return t >= 0 ? 1 - tail : tail;
}
/** Quantile of Student t: the t with P(T ≤ t) = p (bisection to machine precision). */
export function tQuantile(p, df) {
  if (!(p > 0 && p < 1) || !(df > 0)) return NaN;
  if (p === 0.5) return 0;
  if (p < 0.5) return -tQuantile(1 - p, df);
  let lo = 0, hi = 1;
  while (tCdf(hi, df) < p) { hi *= 2; if (hi > 1e12) return Infinity; }
  for (let i = 0; i < 200 && hi - lo > 1e-14 * Math.max(1, hi); i++) {
    const mid = (lo + hi) / 2;
    if (tCdf(mid, df) < p) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ── Least squares ──────────────────────────────────────────────────────────────────────────────────────────
function invert(A) {
  const n = A.length, M = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!finite(M[p][c]) || Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c]; for (let j = 0; j < 2 * n; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map((row) => row.slice(n));
}

/**
 * Polynomial least squares y = β0 + β1·x + … + βd·x^d (d = 1 linear, 2 quadratic) with inference.
 * x is centred internally for conditioning; coefficients are returned on the original scale.
 * → { degree, n, df, coefficients, s (residual SE), sse, r2, xMean, xRange, yRange, predict(x), mean CI, PI } | null
 */
export function polyFit(xs, ys, degree = 1) {
  const pairs = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => finite(x) && finite(y));
  const n = pairs.length, p = degree + 1;
  if (!(degree === 1 || degree === 2) || n < p) return null;
  const xMean = mean(pairs.map(([x]) => x)), yMean = mean(pairs.map(([, y]) => y));
  const row = (x) => Array.from({ length: p }, (_, k) => (x - xMean) ** k);
  const XtX = Array.from({ length: p }, () => Array(p).fill(0)), Xty = Array(p).fill(0);
  for (const [x, y] of pairs) { const r = row(x); for (let i = 0; i < p; i++) { Xty[i] += r[i] * y; for (let j = 0; j < p; j++) XtX[i][j] += r[i] * r[j]; } }
  const inv = invert(XtX);
  if (!inv) return null;
  const beta = inv.map((r) => r.reduce((s, v, j) => s + v * Xty[j], 0));
  const fitted = (x) => row(x).reduce((s, v, k) => s + v * beta[k], 0);
  const sse = pairs.reduce((s, [x, y]) => s + (y - fitted(x)) ** 2, 0), sst = pairs.reduce((s, [, y]) => s + (y - yMean) ** 2, 0);
  const df = n - p, s2 = df > 0 ? sse / df : NaN;
  // Original-scale coefficients: expand (x − m)^k.
  const coefficients = degree === 1
    ? { a: beta[0] - beta[1] * xMean, b: beta[1] }
    : { a: beta[0] - beta[1] * xMean + beta[2] * xMean * xMean, b: beta[1] - 2 * beta[2] * xMean, c: beta[2] };
  const leverage = (x) => { const r = row(x); return r.reduce((s, ri, i) => s + ri * r.reduce((t, rj, j) => t + inv[i][j] * rj, 0), 0); };
  const band = (x, level, extra) => {
    const y = fitted(x), t = tQuantile(1 - (1 - level) / 2, df);
    if (!(df > 0) || !finite(t)) return { estimate: y, lower: null, upper: null, df };
    const half = t * Math.sqrt(s2 * (extra + leverage(x)));
    return { estimate: y, lower: y - half, upper: y + half, df };
  };
  const xsOnly = pairs.map(([x]) => x), ysOnly = pairs.map(([, y]) => y);
  return {
    degree, n, df, coefficients, s: Math.sqrt(s2), sse, r2: sst > 0 ? 1 - sse / sst : null, xMean,
    sxx: pairs.reduce((s, [x]) => s + (x - xMean) ** 2, 0),
    covariance: finite(s2) ? inv.map((r) => r.map((v) => v * s2)) : null,
    xRange: [Math.min(...xsOnly), Math.max(...xsOnly)], yRange: [Math.min(...ysOnly), Math.max(...ysOnly)],
    predict: fitted,
    /** Confidence interval for the fitted mean at x (never use it as an individual prediction interval). */
    meanInterval: (x, level = 0.95) => band(x, level, 0),
    /** Prediction interval for one new observation at x. */
    predictionInterval: (x, level = 0.95) => band(x, level, 1),
  };
}
export const linearFit = (xs, ys) => polyFit(xs, ys, 1);

/**
 * Externally studentized residuals of a straight-line fit: t_i = e_i / (s_(i)·√(1 − h_i)), with s_(i) the residual
 * SE with observation i left out; t_i follows Student t with n − 3 df under the model. With the Bonferroni critical
 * value t(1 − α/(2n), n − 3) this is the standard single-outlier test (family-wise false-flag rate ≤ α).
 * → { rows: [{ residual, leverage, t, flagged }], critical, df } | null (needs n ≥ 4)
 */
export function outlierTest(fit, xs, ys, { alpha = 0.05 } = {}) {
  if (!fit || fit.degree !== 1 || fit.n < 4 || xs.length !== fit.n) return null;
  const df = fit.n - 3, critical = tQuantile(1 - alpha / (2 * fit.n), df);
  const rows = xs.map((x, i) => {
    const residual = ys[i] - fit.predict(x), leverage = 1 / fit.n + (x - fit.xMean) ** 2 / fit.sxx;
    const s2 = (fit.sse - residual * residual / (1 - leverage)) / df;
    const t = s2 > 0 ? residual / Math.sqrt(s2 * (1 - leverage)) : residual === 0 ? 0 : Math.sign(residual) * Infinity;
    return { residual, leverage, t, flagged: Math.abs(t) > critical };
  });
  return { rows, critical, df, alpha };
}

/**
 * Inverse prediction for a straight line y = a + b·x (Fieller / classical calibration): the x at which y = y0,
 * with its interval. m = number of observations averaged into y0 (0 when y0 is a fixed target, not a measurement).
 * → { estimate, lower, upper, bounded } — bounded false (no finite interval) when the slope is not clearly
 *   different from zero at this level (g ≥ 1).
 */
export function inversePrediction(fit, y0, { level = 0.95, m = 1 } = {}) {
  if (!fit || fit.degree !== 1 || !finite(y0)) return null;
  const { a, b } = fit.coefficients, estimate = (y0 - a) / b;
  if (!finite(estimate) || b === 0) return null;
  if (!(fit.df > 0) || !(fit.s > 0)) return { estimate, lower: null, upper: null, bounded: false };
  const t = tQuantile(1 - (1 - level) / 2, fit.df), g = (t * t * fit.s * fit.s) / (b * b * fit.sxx);
  if (!(g < 1)) return { estimate, lower: null, upper: null, bounded: false };
  const k = m > 0 ? 1 / m : 0, d = estimate - fit.xMean;
  const half = (t * fit.s / Math.abs(b)) * Math.sqrt(d * d / fit.sxx + (1 - g) * (k + 1 / fit.n));
  const lo = fit.xMean + (d - half) / (1 - g), hi = fit.xMean + (d + half) / (1 - g);
  return { estimate, lower: Math.min(lo, hi), upper: Math.max(lo, hi), bounded: true };
}

// ── Validation metrics (spec §51) ──────────────────────────────────────────────────────────────────────────
/**
 * rows: [{ predicted, actual, lower?, upper? }]. error = predicted − actual (positive = overestimate; for RIR and
 * RTF, overestimating what remains is the dangerous direction). Counts only rows with finite values; `coverage`
 * only over rows that carry an interval.
 */
export function errorMetrics(rows, { discrete = false } = {}) {
  const ok = rows.filter((r) => finite(r.predicted) && finite(r.actual));
  if (!ok.length) return { n: 0 };
  const e = ok.map((r) => r.predicted - r.actual), abs = e.map(Math.abs);
  const withBounds = ok.filter((r) => finite(r.lower) && finite(r.upper));
  const out = {
    n: ok.length, mae: mean(abs), rmse: Math.sqrt(mean(e.map((x) => x * x))), bias: mean(e), medianAbsoluteError: median(abs),
    errorSd: ok.length > 1 ? sd(e) : null, maxAbsoluteError: Math.max(...abs),
    errorQuantiles: { p05: quantile(e, 0.05), p25: quantile(e, 0.25), p50: quantile(e, 0.5), p75: quantile(e, 0.75), p95: quantile(e, 0.95) },
    overestimates: e.filter((x) => x > 0).length / ok.length, underestimates: e.filter((x) => x < 0).length / ok.length,
    intervals: withBounds.length,
    coverage: withBounds.length ? withBounds.filter((r) => r.actual >= r.lower && r.actual <= r.upper).length / withBounds.length : null,
  };
  if (discrete) Object.assign(out, {
    exact: ok.filter((r) => Math.round(r.predicted) === r.actual).length / ok.length,
    withinOne: abs.filter((x) => x <= 1).length / ok.length, withinTwo: abs.filter((x) => x <= 2).length / ok.length,
  });
  return out;
}
/** errorMetrics per group (by load, set number, proximity to failure …). */
export function metricsBy(rows, key, opts) {
  const groups = new Map();
  for (const r of rows) { const k = key(r); if (k == null) continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
  return Object.fromEntries([...groups].map(([k, g]) => [k, errorMetrics(g, opts)]));
}
