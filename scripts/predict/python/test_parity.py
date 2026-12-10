"""JavaScript <-> Python parity for ARETE Predict's statistics (spec section 8).

The production JavaScript (features/predict/services/stats.js and friends) must agree with an independent offline
reference. `npm run predict:benchmark` writes the cases with the JavaScript results to PREDICT_PARITY_FILE and runs
this file; every value is recomputed here with statsmodels, SciPy and NumPy by a different method where one exists
(QR least squares instead of centred normal equations; root finding instead of the Fieller closed form).
"""
import json
import math
import os

import numpy as np
import pytest
import scipy.stats as st
import statsmodels.api as sm
from scipy.optimize import brentq
from statsmodels.stats.outliers_influence import OLSInfluence

PATH = os.environ.get("PREDICT_PARITY_FILE")
pytestmark = pytest.mark.skipif(not PATH or not os.path.exists(PATH), reason="run through npm run predict:benchmark")
CASES = json.load(open(PATH, encoding="utf8")) if PATH and os.path.exists(PATH) else {}
RTOL = 1e-9


def close(js, py, rtol=RTOL, atol=1e-12, what=""):
    assert js is not None, f"{what}: JavaScript returned nothing"
    assert math.isclose(js, py, rel_tol=rtol, abs_tol=atol), f"{what}: JavaScript {js!r} vs Python {py!r}"


def ols(case):
    x = np.asarray(case["xs"], float)
    X = np.column_stack([x ** k for k in range(case["degree"] + 1)])
    return sm.OLS(np.asarray(case["ys"], float), X).fit(method="qr"), X


def design(x, degree):
    x = np.asarray(x, float)
    return np.column_stack([x ** k for k in range(degree + 1)])


@pytest.mark.parametrize("case", CASES.get("lines", []) + CASES.get("quadratics", []), ids=lambda c: c["name"])
def test_least_squares_and_intervals(case):
    res, _ = ols(case)
    js = case["js"]
    # Pontius is badly scaled (x up to 3e6): agreement to 1e-7 relative is the reference's own accuracy there.
    rtol = 1e-7 if case["name"] == "pontius" else RTOL
    for i, b in enumerate(js["coef"]):
        close(b, res.params[i], rtol=rtol, atol=1e-18, what=f"{case['name']} B{i}")
    close(js["s"], math.sqrt(res.scale), rtol=rtol, what=f"{case['name']} residual SE")
    close(js["r2"], res.rsquared, rtol=rtol, what=f"{case['name']} R2")
    frame = res.get_prediction(design(case["xq"], case["degree"])).summary_frame(alpha=1 - case["level"])
    for k, (lo, hi) in enumerate(js["pi"]):
        close(lo, frame["obs_ci_lower"].iloc[k], rtol=rtol, what=f"{case['name']} PI lower at {case['xq'][k]}")
        close(hi, frame["obs_ci_upper"].iloc[k], rtol=rtol, what=f"{case['name']} PI upper at {case['xq'][k]}")
    for k, (lo, hi) in enumerate(js.get("ci", [])):
        close(lo, frame["mean_ci_lower"].iloc[k], what=f"{case['name']} mean CI lower")
        close(hi, frame["mean_ci_upper"].iloc[k], what=f"{case['name']} mean CI upper")


@pytest.mark.parametrize("case", [c for c in CASES.get("lines", []) if c["js"].get("outliers")], ids=lambda c: c["name"])
def test_outlier_test(case):
    res, _ = ols(case)
    o = case["js"]["outliers"]
    n = len(case["xs"])
    t = OLSInfluence(res).resid_studentized_external
    critical = st.t.ppf(1 - o["alpha"] / (2 * n), n - 3)
    close(o["critical"], critical, what="Bonferroni critical value")
    for i in range(n):
        close(o["t"][i], t[i], rtol=1e-8, what=f"studentized residual {i}")
        assert o["flagged"][i] == bool(abs(t[i]) > critical), f"flag {i}"


def test_student_t():
    for q in CASES.get("t", {}).get("quantiles", []):
        close(q["js"], st.t.ppf(q["p"], q["df"]), rtol=1e-10, what=f"t quantile p={q['p']} df={q['df']}")
    for c in CASES.get("t", {}).get("cdf", []):
        close(c["js"], st.t.cdf(c["t"], c["df"]), rtol=1e-10, atol=1e-14, what=f"t cdf t={c['t']} df={c['df']}")


