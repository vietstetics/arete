# ARETE Predict: offline Python reference

An isolated, version-pinned Python environment (spec §8) used only by developers. The app never ships Python. Its jobs:

- Check that the production JavaScript statistics agree with an independent implementation.
- Support regression fitting, residual analysis and bootstrap work when studying real data.

## Set up (once)

```
python -m venv scripts/predict/python/.venv
scripts/predict/python/.venv/Scripts/python -m pip install -r scripts/predict/python/requirements.txt
```

`requirements.txt` pins the exact versions that were verified (Python 3.14.6): NumPy, SciPy, pandas, scikit-learn, statsmodels, Matplotlib and pytest, plus their dependencies. The `.venv` folder is never committed.

## Run

`npm run predict:benchmark` does three things:

1. It writes the parity cases with the JavaScript results to `validation-data/predict/parity/js-results.json`.
2. It runs `test_parity.py` with this environment.
3. It reports `passed`, `failed` or `not-run`.

The reference recomputes each value by a different method where one exists:

- QR least squares (statsmodels), where the JavaScript uses centred normal equations.
- Root finding on the prediction band, where the JavaScript uses the Fieller closed form.
- SciPy's Student t.
- statsmodels' externally studentized residuals.
- NumPy metrics.

The reference itself is checked against NIST's certified Norris and Pontius results.
