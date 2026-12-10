# ARETE Predict: audit, changes and what remains

Status on 10 December 2026, engine 1.0.0. The science behind every model is in [ARETE_PREDICTION_SCIENCE.md](ARETE_PREDICTION_SCIENCE.md), generated from the registries.

## 1. What existed before Predict (the audit)

| Area | Before | Problem against the spec |
| --- | --- | --- |
| Estimates (`features/velocity/services/predictions.js`, `personal-v1`) | Individual ridge regression for RIR from reported or failure labels; RPE = 10 − RIR near failure; a load–speed line through maximal-intent sets read at the person's tested 1RM speed; an optional Epley estimate per set. Shown once held-out session errors met fixed limits. | No calibration protocol (any maximal-intent set entered the line); ranges were the largest past error, not an interval; no support matrix, so every exercise could get an estimate; Epley's source methodology could not be verified. |
| Readiness (`features/velocity/services/readiness.js`) | Today's first set against the median of 2 or more earlier sessions at the same weight; within 5% "as usual", 5% and 10% flagged. | Fixed percentages, not the person's own session-to-session variation. |
| Progression suggestion (`features/training/services/progression.js`) | A readiness of "low" turned an earned weight increase into "hold". | Followed the fixed-percentage readiness. |
| Logger (`workouts.html`) | Reported RPE and RIR, failure endpoint, maximal intent, tested 1RM and Epley checkboxes; a strength table and load–speed plot from `personal-v1`. PRs and the progress chart use an Epley e1RM from logged reps (not velocity). | The Epley opt-in and the plot showed unvalidated estimates. |
| Camera page (`curl-lab.html`) | Computed `personal-v1` estimates at save and their error against typed RIR and RPE. | As above. |
| Velocity page (`velocity.html`) | Placeholder slots, Predict included (1RM, RIR, RPE, fatigue profile, rest recommendation). | Nothing built; a rest recommendation has no supported model. |
| Data | Camera sets in `arete_velocity_sets` and on logged sets, synced through `user_data`; `velocity_sets` and `exercise_sets` tables in `supabase/schema.sql`. Per-exercise measured point and quantity in the tracking registry (VBT 2.0). | No place for calibration sessions, personal models, prediction history or validation results. |

The velocity tracker itself (pose, plate and patch tracking, timing, rep detection, speed) was not changed by Predict.

## 2. What Predict changed

- **New system:** `features/predict/` (data, services, ui and tests), downstream of the tracker. It adapts saved set records (`services/measurement.js`) and never measures anything itself.
- **Retired:** `personal-v1`. `features/velocity/services/predictions.js` is now a thin adapter over the Predict engine with the same entry point (`predictionsForSet`), so the logger and camera page keep working. Epley is research-only: its checkbox is gone from the logger and the camera page. Old sets keep their stored flag, which nothing reads for display.
- **Readiness:** judged against the person's typical error and SDC95 from 3 or more comparable sessions (`features/predict/services/readiness.js`); the velocity module keeps only the shared same-load and set-speed definitions. Progression's hold now follows readiness "below".
- **Logger:** a "Load–velocity calibration set" label, Predict's profile card in the exercise analytics with a link to the Predict tab, and a strength table that shows a stored estimate only if Predict made it and would show it now (earlier `personal-v1` values read "Earlier model, retired").
- **Camera page:** the programme's velocity-loss limit (`vlStop`) alerts once per set; Predict gets the stored experimental setting, the logger's tested maxima and the limit; outside the demo, computed estimates are logged.
- **Velocity page:** the Predict tab is the dashboard (Strength, Set performance, Readiness, Fatigue & recovery, Calibration). The other three sections are still placeholders.
- **Prediction log:** `arete_predict_log`, append-only, one record per prediction id, capped at 1,000 with the number dropped kept in `arete_predict_log_meta`. It syncs with the other `arete_` keys through `user_data`. The `predict_results` table exists, but nothing writes to it from the app yet.
- **Offline cache:** `sw.js` lists the Predict modules (cache `arete-v86`).