def test_fieller_by_root_finding():
    lines = {c["name"]: c for c in CASES.get("lines", [])}
    for f in CASES.get("fieller", []):
        case = lines[f["line"]]
        x = np.asarray(case["xs"], float)
        res, _ = ols(case)
        a, b = res.params
        n, df, s = len(x), res.df_resid, math.sqrt(res.scale)
        t = st.t.ppf(1 - (1 - f["level"]) / 2, df)
        xbar, sxx = x.mean(), ((x - x.mean()) ** 2).sum()
        k = 1.0 / f["m"] if f["m"] > 0 else 0.0
        band = lambda z: (f["y0"] - (a + b * z)) ** 2 - t * t * s * s * (k + 1 / n + (z - xbar) ** 2 / sxx)
        g = t * t * s * s / (b * b * sxx)
        js = f["js"]
        close(js["estimate"], (f["y0"] - a) / b, what="inverse estimate")
        if not g < 1:
            assert js["bounded"] is False
            continue
        est = (f["y0"] - a) / b
        assert band(est) <= 0
        step = max(1.0, abs(est))
        lo = est - step
        while band(lo) <= 0:
            lo -= step
        hi = est + step
        while band(hi) <= 0:
            hi += step
        lower, upper = brentq(band, lo, est, xtol=1e-14, rtol=1e-15), brentq(band, est, hi, xtol=1e-14, rtol=1e-15)
        assert js["bounded"] is True
        close(js["lower"], lower, rtol=1e-9, what=f"Fieller lower {f['line']} y0={f['y0']} m={f['m']}")
        close(js["upper"], upper, rtol=1e-9, what=f"Fieller upper {f['line']} y0={f['y0']} m={f['m']}")


def test_reliability():
    for r in CASES.get("reliability", []):
        v = np.asarray(r["values"], float)
        d = np.diff(v)
        te = d.std(ddof=1) / math.sqrt(2)
        close(r["js"]["te"], te, what="typical error")
        close(r["js"]["sdc95"], 1.96 * math.sqrt(2) * te, what="SDC95")
        close(r["js"]["trendP"], st.ttest_1samp(d, 0).pvalue, rtol=1e-9, what="trend p")


def test_error_metrics_and_agreement():
    for m in CASES.get("metrics", []):
        rows = [r for r in m["rows"] if r["predicted"] is not None and r["actual"] is not None]
        e = np.array([r["predicted"] - r["actual"] for r in rows])
        js = m["js"]
        close(js["mae"], np.abs(e).mean(), what="MAE")
        close(js["rmse"], math.sqrt((e ** 2).mean()), what="RMSE")
        close(js["bias"], e.mean(), what="bias")
        close(js["medianAbsoluteError"], float(np.median(np.abs(e))), what="median absolute error")
        for key, p in (("p05", 0.05), ("p25", 0.25), ("p50", 0.5), ("p75", 0.75), ("p95", 0.95)):
            close(js["errorQuantiles"][key], float(np.quantile(e, p)), what=f"error quantile {key}")
        bounded = [r for r in rows if r["lower"] is not None and r["upper"] is not None]
        close(js["coverage"], sum(r["lower"] <= r["actual"] <= r["upper"] for r in bounded) / len(bounded), what="coverage")
    for a in CASES.get("agreement", []):
        d = np.array([r["predicted"] - r["actual"] for r in a["rows"]])
        close(a["js"]["bias"], d.mean(), what="Bland-Altman bias")
        close(a["js"]["sd"], d.std(ddof=1), what="Bland-Altman SD")
        close(a["js"]["loa"][0], d.mean() - 1.96 * d.std(ddof=1), what="lower limit")
        close(a["js"]["loa"][1], d.mean() + 1.96 * d.std(ddof=1), what="upper limit")


def test_reference_itself_matches_nist():
    """The reference is only a reference if it is right: statsmodels against NIST's certified Norris and Pontius."""
    certified = {"norris": [-0.262323073774029, 1.00211681802045], "pontius": [0.673565789473684e-3, 0.732059160401003e-6, -0.316081871345029e-14]}
    for case in CASES.get("lines", []) + CASES.get("quadratics", []):
        if case["name"] in certified:
            res, _ = ols(case)
            for i, b in enumerate(certified[case["name"]]):
                close(res.params[i], b, rtol=1e-8, atol=0, what=f"statsmodels {case['name']} B{i} vs NIST")
