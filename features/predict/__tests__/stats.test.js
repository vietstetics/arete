// Spec §59 mathematical tests for the statistics engine. Reference values are closed forms or computed independently
// (Student t for df 5 and 17 by Simpson integration of the t density in Python, 2026-12-10), never read back from the
// module under test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mean, variance, median, quantile, tCdf, tQuantile, polyFit, inversePrediction, errorMetrics, metricsBy, outlierTest } from '../services/stats.js';

const close = (a, b, tol, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);

test('Student t quantiles match closed forms and independent integration', () => {
  for (const p of [0.9, 0.975, 0.99375]) {
    close(tQuantile(p, 1), Math.tan(Math.PI * (p - 0.5)), 1e-8 * Math.tan(Math.PI * (p - 0.5)), `df 1, p ${p}`);
    close(tQuantile(p, 2), (2 * p - 1) / Math.sqrt(2 * p * (1 - p)), 1e-8, `df 2, p ${p}`);
  }
  close(tQuantile(0.975, 5), 2.570581835636167, 1e-8, 'df 5');
  close(tQuantile(1 - 0.05 / 16, 5), 4.525716258653768, 1e-8, 'df 5, Bonferroni n = 8');
  close(tQuantile(1 - 0.05 / 40, 17), 3.54294882164956, 1e-8, 'df 17, Bonferroni n = 20');
  close(tQuantile(0.025, 7), -tQuantile(0.975, 7), 1e-12, 'symmetric');
  assert.equal(tQuantile(0.5, 3), 0); assert.equal(tCdf(0, 4), 0.5);
  close(tCdf(tQuantile(0.9, 11), 11), 0.9, 1e-10, 'cdf inverts the quantile');
  for (const bad of [[0, 3], [1, 3], [0.5, 0], [NaN, 3], [0.9, -1]]) assert.ok(Number.isNaN(tQuantile(...bad)), `NaN for ${bad}`);
});

test('descriptive statistics', () => {
  assert.equal(mean([1, 2, 3, 6]), 3); assert.ok(Number.isNaN(mean([])));
  assert.equal(variance([1, 2, 3, 6]), 14 / 3); assert.ok(Number.isNaN(variance([4])));
  assert.equal(median([5, 1, 3]), 3); assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(quantile([1, 2, 3, 4, 5], 0.25), 2); assert.ok(Number.isNaN(quantile([1, 2], 1.5)));
});

test('linear regression: closed-form coefficients, residual SE, mean and prediction intervals', () => {
  const xs = [40, 60, 80, 100, 120], ys = [1.21, 0.98, 0.83, 0.58, 0.41];
  const n = 5, mx = mean(xs), my = mean(ys), sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / sxx, a = my - b * mx;
  const sse = xs.reduce((s, x, i) => s + (ys[i] - a - b * x) ** 2, 0), s = Math.sqrt(sse / 3);
  const fit = polyFit(xs, ys, 1);
  close(fit.coefficients.a, a, 1e-12); close(fit.coefficients.b, b, 1e-12); close(fit.s, s, 1e-12); assert.equal(fit.df, 3);
  close(fit.r2, 1 - sse / ys.reduce((t, y) => t + (y - my) ** 2, 0), 1e-12);
  const t = tQuantile(0.975, 3);
  for (const x0 of [40, 85, 150]) {
    const y0 = a + b * x0, lev = 1 / n + (x0 - mx) ** 2 / sxx;
    const pi = fit.predictionInterval(x0), ci = fit.meanInterval(x0);
    close(pi.lower, y0 - t * s * Math.sqrt(1 + lev), 1e-10, `PI lower at ${x0}`); close(pi.upper, y0 + t * s * Math.sqrt(1 + lev), 1e-10);
    close(ci.lower, y0 - t * s * Math.sqrt(lev), 1e-10, `CI lower at ${x0}`);
    assert.ok(pi.upper - pi.lower > ci.upper - ci.lower, 'the individual interval is always wider than the mean interval');
  }
  const far = fit.predictionInterval(300), near = fit.predictionInterval(mx);
  assert.ok(far.upper - far.lower > near.upper - near.lower, 'extrapolation widens the interval');
});

test('polynomial regression recovers an exact quadratic and refuses unidentifiable fits', () => {
  const xs = [0.2, 0.35, 0.5, 0.65, 0.8, 0.95], ys = xs.map((x) => 2 - 3 * x + 0.5 * x * x);
  const q = polyFit(xs, ys, 2);
  close(q.coefficients.a, 2, 1e-9); close(q.coefficients.b, -3, 1e-9); close(q.coefficients.c, 0.5, 1e-9);
  assert.equal(q.df, 3); close(q.sse, 0, 1e-20);
  assert.equal(polyFit([1, 2], [1, 2], 2), null, 'fewer points than coefficients');
  assert.equal(polyFit([3, 3, 3], [1, 2, 3], 1), null, 'one distinct x: singular');
  assert.equal(polyFit([1, 2, 3], [1, 2, 3], 3), null, 'only degree 1 or 2');
  const withNaN = polyFit([1, 2, NaN, 4, 5], [2, 4, 7, 8, Infinity], 1);
  assert.equal(withNaN.n, 3, 'non-finite pairs are dropped, never coerced');
  const two = polyFit([50, 90], [1.1, 0.7], 1);
  assert.equal(two.df, 0); assert.equal(two.predictionInterval(70).lower, null, 'no interval without residual degrees of freedom');
});