## 3. Where each deliverable lives (spec §70)

| # | Deliverable | Where |
| --- | --- | --- |
| 1 | Audit of the existing system | Section 1 above |
| 2 | Evidence registry | `features/predict/data/evidence.js` (26 records); `predict_evidence` table |
| 3 | Verified references | Each record's `verification` (full text, abstract or metadata; methodology read or not); [science document](ARETE_PREDICTION_SCIENCE.md) |
| 4 | Exercise support matrix | `features/predict/services/support.js`; `npm run predict:exercise-support`; appendix of the science document |
| 5 | Calibration architecture | `data/calibration.js` (six workflows), calibration labels in the logger, `services/strength.js` and `services/personalModels.js`, `predict_calibration_*` tables |
| 6 | Load–velocity regression | `services/strength.js` (OLS with prediction intervals and influence checks), `services/stats.js` (least squares checked against NIST StRD certified values; t quantiles against an independent numerical integration; parity with a Python reference in `predict:benchmark`) |
| 7 | Estimated 1RM | `estimateOneRm` (the person's own 1RM speed, Fieller interval) |
| 8 | Relative intensity | `relativeIntensity` |
| 9 | Target load | `targetVelocityLoad`, `targetPercentLoad`, `nextSetLoad` |
| 10 | Repetition capacity | `services/repetitions.js` `predictRtf` |
| 11 | Individual RIR | `predictRir`, `predictRirFromRtf`, walk-forward model selection |
| 12 | RPE equivalent | `services/rpe.js` with `data/rpeScale.js` |
| 13 | Readiness | `services/readiness.js` |
| 14 | Velocity-loss analytics | `services/fatigue.js` (`velocityLoss`, `vlThresholdController`) |
| 15 | Between-set analytics | `betweenSetSeries`, `startComparison` |
| 16 | Recovery infrastructure | `recoveryObservations` (observations only; rest duration is not predicted) |
| 17 | Progression analytics | `services/progression.js` |
| 18 | Uncertainty engine | `services/uncertainty.js`, `coverageCheck` and `conformalScale` in `services/validation.js` |
| 19 | Supabase migrations | `supabase/predict.sql`, `supabase/predict-registry.sql` (generated by `npm run predict:registry-sql`) |
| 20 | User interface | `velocity.html#predict` (`features/predict/ui/dashboard.js`, `css/predict.css`); logger profile card and labels |
| 21 | Calibration wizard | The Calibration tab's guide: each workflow's purpose, what to record, protocol, conditions, safety and this setup's progress |
| 22 | Integrity tests | `features/predict/__tests__/`; `INTEGRITY_TESTS` in `scripts/predict/cli.mjs` maps each spec §60 rule to its tests |
| 23 | Benchmark tools | `npm run predict:benchmark`, `predict:compare-models`, `predict:validate` |
| 24 | Executed test results | Section 6 below |
| 25 | Independent prediction results | None: no real outcome data exists yet (section 5) |
| 26 | Unsupported predictions | “What ARETE does not predict” and “Models kept out of training views” in the science document |
| 27 | Data still to collect | Section 4 |
| 28 | Validation still needed | Section 5 |

## 4. Data still to collect

1. **Camera speed against a reference device**, per exercise and camera position, in the Validation Lab (it had 0 sessions on 10 December 2026). Until a setup's scale is reference-checked, loads for a target speed stay hidden.
2. **Load–velocity calibration sessions**: rested sets at three or more weights, every repetition as fast as possible, labelled in the logger. A second session tests the first.
3. **Tested 1RMs after a calibration**, with a camera-tracked maximal single for the person's own 1RM speed, so the estimated 1RM can be compared with a later measured one. Only for people who already test maxima.
4. **Confirmed failure sets** (optional), with the endpoint (technical or momentary) recorded, over two or more sessions, for repetition capacity and RIR.
5. **Standardised warm-up sets** at the same weight in three or more sessions, for readiness variation.
6. **Rest times** with each set, for the recovery observation dataset.

## 5. Validation still needed

- **No ARETE prediction has been evaluated against outcome data.** All 26 evidence records have the ARETE status "not tested", and no prediction model is independently evaluated or release-eligible. The five release-eligible models are calculations from measured speed: velocity loss, its threshold alert, the change in start speed between sets, the recovery ratio and same-load progression. Nothing is shown as PREDICTED.
- **Personal tests are not independent evaluation.** An EXPERIMENTAL estimate passed a test on the same person's later sessions; moving a model to "independently evaluated" needs outcomes from data not used to develop it, judged against criteria set in advance (the §52 objectives are provisional engineering targets, not research findings).
- **Prospective check:** logged predictions (with their model version and inputs) can be compared with later outcomes once real sets and tests exist: `npm run predict:sync` (it signs in with the Validation Lab account in `.env.validation`), then `npm run predict:validate`.
- **Range coverage on real data:** the coverage test and widening have only run on simulated data.
- **Other exercises:** an estimated 1RM can be calibrated only on the bench press, barbell squat, Smith machine squat (plates visible) and barbell deadlift, and RIR only on the bench press and barbell squat. The rest stay research candidates until exercise-specific evidence is reviewed. Speeds measured at a body point rather than the resistance need their own validated quantity first.
- **Smith machine bench press**, named in spec §43, is not an exercise in the tracking registry, so it has no support row (the Low-Incline Smith Press is a different lift).
- **Epley** stays research-only unless its source methodology can be verified.

## 6. Tests

| Command | What it checks |
| --- | --- |
| `npm run test:predict` | Measurement adapter, eligibility, statistics (NIST), strength, repetitions, analytics, validation, engine, store, dashboard |
| `npm run test:predict-sql` | The migrations in PGlite: own-row security, append-only tables, RIR label rule, result checks |
| `npm run test:predict-browser` | The Predict tab on a phone-sized screen, the experimental setting, the logger and camera page loading |
| `npm run predict:science-audit` | Registry consistency, the science document being current, and every §60 integrity rule having a passing test |
| `npm run predict:validate -- --synthetic` | The validation pipeline end to end on a simulated lifter (a software check, never evidence) |

Simulated data only ever checks the software. It is never a baseline or evidence of accuracy.

### Results on 10 December 2026

| Check | Result |
| --- | --- |
| Every feature test (`node --test` over `features/**/*.test.js`) | 773 pass, 0 fail (Predict 99, velocity 249) |
| `npm run typecheck` | Passes |
| `npm run test:predict-sql` | 10 pass |
| `npm run test:predict-browser` | 5 tabs render on a phone-sized screen. With the setting off: 4 unavailable and 1 measured result. With it on: 2 experimental. None predicted. 4 computed estimates logged; the logger and camera page load. |
| `npm run predict:science-audit` | 22 of 22 checks pass, integrity tests 92 of 92. One intended warning: Epley's coefficients rest on metadata only, so it stays research-only. |
| `npm run predict:benchmark` | NIST StRD and closed-form checks pass; JavaScript–Python parity 14 of 14 |
| `npm run predict:validate -- --synthetic` | Runs end to end on a simulated lifter (a software check only) |
| `test:security`, `test:validation`, `test:validation-browser`, `test:sandbox-browser`, `scripts/test-startup-browser.mjs`, `scripts/test-velocity-browser.mjs` | Pass |
| `npm run test:machine-browser` | Failed once (0 reps) while other heavy checks shared the computer; passed twice run alone (3 reps at 0.620–0.626 m/s, true 0.625). `machine-cam.html` has no changes. |
| Tracker regressions (`rep-lifecycle.mjs`, `stress-reps.mjs`, `evaluate-trackers.mjs`) | The same as before Predict: 2212 of 2292 runs exact; 13740 of 13842 finished reps counted, 4 doubled, 27 imperfect runs; real clips 151 of 172 counted, 5 extra, 1 of 8 part-reps counted |
