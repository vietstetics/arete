// External numerical benchmark (spec §59): ARETE's least squares against NIST's certified results for the Norris
// (linear) and Pontius (quadratic, badly scaled) reference datasets. LRE ≈ number of correct significant digits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { polyFit } from '../services/stats.js';
import { NORRIS, PONTIUS, lre } from './reference/nist-strd.js';

/** Original-scale coefficient covariance from polyFit's centred-design covariance: T·C·Tᵀ. */
function originalCovariance(fit) {
  const m = fit.xMean, C = fit.covariance;
  const T = fit.degree === 1 ? [[1, -m], [0, 1]] : [[1, -m, m * m], [0, 1, -2 * m], [0, 0, 1]];
  const TC = T.map((r) => C[0].map((_, j) => r.reduce((s, t, k) => s + t * C[k][j], 0)));
  return TC.map((r) => T.map((t) => r.reduce((s, v, k) => s + v * t[k], 0)));
}

for (const [name, d, digits] of [['Norris', NORRIS, 11], ['Pontius', PONTIUS, 11]]) {
  test(`NIST StRD ${name}: coefficients, standard errors, residual SD and R² match the certified values`, () => {
    const fit = polyFit(d.data.map(([, x]) => x), d.data.map(([y]) => y), d.degree);
    const coef = d.degree === 1 ? [fit.coefficients.a, fit.coefficients.b] : [fit.coefficients.a, fit.coefficients.b, fit.coefficients.c];
    const cov = originalCovariance(fit), se = cov.map((r, i) => Math.sqrt(r[i]));
    assert.equal(fit.df, d.certified.residualDf);
    coef.forEach((b, i) => assert.ok(lre(b, d.certified.b[i]) >= digits, `B${i}: ${b} vs ${d.certified.b[i]} (LRE ${lre(b, d.certified.b[i]).toFixed(1)})`));
    se.forEach((s, i) => assert.ok(lre(s, d.certified.sd[i]) >= 8, `SD(B${i}): ${s} vs ${d.certified.sd[i]} (LRE ${lre(s, d.certified.sd[i]).toFixed(1)})`));
    assert.ok(lre(fit.s, d.certified.residualSd) >= digits, `residual SD LRE ${lre(fit.s, d.certified.residualSd)}`);
    assert.ok(lre(fit.sse, d.certified.residualSS) >= digits);
    assert.ok(lre(fit.r2, d.certified.r2) >= digits);
  });
}