test('inverse prediction (Fieller): closed form, fixed targets, unbounded and invalid cases', () => {
  const xs = [40, 60, 80, 100, 120], ys = [1.21, 0.98, 0.83, 0.58, 0.41], fit = polyFit(xs, ys, 1);
  const { a, b } = fit.coefficients, t = tQuantile(0.975, 3), n = 5, mx = mean(xs);
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0), g = t * t * fit.s * fit.s / (b * b * sxx);
  for (const m of [1, 0]) {
    const y0 = 0.3, x0 = (y0 - a) / b, d = x0 - mx, k = m > 0 ? 1 / m : 0;
    const half = (t * fit.s / Math.abs(b)) * Math.sqrt(d * d / sxx + (1 - g) * (k + 1 / n));
    const r = inversePrediction(fit, y0, { m });
    close(r.estimate, x0, 1e-10); close(r.lower, mx + (d - half) / (1 - g), 1e-9, `lower m=${m}`); close(r.upper, mx + (d + half) / (1 - g), 1e-9);
    assert.equal(r.bounded, true);
  }
  assert.ok(inversePrediction(fit, 0.3, { m: 0 }).upper - inversePrediction(fit, 0.3, { m: 0 }).lower < inversePrediction(fit, 0.3, { m: 1 }).upper - inversePrediction(fit, 0.3, { m: 1 }).lower,
    'a fixed target carries no observation noise');
  const flat = polyFit([40, 60, 80, 100], [0.9, 0.7, 0.95, 0.72], 1);
  assert.equal(inversePrediction(flat, 0.5).bounded, false, 'slope not clearly non-zero: no finite interval');
  assert.equal(inversePrediction(polyFit([1, 2, 3, 4], [1, 4, 9, 16], 2), 5), null, 'straight lines only');
  assert.equal(inversePrediction(fit, NaN), null);
  assert.equal(inversePrediction(polyFit([1, 2, 3], [5, 5, 5], 1), 4), null, 'zero slope: no inverse');
});

test('validation metrics: signed errors, direction, discrete accuracy and coverage', () => {
  const rows = [{ predicted: 3, actual: 2, lower: 1, upper: 4 }, { predicted: 5, actual: 5, lower: 4.5, upper: 4.9 }, { predicted: 2, actual: 4 }, { predicted: NaN, actual: 1 }];
  const m = errorMetrics(rows, { discrete: true });
  assert.equal(m.n, 3); assert.equal(m.mae, 1); close(m.rmse, Math.sqrt(5 / 3), 1e-12); close(m.bias, -1 / 3, 1e-12);
  assert.equal(m.medianAbsoluteError, 1); close(m.overestimates, 1 / 3, 1e-12); close(m.underestimates, 1 / 3, 1e-12);
  close(m.exact, 1 / 3, 1e-12); close(m.withinOne, 2 / 3, 1e-12); assert.equal(m.withinTwo, 1);
  assert.equal(m.intervals, 2); assert.equal(m.coverage, 0.5);
  assert.deepEqual(errorMetrics([]), { n: 0 });
  const by = metricsBy([{ predicted: 1, actual: 1, load: 80 }, { predicted: 3, actual: 1, load: 100 }], (r) => r.load);
  assert.equal(by[80].mae, 0); assert.equal(by[100].mae, 2);
});

test('outlier test: externally studentized residuals equal leave-one-out deleted residuals', () => {
  const xs = [30, 40, 50, 60, 70, 80, 90, 100], ys = [1.31, 1.18, 1.11, 1.05, 0.88, 0.79, 0.72, 0.75];
  const fit = polyFit(xs, ys, 1), test1 = outlierTest(fit, xs, ys);
  assert.equal(test1.df, 5); close(test1.critical, 4.525716258653768, 1e-8);
  xs.forEach((x, i) => {
    const rx = xs.filter((_, j) => j !== i), ry = ys.filter((_, j) => j !== i), n = rx.length, mx = mean(rx);
    const sxx = rx.reduce((s, v) => s + (v - mx) ** 2, 0), b = rx.reduce((s, v, j) => s + (v - mx) * (ry[j] - mean(ry)), 0) / sxx, a = mean(ry) - b * mx;
    const s = Math.sqrt(rx.reduce((t, v, j) => t + (ry[j] - a - b * v) ** 2, 0) / (n - 2));
    const deleted = (ys[i] - (a + b * x)) / (s * Math.sqrt(1 + 1 / n + (x - mx) ** 2 / sxx));
    close(test1.rows[i].t, deleted, 1e-9, `set ${i}`);
  });
  assert.equal(outlierTest(polyFit([1, 2, 3], [3, 2, 1.1], 1), [1, 2, 3], [3, 2, 1.1]), null, 'needs four or more points');
});
