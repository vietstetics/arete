# ARETE Predict: prediction science

Generated from the evidence registry (`features/predict/data/evidence.js`, 2026-12-10) and the model registry (`features/predict/data/models.js`, 1.0.0) by `npm run predict:science-doc`, for engine 2.0.0. Edit the registries, then regenerate: `npm run predict:science-audit` fails when this file is out of date.

## What ARETE Predict is

ARETE Predict (`features/predict/`) is a separate system downstream of the velocity tracker. It reads the tracker’s saved set records and the workout log and never changes how speed is measured.

- **Measurement.** Every model uses mean concentric velocity in m/s (measurement version `own-concentric-v2`) at the point the exercise tracking registry names. Sets measured differently are not compared.
- **No published coefficients on camera data.** Published equations, coefficients and velocity thresholds were derived with other devices and protocols. They are recorded below as evidence and kept out of training views; personal models are fitted to the person’s own sets.
- **Nothing is released.** No estimate model is release-eligible, so nothing is shown as PREDICTED. A personal estimate is shown only as EXPERIMENTAL: with the experimental setting on (`arete_predict_experimental`, off by default), after passing the person’s own later-session test, for an exercise the support matrix allows.
- **No ARETE accuracy is claimed.** No ARETE prediction has been evaluated against independent outcome data, and the camera’s speed has not yet been checked against a reference device in the Validation Lab.

## Display categories

| Category | Meaning |
| --- | --- |
| MEASURED | A speed the tracker measured, or a 1RM the person tested and logged. |
| CALCULATED | Exact arithmetic on measured inputs: velocity loss, starting-velocity change, readiness deviation, same-load progression, a profile line drawn over its own calibration sets. |
| PREDICTED | An estimate from a release-eligible model. None today. |
| EXPERIMENTAL | A personal estimate that passed the person’s later-session test, for an exercise the support matrix allows, with no gate, while the experimental setting is on. |
| UNAVAILABLE | Everything else, always with the reasons. A value that was computed but not shown is still logged for later evaluation. |

## Model kinds

| Kind | Meaning | Models |
| --- | --- | --- |
| research-derived | An equation, coefficients or thresholds published in a study. Kept for research and comparison; never shown in training views. | `rest-duration`, `e1rm-published-v1rm`, `epley`, `rir-bench-thresholds`, `rtf-bench-garcia-ramos` |
| individually-fitted | Fitted to the person’s own sets. No published coefficient is used. | `readiness-baseline`, `lv-profile-ols`, `e1rm-individual-lv`, `target-load-velocity`, `next-set-load`, `rtf-individual-first`, `rtf-individual-fastest`, `rir-individual-linear`, `rir-individual-quadratic`, `rir-from-rtf` |
| direct-calculation | Exact arithmetic on measured or estimated values; no fitted coefficient. | `velocity-loss`, `vl-threshold-alert`, `start-velocity-change`, `recovery-ratio`, `same-load-progression`, `e1rm-trend`, `lv-profile-comparison`, `relative-intensity`, `target-load-percent`, `rpe-equivalent` |
| engineering | A method chosen by ARETE for software reasons, not a published finding. | — |
| experimental-hypothesis | An idea to test. Kept out of training views until evidence and ARETE data support it. | `e1rm-last-rep-velocity`, `e1rm-daily-intercept`, `rir-from-velocity-loss` |
| unsupported | Not predicted. | — |

## Validation states

| State | Label | Meaning | Models |
| --- | --- | --- | --- |
| unsupported | Unsupported | Not predicted, for any exercise. | `rest-duration`, `e1rm-published-v1rm` |
| research-candidate | Research candidate | Kept for research. Never shown in training views. | `e1rm-last-rep-velocity`, `e1rm-daily-intercept`, `epley`, `rir-from-velocity-loss`, `rir-bench-thresholds`, `rtf-bench-garcia-ramos` |
| personal-calibration-required | Personal calibration required | Needs the person’s own data first. Calculations from it (readiness deviation, profile comparison) are then shown as CALCULATED; estimates also need a passed later-session test and are shown as EXPERIMENTAL, only with the experimental setting on. | `e1rm-trend`, `lv-profile-comparison`, `readiness-baseline`, `lv-profile-ols`, `e1rm-individual-lv`, `relative-intensity`, `target-load-velocity`, `target-load-percent`, `next-set-load`, `rtf-individual-first`, `rtf-individual-fastest`, `rir-individual-linear`, `rir-individual-quadratic`, `rir-from-rtf`, `rpe-equivalent` |
| experimental-personal | Experimental personal model | A personal model that passed the person’s later-session test (shown as EXPERIMENTAL with the setting on). | — |
| independently-evaluated | Independently evaluated | Evaluated on independent outcome data. No ARETE model has reached this state. | — |
| release-eligible | Release eligible | Shown without the experimental setting: estimates as PREDICTED, calculations as CALCULATED. | `velocity-loss`, `vl-threshold-alert`, `start-velocity-change`, `recovery-ratio`, `same-load-progression` |

## When a personal estimate may be shown

Each rule is tested on the person’s own sets, predicting later data only from earlier data. The numeric thresholds are the spec’s provisional engineering objectives (§52), not research findings.

- **1RM:** At least one later measured 1RM predicted only from earlier data on this setup, a mean absolute percentage error of 10% or less (spec §52 engineering objective), and ranges not shown to contain fewer outcomes than stated.
- **Loads from the profile:** At least one later set predicted from an earlier profile (the next calibration session, or a later training set inside the calibrated weights), with ranges not shown to contain fewer outcomes than stated.
- **Repetitions and RIR:** Tested on the latest session with confirmed failure sets, which the shown model never saw: mean absolute error of 1 repetitions or less (spec §52 engineering objective), and ranges not shown to contain fewer outcomes than stated.

Provisional objectives: estimated-1RM mean absolute percentage error ≤ 10%; RIR and repetition mean absolute error ≤ 1 repetitions.

## Uncertainty

- **Ranges.** Ordinary least-squares prediction intervals (t distribution) for a new set; the estimated 1RM uses the Fieller interval for the load at a new single-repetition speed (classical calibration). Two calibration weights give no range.
- **Checked on the person’s data.** An exact one-sided binomial test asks whether ranges contained later outcomes less often than stated (5% level; repeated measurements make it indicative).
- **Widened when needed.** When ranges contained too few outcomes, a split-conformal factor is learned from earlier held-out outcomes and tested on the latest ones. If the widened ranges pass, the shown range is widened by that factor (never narrowed). Results derived from a widened range (relative intensity, target %1RM, RPE equivalent) use the shown range and are not widened again.
- **Readiness and same-load progression** use the person’s typical error between comparable sessions (SD of consecutive differences ÷ √2) and the smallest detectable change, SDC95 = 1.96 × √2 × typical error, from 3 or more earlier sessions.
- **Calculations** (velocity loss, starting-velocity change) carry the measurement’s precision, not a statistical range.
- **No confidence score.** No percentage confidence is shown for any result.

## Models

28 models: 20 that can reach training views once their state allows, 8 kept for research only.

### Estimated 1RM

#### Estimated 1RM from the individual profile (`e1rm-individual-lv` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | e1RM = (v1RM − a) / b, v1RM = the person’s own measured velocity of a successful maximal single (same profile) |
| Inputs | from: lv-profile-ols; v1rm: individual measured maximal lift |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023), [marston-2022](#ev-marston-2022), [claassen-2026](#ev-claassen-2026) |

**Assumptions**

- The measured v1RM still applies (same technique, equipment and measurement).

**Limitations**

- Load–velocity 1RM estimates tend to overestimate measured 1RM (Greig 2023).
- Not a recommendation to attempt the predicted maximum.

#### e1RM at a published 1RM velocity (`e1rm-published-v1rm` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | research-derived |
| State | Unsupported (`unsupported`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | e1RM = (v1RM_published − a) / b |
| Inputs | v1rm: verified, exercise-specific and measurement-compatible published threshold |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | Yes |
| Evidence | [greig-2023](#ev-greig-2023) |

**Assumptions**

- None recorded.

**Limitations**

- No published 1RM velocity compatible with ARETE’s camera measurement has been verified; no threshold is invented.

#### e1RM at the last-repetition velocity of failure sets (`e1rm-last-rep-velocity` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | experimental-hypothesis |
| State | Research candidate (`research-candidate`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | e1RM = (v_last − a) / b, v_last = mean last-repetition velocity of the person’s confirmed failure sets |
| Inputs | from: lv-profile-ols; v1rm: last repetition of confirmed failure sets |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023) |

**Assumptions**

- That the last repetition of a set to failure moves like a 1RM: unproven, a separate candidate.

**Limitations**

- Research comparison only.

#### Daily e1RM from fresh warm-ups (slope kept) (`e1rm-daily-intercept` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | experimental-hypothesis |
| State | Research candidate (`research-candidate`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | Refit a with b fixed from today’s standardised fresh warm-ups, then e1RM = (v1RM − a′) / b |
| Inputs | from: lv-profile-ols |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023) |

**Assumptions**

- Slope stable between days: untested.

**Limitations**

- A single slow warm-up does not prove strength declined; must be separately tested before any use.

#### Epley repetition-based 1RM (`epley` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | research-derived |
| State | Research candidate (`research-candidate`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | 1RM = load × (1 + reps/30), reps = completed + reported RIR (≤ 10) |
| Inputs | — |
| Coefficients | {"divisor":30} |
| Coefficient source | publication |
| Needs further evidence | Yes |
| Evidence | [lesuer-1997](#ev-lesuer-1997) |

**Assumptions**

- Reported RIR is accurate.

**Limitations**

- Source methodology not verified (metadata only); kept out of consumer views.

### Relative intensity

#### Estimated relative intensity (`relative-intensity` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | %1RM = load / e1RM × 100; range = load / U … load / L from the e1RM bounds |
| Inputs | from: e1rm-individual-lv; load: true |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023) |

**Assumptions**

- A credible e1RM exists.

**Limitations**

- Derived from an estimate; not a measured physiological variable.

### Target load

#### Individual load–velocity profile (`lv-profile-ols` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | v = a + b·L by ordinary least squares on the fastest valid repetition of each rested calibration set (distinct loads); b < 0 |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; maximalIntent: true; load: true; calibration: load-velocity |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023), [marston-2022](#ev-marston-2022), [claassen-2026](#ev-claassen-2026), [weakley-2021](#ev-weakley-2021) |

**Assumptions**

- Linear relationship over the calibrated load range.
- Rested sets with maximal intent; same exercise, equipment, point and measurement.

**Limitations**

- Valid only inside the calibrated load and velocity range.
- Two loads give no residual variance or goodness of fit.

#### Load for a target velocity (`target-load-velocity` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | L = (v_target − a) / b, rounded to the equipment’s increments; predicted v at the rounded load |
| Inputs | from: lv-profile-ols; targetVelocity: from the programme or coach |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [weakley-2021](#ev-weakley-2021), [cowley-2025](#ev-cowley-2025), [hirsch-2025](#ev-hirsch-2025) |

**Assumptions**

- Target velocity inside the calibrated velocity range.

**Limitations**

- A suggestion; the user or coach chooses the load.
- Velocity data may not regulate intensity precisely (Hirsch 2025).

#### Load for a target %1RM (`target-load-percent` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | L = e1RM × target fraction (bounds from the e1RM bounds), rounded to equipment increments |
| Inputs | from: e1rm-individual-lv |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023) |

**Assumptions**

- None recorded.

**Limitations**

- Not an exact requirement; inherits the e1RM’s uncertainty.

#### Next-set load adjustment (`next-set-load` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | Compare the set’s first valid repetition with the target velocity; if outside the profile’s prediction interval, L_next = (v_target − a) / b |
| Inputs | from: lv-profile-ols; targetVelocity: from the programme or coach |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [weakley-2021](#ev-weakley-2021), [cowley-2025](#ev-cowley-2025), [hirsch-2025](#ev-hirsch-2025) |

**Assumptions**

- First repetitions of comparable sets; no adjustment multipliers.

**Limitations**

- States: maintain, consider lower, consider higher within the programme, retest after rest, insufficient information.

### Repetition capacity

#### Repetitions to failure from the first repetition (`rtf-individual-first` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | RTF = a + b·v₁, v₁ = first valid repetition (available live after repetition 1); fitted on confirmed failure sets |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; maximalIntent: true; failure: confirmed |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [jukic-2023-fastest](#ev-jukic-2023-fastest), [garcia-ramos-2018](#ev-garcia-ramos-2018), [miras-moreno-2025](#ev-miras-moreno-2025), [haischer-2023](#ev-haischer-2023) |

**Assumptions**

- Rest, load range and freshness like the calibration sets.

**Limitations**

- Accuracy compromised under accumulated fatigue (Miras-Moreno 2025).
- Never a reason to attempt more repetitions.

#### Repetitions to failure from the fastest repetition so far (`rtf-individual-fastest` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | RTF = a + b·v_max(≤i), v_max(≤i) = fastest valid repetition among those completed; fitted and evaluated under that live condition |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; maximalIntent: true; failure: confirmed |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [jukic-2023-fastest](#ev-jukic-2023-fastest), [garcia-ramos-2018](#ev-garcia-ramos-2018), [miras-moreno-2025](#ev-miras-moreno-2025), [haischer-2023](#ev-haischer-2023) |

**Assumptions**

- As rtf-individual-first.

**Limitations**

- Published accuracy used the fastest repetition of the whole set; ARETE never does live.

#### Published bench press RTF equation (`rtf-bench-garcia-ramos` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | research-derived |
| State | Research candidate (`research-candidate`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | RTF = 37.01·MV − 7.95 |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; equipment: smith-machine; exercise: smith-machine-bench-press; device: T-Force linear velocity transducer (1000 Hz); referenceValidated: true |
| Coefficients | {"slope":37.01,"intercept":-7.95,"r2":0.774,"seeReps":3.57,"input":"fastest MV of the first two repetitions (m/s)"} |
| Coefficient source | publication |
| Needs further evidence | Yes |
| Evidence | [qin-2025](#ev-qin-2025), [garcia-ramos-2018](#ev-garcia-ramos-2018) |

**Assumptions**

- None recorded.

**Limitations**

- Its own authors found group equations unacceptable for individuals; overestimated RIR by ~5.7 repetitions at 60% 1RM (Qin 2025). Research mode only.

### RIR

#### Individual RIR–velocity (linear) (`rir-individual-linear` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | RIR = a + b·v, v = the current valid repetition; labels N − i from confirmed failure sets only |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; maximalIntent: true; failure: confirmed |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [jukic-2024-rir](#ev-jukic-2024-rir), [martinez-rubio-2025](#ev-martinez-rubio-2025), [mansfield-2023](#ev-mansfield-2023), [chen-2026](#ev-chen-2026) |

**Assumptions**

- Same failure endpoint as the calibration sets.

**Limitations**

- Errors near 2 repetitions cannot separate 1 from 2 RIR.
- Never labels a lifter at failure from a low velocity alone.

#### Individual RIR–velocity (quadratic) (`rir-individual-quadratic` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | RIR = a + b·v + c·v²; chosen over linear only if better on later sessions and monotonic in range |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; maximalIntent: true; failure: confirmed |
| Coefficients | Fitted per person (none stored here) |
| Coefficient source | individual-calibration |
| Needs further evidence | No |
| Evidence | [jukic-2024-rir](#ev-jukic-2024-rir) |

**Assumptions**

- As linear.

**Limitations**

- Higher training R² is never a reason to choose it.

#### RIR from repetition capacity (`rir-from-rtf` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | RIR = RTF − completed repetitions (interval from the RTF interval) |
| Inputs | from: rtf-individual-first |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [jukic-2023-fastest](#ev-jukic-2023-fastest), [miras-moreno-2025](#ev-miras-moreno-2025) |

**Assumptions**

- None recorded.

**Limitations**

- Evaluated separately from the direct RIR model; not assumed better under fatigue.

#### RIR from velocity loss (`rir-from-velocity-loss` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | experimental-hypothesis |
| State | Research candidate (`research-candidate`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | p = f(VL) completed fraction; total = completed / p; RIR = total − completed (requires a verified, compatible f) |
| Inputs | from: velocity-loss |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | Yes |
| Evidence | [rodriguez-rosell-2020](#ev-rodriguez-rosell-2020), [jukic-2023-vl](#ev-jukic-2023-vl), [haischer-2023](#ev-haischer-2023) |

**Assumptions**

- None recorded.

**Limitations**

- No compatible published f was verified (equations paywalled); individual agreement was unacceptable in Jukic 2023. No VL → RIR table exists in ARETE.

#### Published Smith bench press RIR thresholds (`rir-bench-thresholds` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | research-derived |
| State | Research candidate (`research-candidate`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | Intended RIR 4 when MV first crosses 0.36 m/s; RIR 2 when it first crosses 0.27 m/s; no interpolation |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity; equipment: smith-machine; exercise: smith-machine-bench-press; device: T-Force linear velocity transducer (1000 Hz); referenceValidated: true |
| Coefficients | {"thresholds":[{"rir":4,"meanVelocity":0.36},{"rir":2,"meanVelocity":0.27}],"crossing":"the first repetition whose MV passes the threshold (\"exceeded for the first time\", Qin 2025)"} |
| Coefficient source | publication |
| Needs further evidence | Yes |
| Evidence | [qin-2025](#ev-qin-2025), [moran-navarro-2019](#ev-moran-navarro-2019) |

**Assumptions**

- None recorded.

**Limitations**

- Smith machine, T-Force, men only. Never applied to free-weight bench press, machines, curls, extensions or anatomical speeds. Research mode only.

### RPE equivalent

#### Estimated RPE equivalent (`rpe-equivalent` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | RIR interval → RPE interval on the RIR-based scale (0→10, 1→9, 2→8, 3→7, 4–6→5–6; none past 6 RIR) |
| Inputs | from: rir |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [zourdos-2016](#ev-zourdos-2016), [helms-2016](#ev-helms-2016) |

**Assumptions**

- The RIR prediction it converts is valid.

**Limitations**

- An estimated RPE equivalent, not a measured RPE; the user’s own RPE is stored separately.

### Performance readiness

#### Performance readiness (standardised warm-up deviation) (`readiness-baseline` v2.0.0)

| Field | Value |
| --- | --- |
| Kind | individually-fitted |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | Deviation% = (today − baseline) / baseline × 100; baseline = median of earlier comparable sessions; TE = SD(consecutive differences)/√2; SDC95 = 1.96 × √2 × TE |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity, landmark-velocity, path-speed; sameLoad: true; maximalIntent: true; comparableSessions: five or more for the median and variability estimate |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [hopkins-2000](#ev-hopkins-2000), [weir-2005](#ev-weir-2005), [weakley-2021](#ev-weakley-2021), [hirsch-2025](#ev-hirsch-2025) |

**Assumptions**

- Comparable warm-up conditions, maximal intent, same load and point.
- No trend within the window beyond what consecutive differences remove.
- Errors similar in size across sessions.

**Limitations**

- An observed velocity deviation, not physiological readiness, recovery or nervous-system fatigue.
- No score out of 100; no diagnosis.

### Velocity loss

#### Within-set velocity loss (`velocity-loss` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Release eligible (`release-eligible`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | VL% = (reference − current) / reference × 100; live reference = fastest valid repetition so far, completed-set reference = fastest valid repetition of the set |
| Inputs | metric: mean-concentric-velocity; units: m/s, relative; quantities: vertical-bar-velocity, landmark-velocity, path-speed, angular-velocity; sameSet: true |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [sanchez-medina-2011](#ev-sanchez-medina-2011), [jukic-2023-thresholds](#ev-jukic-2023-thresholds), [jukic-2023-vl](#ev-jukic-2023-vl) |

**Assumptions**

- All repetitions measured at the same point, with the same quantity and load, within one set.
- Slow repetitions were not deliberately slowed.

**Limitations**

- A calculated decline in lifting velocity, not a percentage of muscular fatigue.
- Does not equal any specific RIR.

#### Velocity-loss threshold alert (`vl-threshold-alert` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Release eligible (`release-eligible`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | Alert once, the first time live VL% ≥ prescribed threshold |
| Inputs | metric: mean-concentric-velocity; units: m/s, relative; quantities: vertical-bar-velocity, landmark-velocity, path-speed, angular-velocity; threshold: from the programme or coach |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [jukic-2023-thresholds](#ev-jukic-2023-thresholds) |

**Assumptions**

- The threshold is prescribed by the user’s programme or coach.

**Limitations**

- No threshold is optimal for every goal; reaching it does not mean a specific RIR.

### Performance recovery

#### Between-set starting velocity change (`start-velocity-change` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Release eligible (`release-eligible`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | Change% = (current start − reference start) / reference start × 100; start = first valid repetition |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity, landmark-velocity, path-speed; sameLoad: true; maximalIntent: true |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [sanchez-medina-2011](#ev-sanchez-medina-2011) |

**Assumptions**

- Sets compared at the same load, exercise, equipment, point and measurement method, with maximal intent.

**Limitations**

- An observed change in lifting performance, not muscle fatigue.

#### Relative starting-velocity performance (`recovery-ratio` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Release eligible (`release-eligible`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | Ratio% = current comparable start / reference start × 100 |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity, landmark-velocity, path-speed; sameLoad: true; maximalIntent: true |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [panagiotopoulos-2025](#ev-panagiotopoulos-2025) |

**Assumptions**

- As start-velocity-change.

**Limitations**

- Not the percentage of physiological recovery; a return to baseline does not mean full recovery.

#### Predicted rest duration (`rest-duration` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | research-derived |
| State | Unsupported (`unsupported`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Never (research only) |
| Equation | Power-curve recovery model from MNRslope and Vo (not reproduced) |
| Inputs | requires: MNRslope from a test to exhaustion, maximal theoretical velocity Vo, optimal-load test |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | Yes |
| Evidence | [panagiotopoulos-2025](#ev-panagiotopoulos-2025) |

**Assumptions**

- None recorded.

**Limitations**

- ARETE does not collect the model’s inputs; no substitutes are invented. Only observed recovery comparisons are shown.

### Strength progression

#### Velocity at the same load over time (`same-load-progression` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Release eligible (`release-eligible`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | Change% = (current comparable − previous comparable) / previous comparable × 100 |
| Inputs | metric: mean-concentric-velocity; units: m/s; quantities: vertical-bar-velocity, landmark-velocity, path-speed; sameLoad: true; maximalIntent: true |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [hopkins-2000](#ev-hopkins-2000) |

**Assumptions**

- Comparable sets only (same exercise, equipment, point, method, load).

**Limitations**

- May indicate improved lifting performance; not a measure of muscle size or a specific strength gain.
- Within the person’s typical error it is not a detectable change.

#### Estimated strength trend (`e1rm-trend` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Estimate: shown as PREDICTED once release-eligible, as EXPERIMENTAL before that |
| Training views | Only as EXPERIMENTAL, with the setting on, after the person’s test |
| Equation | Stored e1RM estimates over time, measured 1RMs kept separate |
| Inputs | from: e1rm-individual-lv |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023) |

**Assumptions**

- None recorded.

**Limitations**

- A history, not a forecast: no future strength is projected.

#### Load–velocity profile comparison (`lv-profile-comparison` v1.0.0)

| Field | Value |
| --- | --- |
| Kind | direct-calculation |
| State | Personal calibration required (`personal-calibration-required`) |
| Result class | Calculation: shown as CALCULATED |
| Training views | Yes, when its inputs are valid |
| Equation | Two fitted profiles (a, b) with their calibration points and uncertainty |
| Inputs | from: lv-profile-ols; sameMeasurement: true |
| Coefficients | None |
| Coefficient source | none |
| Needs further evidence | No |
| Evidence | [greig-2023](#ev-greig-2023), [marston-2022](#ev-marston-2022) |

**Assumptions**

- Profiles share measurement definition and calibration method.

**Limitations**

- A change in slope or intercept is not a specific physiological adaptation.

## Evidence registry

26 records. Each was checked against its source on the date shown; “Methodology verified: no” means only the abstract or metadata could be read, so its methods are not relied on. “—” means the registry holds no value for that field.

<a id="ev-greig-2023"></a>

### Greig 2023: The Predictive Validity of Individualised Load–Velocity Relationships for Predicting 1RM: A Systematic Review and Individual Participant Data Meta-analysis

| Field | Value |
| --- | --- |
| id | greig-2023 |
| authors | Greig L; Aspe RR; Hall A; Comfort P; Cooper K; Swinton PA |
| year | 2023 |
| journal | Sports Medicine |
| citation | 53(9):1693–1708 |
| doi | [10.1007/s40279-023-01854-9](https://doi.org/10.1007/s40279-023-01854-9) |
| pmid | [37493929](https://pubmed.ncbi.nlm.nih.gov/37493929/) |
| pmcid | PMC10432349 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC10432349/](https://pmc.ncbi.nlm.nih.gov/articles/PMC10432349/) |
| design | Systematic review with two-stage aggregate and one-stage individual participant data meta-analysis |
| participants | Participants of the included studies (mixed training status) |
| sampleSize | 137 models from 26 studies; 20 studies and 434 participants in the meta-analyses |
| exercise | Mostly bench press, squat and deadlift; also other exercises (e.g. power clean) |
| equipment | Free-weight and Smith machine across studies |
| device | Various velocity devices across studies |
| velocityDefinition | Mostly mean concentric velocity; some models used mean propulsive or peak velocity |
| instructions | Maximal intended concentric velocity in the included protocols |
| loading | Multiple submaximal loads per participant (two-point and multi-point models) |
| sets | — |
| rest | — |
| equation | Individual linear load–velocity relationship extrapolated to a 1RM velocity threshold (minimal velocity threshold, velocity of the last repetition, or load at zero velocity) |
| coefficients | — |
| predictionError | Pooled standard error of the estimate 9.8% of measured 1RM (95% CI 7.4–12.2%); predictions overestimated measured 1RM by 4.5 kg (95% CI 1.5–7.4), 3.7% of 1RM (95% CI 0.5–6.9%) |
| validationMethod | Comparison of predicted against directly measured 1RM; moderator analyses |
| findings | Load–velocity relationships tended to overestimate 1RM irrespective of modelling approach. No significant moderators: exercise (point estimates largest for squat, smallest for bench press), group vs individual 1RM velocity threshold, two vs more than two loads. Authors recommend direct 1RM assessment where possible; load–velocity profiles remain useful for monitoring trends. |
| limitations | Pooled error is a population summary, not an individual prediction interval. Heterogeneous devices, velocity definitions and protocols. |
| applicability | Primary foundation for the individual load–velocity e1RM model. ARETE uses the method (individual v = a + bL, individual v1RM), never a pooled coefficient. The spec statement that accuracy "varied by methodology" is not supported: methodological moderators were not significant. |
| informs | e1rm; relative-intensity; target-load; strength-progression |
| verification | Full text (Europe PMC full text PMC10432349), checked 2026-12-10. Methodology verified: yes. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-marston-2022"></a>

### Marston 2022: Load-velocity relationships and predicted maximal strength: A systematic review of the validity and reliability of current methods

| Field | Value |
| --- | --- |
| id | marston-2022 |
| authors | Marston KJ; Forrest MRL; Teo SYM; Mansfield SK; Peiffer JJ; Scott BR |
| year | 2022 |
| journal | PLoS One |
| citation | 17(10):e0267937 |
| doi | [10.1371/journal.pone.0267937](https://doi.org/10.1371/journal.pone.0267937) |
| pmid | [36301878](https://pubmed.ncbi.nlm.nih.gov/36301878/) |
| pmcid | PMC9612483 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC9612483/](https://pmc.ncbi.nlm.nih.gov/articles/PMC9612483/) |
| design | Systematic review |
| participants | Participants of the included studies |
| sampleSize | 25 studies, 842 participants |
| exercise | 16 different exercises |
| equipment | Free-weight and machine exercises across studies |
| device | 12 different velocity monitoring devices |
| velocityDefinition | Several velocity metrics across studies |
| instructions | — |
| loading | Varied (number and spread of loads differed) |
| sets | — |
| rest | — |
| equation | Three 1RM prediction methods from the load–velocity relationship |
| coefficients | — |
| predictionError | Validity summarised with effect-size forest plots |
| validationMethod | Direct 1RM compared against load–velocity predictions |
| findings | Four primary factors appear relevant to 1RM prediction: number of loads, exercise, velocity metric and velocity monitoring device. Specific loads, velocity feedback, lifting straps and regression model may need further consideration. |
| limitations | Only the abstract was verified for this registry. |
| applicability | Supports keeping exercise, velocity metric and device separate in every ARETE profile (no mixing). Exercise-specific evidence for machine exercises was not extracted, so those remain research candidates. |
| informs | e1rm; target-load |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. Full text not read; exercise list and device-specific results not extracted. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-claassen-2026"></a>

### Claassen 2026: Reliability, Device Agreement and Validity of Load-Velocity Profiles: A Systematic Review with Meta-analysis

| Field | Value |
| --- | --- |
| id | claassen-2026 |
| authors | Claassen N; Siegel SD; Sproll M; Lebelt N; Bargende AV; Fasold AM; Warneke K |
| year | 2026 |
| journal | Sports Medicine – Open |
| citation | 12:131 |
| doi | [10.1186/s40798-026-01102-0](https://doi.org/10.1186/s40798-026-01102-0) |
| pmid | [42690493](https://pubmed.ncbi.nlm.nih.gov/42690493/) |
| pmcid | PMC13542044 |
| url | [https://doi.org/10.1186/s40798-026-01102-0](https://doi.org/10.1186/s40798-026-01102-0) |
| design | Systematic review with meta-analysis (Part I sensors, Part II 1RM prediction) |
| participants | Participants of the included studies |
| sampleSize | Part II: k = 124 (reliability) and k = 9 (validity) effect sizes |
| exercise | Upper- and lower-body exercises; lower-body results heterogeneous |
| equipment | Various |
| device | Commercial velocity sensors; evidence mainly from linear position transducers, IMUs less consistent |
| velocityDefinition | Various |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | — |
| coefficients | — |
| predictionError | Velocity-based 1RM prediction: reliability ICC 0.90 (0.83–0.94), validity ICC 0.91 (0.72–0.98); measurement error and agreement analyses scarce |
| validationMethod | Meta-analysis of ICCs |
| findings | Commercial sensors generally show high relative validity and reliability. Large heterogeneity in lower-body exercises biased the 1RM results. Velocity-based monitoring and 1RM prediction require cautious interpretation; sensor- and exercise-specific evidence remains limited. |
| limitations | ICCs describe relative agreement; they do not establish individual prediction accuracy. |
| applicability | Requires ARETE to judge its own camera measurement against a reference (Vitruve) before any published coefficient is used, and to treat correlations as insufficient evidence of accuracy. |
| informs | e1rm; target-load |
| verification | Full text (Europe PMC full text PMC13542044), checked 2026-12-10. Methodology verified: yes. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-jukic-2024-rir"></a>

### Jukic 2024: Modeling the repetitions-in-reserve-velocity relationship: a valid method for resistance training monitoring and prescription, and fatigue management

| Field | Value |
| --- | --- |
| id | jukic-2024-rir |
| authors | Jukic I; Prnjak K; Helms ER; McGuigan MR |
| year | 2024 |
| journal | Physiological Reports |
| citation | 12(5):e15955 |
| doi | [10.14814/phy2.15955](https://doi.org/10.14814/phy2.15955) |
| pmid | [38418370](https://pubmed.ncbi.nlm.nih.gov/38418370/) |
| pmcid | PMC10901726 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC10901726/](https://pmc.ncbi.nlm.nih.gov/articles/PMC10901726/) |
| design | Repeated-measures; models from session 1 used to predict session 2 |
| participants | Resistance-trained people |
| sampleSize | 46 (15 females, 31 males) |
| exercise | Free-weight back squat |
| equipment | Barbell |
| device | GymAware linear position transducer |
| velocityDefinition | Mean velocity of every repetition |
| instructions | Maximal intended velocity; failure tests |
| loading | Sets to failure at 90%, 80% and 70% 1RM |
| sets | Three sets to failure per session, two sessions 72 h apart |
| rest | 10 min between sets to failure |
| equation | RIR = f(velocity): linear and second-order polynomial, general and individual |
| coefficients | — |
| predictionError | Individual relationships: mean error under 2 repetitions in the next session regardless of load; general relationships unacceptable at 70% 1RM; absolute errors decreased as load increased |
| validationMethod | Cross-session prediction (session 1 → session 2) |
| findings | Individual relationships fit better than general ones. Individual (not general) relationships predicted the next session with acceptable accuracy (< 2 repetitions). Error bands used: < 1 repetition excellent, 1–2 acceptable, > 2 not useful. |
| limitations | Free-weight back squat only; long (10 min) rests, fresh conditions. Linear position transducer, not a camera. |
| applicability | Basis for ARETE individual linear and quadratic RIR–velocity models, compared on later sessions, for exercises the user calibrates with confirmed failure sets. |
| informs | rir; rpe-equivalent |
| verification | Full text (Europe PMC full text PMC10901726), checked 2026-12-10. Methodology verified: yes. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-qin-2025"></a>

### Qin 2025: Gauging proximity to failure in the bench press: generalized velocity-based vs. %1RM-repetitions-to-failure approaches

| Field | Value |
| --- | --- |
| id | qin-2025 |
| authors | Qin X; Liu B; García-Ramos A |
| year | 2025 |
| journal | BMC Sports Science, Medicine and Rehabilitation |
| citation | 17:60 |
| doi | [10.1186/s13102-025-01098-2](https://doi.org/10.1186/s13102-025-01098-2) |
| pmid | [40133968](https://pubmed.ncbi.nlm.nih.gov/40133968/) |
| pmcid | PMC11934800 |
| url | [https://doi.org/10.1186/s13102-025-01098-2](https://doi.org/10.1186/s13102-025-01098-2) |
| design | Two sessions 48–96 h apart: 1RM test, then single sets to failure |
| participants | Physically active men, ≥ 2 years resistance training experience, 22.9 ± 2.7 y |
| sampleSize | 19 |
| exercise | Bench press |
| equipment | Smith machine (Technogym) |
| device | T-Force linear velocity transducer, 1000 Hz |
| velocityDefinition | Mean velocity (average concentric velocity) |
| instructions | Maximal intended velocity to failure |
| loading | Single sets to failure at 60% and 80% 1RM |
| sets | One set per load |
| rest | — |
| equation | Published thresholds (from Morán-Navarro et al. 2019): 0.36 m/s ≈ 4 RIR, 0.27 m/s ≈ 2 RIR; RTF = 37.01·MV − 7.95 (from García-Ramos et al. 2018) with MV the fastest mean velocity of the first two repetitions |
| coefficients | rirThresholds: [object Object], [object Object]; rtf: {"slope":37.01,"intercept":-7.95,"r2":0.774,"see":3.57,"input":"fastest MV of the first two repetitions (m/s)"} |
| predictionError | RIR–velocity thresholds: errors −0.4 to 0.6 repetitions; absolute error 1.3 ± 0.7. RTF–velocity overestimated intended RIR at 60% 1RM by 5.8 (2 RIR) and 5.7 (4 RIR) repetitions |
| validationMethod | Set terminated the first time the MV threshold was exceeded; repetitions completed afterwards to failure compared with the intended RIR |
| findings | The RIR–velocity approach was the only one that did not deviate significantly from the intended RIR. Both %1RM–RTF and RTF–velocity overestimated intended RIR at 60% 1RM; no significant differences at 80% 1RM. |
| limitations | Smith machine and T-Force only; transfer to free weights unknown. Men only; two loads. |
| applicability | Research mode only. The thresholds and equation are device-, equipment- and population-specific and are never applied to free-weight bench press, other exercises or anatomical speeds. |
| informs | rir; rtf |
| verification | Full text (Europe PMC full text PMC11934800), checked 2026-12-10. Methodology verified: yes. Threshold-crossing protocol verified in this paper; the original threshold paper was verified at abstract level only. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-moran-navarro-2019"></a>

### Morán-Navarro 2019: Movement Velocity as a Measure of Level of Effort During Resistance Exercise

| Field | Value |
| --- | --- |
| id | moran-navarro-2019 |
| authors | Morán-Navarro R; Martínez-Cava A; Sánchez-Medina L; Mora-Rodríguez R; González-Badillo JJ; Pallarés JG |
| year | 2019 |
| journal | Journal of Strength and Conditioning Research |
| citation | 33(6):1496–1504 |
| doi | [10.1519/JSC.0000000000002017](https://doi.org/10.1519/JSC.0000000000002017) |
| pmid | [29944141](https://pubmed.ncbi.nlm.nih.gov/29944141/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/29944141/](https://pubmed.ncbi.nlm.nih.gov/29944141/) |
| design | Repeated sets to failure on two occasions |
| participants | Men grouped as novice, well trained and highly trained |
| sampleSize | 30 |
| exercise | Bench press, full squat, prone bench pull, shoulder press |
| equipment | — |
| device | — |
| velocityDefinition | Absolute repetition velocity |
| instructions | — |
| loading | 65%, 75% and 85% 1RM |
| sets | Maximal repetitions to failure per load |
| rest | — |
| equation | Exercise-specific stopping velocities for 2, 4, 6 and 8 repetitions in reserve |
| coefficients | — |
| predictionError | Stopping velocities reliable (CV 4.4–8.0%) |
| validationMethod | Two sessions, random order |
| findings | Stopping velocities for a given RIR were similar across loads within an exercise and reliable between sessions. |
| limitations | Only the abstract was accessible; the threshold values themselves were verified as quoted by Qin et al. 2025, not in this paper. |
| applicability | Original source of the 0.27/0.36 m/s bench press thresholds; research mode only; requires further evidence. |
| informs | rir |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. Threshold values and device not verified in the original. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-garcia-ramos-2018"></a>

### García-Ramos 2018: Prediction of the Maximum Number of Repetitions and Repetitions in Reserve From Barbell Velocity

| Field | Value |
| --- | --- |
| id | garcia-ramos-2018 |
| authors | García-Ramos A; Torrejón A; Feriche B; Morales-Artacho AJ; Pérez-Castilla A; Padial P; Haff GG |
| year | 2018 |
| journal | International Journal of Sports Physiology and Performance |
| citation | 13(3):353–359 |
| doi | [10.1123/ijspp.2017-0302](https://doi.org/10.1123/ijspp.2017-0302) |
| pmid | [28771050](https://pubmed.ncbi.nlm.nih.gov/28771050/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/28771050/](https://pubmed.ncbi.nlm.nih.gov/28771050/) |
| design | Two sessions of sets to failure |
| participants | Men, bench press 1RM 1.15 ± 0.21 kg/kg |
| sampleSize | 21 |
| exercise | Bench press |
| equipment | — |
| device | — |
| velocityDefinition | Mean velocity (fastest of the set) |
| instructions | Maximum intended velocity |
| loading | 60%, 70%, 80% and 90% 1RM |
| sets | Four sets to failure per session |
| rest | 10 min between loads |
| equation | General equations for XRM from fastest MV and for MV at a given RIR (the RTF = 37.01·MV − 7.95 equation is quoted from this source by Qin et al. 2025) |
| coefficients | — |
| predictionError | General equations: between-subject CV 15.8–18.5% (XRM) and 14.6–28.8% (MV at RIR); individual relationships median r² 0.984, CV < 10%, ICC > 0.85 |
| validationMethod | Between-session reliability |
| findings | Generalised group equations are not acceptable for estimating the XRM–MV relationship or RIR. Individualised relationships are required. |
| limitations | Only the abstract was accessible; equipment and device not verified. |
| applicability | The authors themselves reject the group equation for individual use: ARETE stores it for research comparison only and fits individual RTF models instead. |
| informs | rtf; rir |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-martinez-rubio-2025"></a>

### Martínez-Rubio 2025: Estimating repetitions in reserve through movement velocity: Applicability across bench press exercise modes and sexes

| Field | Value |
| --- | --- |
| id | martinez-rubio-2025 |
| authors | Martínez-Rubio C; Baena-Raya A; Díez-Fernández DM; Hernández-Martínez A; Rodríguez-Pérez MA; Pérez-Castilla A |
| year | 2025 |
| journal | Journal of Sports Sciences |
| citation | 43(10):956–968 |
| doi | [10.1080/02640414.2025.2481363](https://doi.org/10.1080/02640414.2025.2481363) |
| pmid | [40125884](https://pubmed.ncbi.nlm.nih.gov/40125884/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/40125884/](https://pubmed.ncbi.nlm.nih.gov/40125884/) |
| design | Two sessions per exercise mode |
| participants | Recreationally trained men and women |
| sampleSize | 28 |
| exercise | Bench press |
| equipment | Smith machine and free weight (compared) |
| device | — |
| velocityDefinition | Mean velocity |
| instructions | — |
| loading | Sets to failure at 65% and 75% 1RM |
| sets | — |
| rest | — |
| equation | Individual and generalised RIR–MV relationships |
| coefficients | — |
| predictionError | Individual R² Smith 0.79–0.87 vs free weight 0.41–0.78; RIR 5 at 65% absolute error 0.64–1.36 (individual) vs 1.25–2.00 (general); RIR 2 and 0 ≤ 1 repetition for both |
| validationMethod | Prediction in subsequent sessions |
| findings | Individual relationships fit Smith machine better than free weight. Individual relationships were more accurate further from failure; similar near failure. |
| limitations | Only the abstract was accessible. |
| applicability | Smith machine and free-weight bench press must be separate ARETE profiles; supports individual RIR calibration for bench press. |
| informs | rir |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-jukic-2023-vl"></a>

### Jukic 2023: Velocity loss is a flawed method for monitoring and prescribing resistance training volume with a free-weight back squat exercise

| Field | Value |
| --- | --- |
| id | jukic-2023-vl |
| authors | Jukic I; Prnjak K; King A; McGuigan MR; Helms ER |
| year | 2023 |
| journal | European Journal of Applied Physiology |
| citation | 123:1343–1357 |
| doi | [10.1007/s00421-023-05155-x](https://doi.org/10.1007/s00421-023-05155-x) |
| pmid | [36823322](https://pubmed.ncbi.nlm.nih.gov/36823322/) |
| pmcid | PMC10192145 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC10192145/](https://pmc.ncbi.nlm.nih.gov/articles/PMC10192145/) |
| design | Repeated-measures; two RTF sessions 72 h apart |
| participants | Resistance-trained people |
| sampleSize | 46 (15 females, 31 males) |
| exercise | Free-weight back squat |
| equipment | Barbell |
| device | GymAware linear position transducer |
| velocityDefinition | Mean velocity of every repetition |
| instructions | Maximal intended velocity to failure |
| loading | 70%, 80% and 90% 1RM |
| sets | Sets to failure |
| rest | 10 min |
| equation | Velocity loss vs % of repetitions completed (general and individual) |
| coefficients | — |
| predictionError | Agreement in %repetitions completed at a given velocity loss across sessions was unacceptable; prediction errors exceeded 10% |
| validationMethod | Cross-session agreement and prediction |
| findings | VL–%repetitions relationships gave no benefit over traditional methods and should not be used to monitor or prescribe volume with the free-weight back squat. |
| limitations | Back squat only. |
| applicability | Velocity-loss-derived RIR stays research only; no velocity loss → RIR table is ever used. |
| informs | rir; velocity-loss |
| verification | Full text (Europe PMC full text PMC10192145), checked 2026-12-10. Methodology verified: yes. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-rodriguez-rosell-2020"></a>

### Rodríguez-Rosell 2020: Relationship Between Velocity Loss and Repetitions in Reserve in the Bench Press and Back Squat Exercises

| Field | Value |
| --- | --- |
| id | rodriguez-rosell-2020 |
| authors | Rodríguez-Rosell D; Yáñez-García JM; Sánchez-Medina L; Mora-Custodio R; González-Badillo JJ |
| year | 2020 |
| journal | Journal of Strength and Conditioning Research |
| citation | 34(9):2537–2547 |
| doi | [10.1519/JSC.0000000000002881](https://doi.org/10.1519/JSC.0000000000002881) |
| pmid | [31045753](https://pubmed.ncbi.nlm.nih.gov/31045753/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/31045753/](https://pubmed.ncbi.nlm.nih.gov/31045753/) |
| design | Single sets to failure at four loads over eight sessions |
| participants | Men |
| sampleSize | 20 |
| exercise | Bench press and full back squat |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | 50%, 60%, 70% and 80% 1RM |
| sets | One set to failure per session |
| rest | Sessions every 6–7 days |
| equation | Equations predicting RIR from velocity loss are provided in the paper |
| coefficients | — |
| predictionError | VL vs % repetitions performed R = 0.97 (bench press), 0.93 (squat); repetitions at a load varied widely between individuals (CV 15–22% bench, 26–34% squat) |
| validationMethod | — |
| findings | Strong group-level relationships between velocity loss and % repetitions performed. For a given VL, % repetitions performed was lower for bench press than squat. |
| limitations | Equations not accessible (paywalled); only the abstract was verified. Group correlations do not establish individual accuracy; later work (Jukic 2023) found poor individual agreement. |
| applicability | Cannot be implemented: coefficients unverified. The VL-derived RIR model requires further evidence and stays research only. |
| informs | rir |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. Equations not verified. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-mansfield-2023"></a>

### Mansfield 2023: The velocity of resistance exercise does not accurately assess repetitions-in-reserve

| Field | Value |
| --- | --- |
| id | mansfield-2023 |
| authors | Mansfield SK; Peiffer JJ; Galna B; Scott BR |
| year | 2023 |
| journal | European Journal of Sport Science |
| citation | 23(12):2357–2367 |
| doi | [10.1080/17461391.2023.2235314](https://doi.org/10.1080/17461391.2023.2235314) |
| pmid | [37552530](https://pubmed.ncbi.nlm.nih.gov/37552530/) |
| pmcid | — |
| url | [https://doi.org/10.1080/17461391.2023.2235314](https://doi.org/10.1080/17461391.2023.2235314) |
| design | Two randomised sessions of four sets to failure |
| participants | Recreationally active males |
| sampleSize | 20 |
| exercise | Bench press and prone row |
| equipment | — |
| device | Linear position transducer |
| velocityDefinition | Mean concentric velocity |
| instructions | — |
| loading | 60% and 80% 1RM |
| sets | Four sets to failure per session |
| rest | — |
| equation | Velocity of specific RIR values in set one used to predict later sets |
| coefficients | — |
| predictionError | Bench press RIR velocities unreliable across sets (ICC 0.40, CV 21.3%); prone row ICC 0.80, CV 6.1%; set-one velocities predicted RIR (5 to 0) for only 30.9% of repetitions |
| validationMethod | Across successive sets |
| findings | Velocity at a given RIR varies across exercises, loads and sets. Velocity-based RIR estimates were inaccurate for 69.1% of repetitions. |
| limitations | Only the abstract was accessible. |
| applicability | Negative evidence: RIR predictions must be evaluated by set number and under fatigue, and withheld when they fail. |
| informs | rir |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-chen-2026"></a>

### Chen 2026: Velocity-Based Monitoring Lacks Both Accuracy and Applicability for Estimating Repetitions in Reserve During the Hexagonal Bar Deadlift

| Field | Value |
| --- | --- |
| id | chen-2026 |
| authors | Chen W; Zhang H; Li R; Chen Z; Zheng J; Zhang X; Li Z |
| year | 2026 |
| journal | Journal of Strength and Conditioning Research |
| citation | 40(11):1335–1341 |
| doi | [10.1519/JSC.0000000000005549](https://doi.org/10.1519/JSC.0000000000005549) |
| pmid | [42328880](https://pubmed.ncbi.nlm.nih.gov/42328880/) |
| pmcid | — |
| url | [https://doi.org/10.1519/JSC.0000000000005549](https://doi.org/10.1519/JSC.0000000000005549) |
| design | RIR–MV modelling, then two randomised sessions |
| participants | Well-trained males |
| sampleSize | 19 |
| exercise | Hexagonal bar deadlift |
| equipment | Hexagonal bar |
| device | — |
| velocityDefinition | Barbell mean velocity |
| instructions | — |
| loading | 65% or 85% 1RM |
| sets | Four sets to failure per session |
| rest | — |
| equation | General and individual RIR–MV relationships |
| coefficients | — |
| predictionError | No condition met all three criteria: median absolute error ≤ 2, ≥ 75% probability of acceptable estimates (error ≤ 2), ≥ 75% probability that the target velocity threshold occurs |
| validationMethod | Three concurrent accuracy/applicability criteria |
| findings | Accuracy compromised by load, model and set number; thresholds often never occurred. |
| limitations | Only the abstract was accessible. |
| applicability | Deadlift-family RIR stays a research candidate; no consumer hex-bar or deadlift RIR prediction from thresholds. |
| informs | rir |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-miras-moreno-2025"></a>

### Miras-Moreno 2025: Improving the Use of Lifting Velocity to Predict Repetitions to Failure: A Systematic Review

| Field | Value |
| --- | --- |
| id | miras-moreno-2025 |
| authors | Miras-Moreno S; Pérez-Castilla A; Weakley J; Rojas-Ruiz FJ; García-Ramos A |
| year | 2025 |
| journal | International Journal of Sports Physiology and Performance |
| citation | 20(3):335–344 |
| doi | [10.1123/ijspp.2024-0337](https://doi.org/10.1123/ijspp.2024-0337) |
| pmid | [39837320](https://pubmed.ncbi.nlm.nih.gov/39837320/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/39837320/](https://pubmed.ncbi.nlm.nih.gov/39837320/) |
| design | Systematic review |
| participants | — |
| sampleSize | 6 studies |
| exercise | Multi-joint weight-lifting exercises |
| equipment | Smith machine and free weight |
| device | — |
| velocityDefinition | Fastest velocity of the set (mean or peak) |
| instructions | — |
| loading | ≥ 2 sets to failure with different loads |
| sets | — |
| rest | 5–10 min in fatigue-free protocols |
| equation | Individual linear RTF–velocity relationship |
| coefficients | — |
| predictionError | Acceptable accuracy in fatigue-free sessions; compromised when fatigued (short rest) except in highly experienced lifters |
| validationMethod | — |
| findings | Multiple-point vs two-point modelling altered accuracy. Failure experience appears to be a critical factor. |
| limitations | Only the abstract was accessible. |
| applicability | RTF predictions must record rest and set number and be evaluated separately under fatigue. |
| informs | rtf |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-jukic-2023-fastest"></a>

### Jukic 2023: The fastest repetition in a set predicts the number of repetitions completed to failure during resistance training: The impact of individual characteristics

| Field | Value |
| --- | --- |
| id | jukic-2023-fastest |
| authors | Jukic I; Helms ER; McGuigan MR |
| year | 2023 |
| journal | Physiology & Behavior |
| citation | 265:114158 |
| doi | [10.1016/j.physbeh.2023.114158](https://doi.org/10.1016/j.physbeh.2023.114158) |
| pmid | [36925096](https://pubmed.ncbi.nlm.nih.gov/36925096/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/36925096/](https://pubmed.ncbi.nlm.nih.gov/36925096/) |
| design | Two RTF sessions 72 h apart |
| participants | Resistance-trained people |
| sampleSize | 46 (15 females, 31 males) |
| exercise | Free-weight back squat |
| equipment | Barbell |
| device | — |
| velocityDefinition | Fastest repetition of the set |
| instructions | — |
| loading | 70%, 80% and 90% 1RM |
| sets | Sets to failure |
| rest | 10 min |
| equation | XRM–velocity relationship (individual and general) |
| coefficients | — |
| predictionError | Individual R² 0.98 (RSE 1.01–1.15) vs general R² 0.45–0.49 (RSE 3.44–3.66); next-session mean error 1.96 (individual) vs 2.81 (general) repetitions |
| validationMethod | Session 1 model → session 2 |
| findings | Individual, not general, relationships predicted the next session acceptably. |
| limitations | Only the abstract was accessible. Uses the fastest repetition of the completed set (not available live). |
| applicability | Basis for the individual RTF model; ARETE fits it on the information available live (first or fastest-so-far repetition). |
| informs | rtf |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-haischer-2023"></a>

### Haischer 2023: Predicting Total Back Squat Repetitions from Repetition Velocity and Velocity Loss

| Field | Value |
| --- | --- |
| id | haischer-2023 |
| authors | Haischer MH; Carzoli JP; Cooke DM; Pelland JC; Remmert JF; Zourdos MC |
| year | 2023 |
| journal | Journal of Human Kinetics |
| citation | 87:167–178 |
| doi | [10.5114/jhk/162021](https://doi.org/10.5114/jhk/162021) |
| pmid | [37229411](https://pubmed.ncbi.nlm.nih.gov/37229411/) |
| pmcid | PMC10203840 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC10203840/](https://pmc.ncbi.nlm.nih.gov/articles/PMC10203840/) |
| design | Cross-sectional |
| participants | Resistance-trained (41 male, 15 female) |
| sampleSize | 56 |
| exercise | Back squat |
| equipment | — |
| device | — |
| velocityDefinition | Average concentric velocity |
| instructions | — |
| loading | Single repetitions and one set to failure at 70% 1RM |
| sets | One set to failure |
| rest | — |
| equation | Quadratic model on first-repetition ACV (group level) |
| coefficients | — |
| predictionError | Best model R² 0.259, SEE 2.21 repetitions; single-repetition ACV (R² 0.004) and velocity loss (R² 0.011) not predictive |
| validationMethod | Model comparison (AIC, SEE) |
| findings | ~2 repetitions of error warrants only cautious use. |
| limitations | Only the abstract was accessible. |
| applicability | Negative evidence for group-level squat RTF; supports individual models with evaluated error. |
| informs | rtf |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-sanchez-medina-2011"></a>

### Sánchez-Medina 2011: Velocity loss as an indicator of neuromuscular fatigue during resistance training

| Field | Value |
| --- | --- |
| id | sanchez-medina-2011 |
| authors | Sánchez-Medina L; González-Badillo JJ |
| year | 2011 |
| journal | Medicine & Science in Sports & Exercise |
| citation | 43(9):1725–1734 |
| doi | [10.1249/MSS.0b013e318213f880](https://doi.org/10.1249/MSS.0b013e318213f880) |
| pmid | [21311352](https://pubmed.ncbi.nlm.nih.gov/21311352/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/21311352/](https://pubmed.ncbi.nlm.nih.gov/21311352/) |
| design | 21 sessions, 15 protocols |
| participants | Strength-trained males (10 bench press, 8 squat) |
| sampleSize | 18 |
| exercise | Bench press, squat |
| equipment | — |
| device | Linear velocity transducer |
| velocityDefinition | Mean repetition velocity |
| instructions | — |
| loading | Protocols of 3 sets with R of P maximum repetitions (4RM–12RM loads) |
| sets | 3 per protocol |
| rest | 5 min between sets |
| equation | — |
| coefficients | — |
| predictionError | Velocity loss correlated with countermovement-jump loss and V1 m/s load loss (r = 0.91–0.97) and with peak post-exercise lactate (r = 0.93–0.97) |
| validationMethod | Correlation |
| findings | Mechanical and metabolic measures of fatigue were highly correlated with velocity loss under controlled conditions. |
| limitations | Group correlations under controlled protocols; does not make velocity loss a measure of every fatigue mechanism. |
| applicability | Supports showing velocity loss as a calculated indicator of acute performance decline; never as % muscle fatigue, lactate or CNS fatigue. |
| informs | velocity-loss |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-jukic-2023-thresholds"></a>

### Jukic 2023: The Acute and Chronic Effects of Implementing Velocity Loss Thresholds During Resistance Training: A Systematic Review, Meta-Analysis, and Critical Evaluation of the Literature

| Field | Value |
| --- | --- |
| id | jukic-2023-thresholds |
| authors | Jukic I; Castilla AP; Ramos AG; Van Hooren B; McGuigan MR; Helms ER |
| year | 2023 |
| journal | Sports Medicine |
| citation | 53(1):177–214 |
| doi | [10.1007/s40279-022-01754-4](https://doi.org/10.1007/s40279-022-01754-4) |
| pmid | [36178597](https://pubmed.ncbi.nlm.nih.gov/36178597/) |
| pmcid | PMC9807551 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC9807551/](https://pmc.ncbi.nlm.nih.gov/articles/PMC9807551/) |
| design | Systematic review and meta-analysis |
| participants | Participants of the included studies |
| sampleSize | — |
| exercise | Various |
| equipment | Various |
| device | Various |
| velocityDefinition | Velocity loss within a set |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | — |
| coefficients | — |
| predictionError | Hypertrophy increased with VL (b = 0.006, 95% CI 0.001–0.012); jump (b = −0.040), sprint and submaximal-velocity performance favoured lower VL |
| validationMethod | Meta-regression |
| findings | Graded relationships between VL and acute volume, neuromuscular, metabolic and perceptual responses, modulated by exercise, load and individual. VL threshold choice did not affect strength or muscular endurance gains. |
| limitations | No single threshold is optimal for every athlete or goal. |
| applicability | VL thresholds come from the user’s programme or coach; ARETE alerts when one is crossed and never presents one as optimal. |
| informs | velocity-loss |
| verification | Full text (Europe PMC full text PMC9807551), checked 2026-12-10. Methodology verified: yes. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-cowley-2025"></a>

### Cowley 2025: The Effects of Percentage-Based, Rating of Perceived Exertion, Repetitions in Reserve, and Velocity-Based Training on Performance and Fatigue Responses

| Field | Value |
| --- | --- |
| id | cowley-2025 |
| authors | Cowley N; Nicholson V; Timmins R; Munteanu G; Wood T; García-Ramos A; Owen C; Weakley J |
| year | 2025 |
| journal | Journal of Strength and Conditioning Research |
| citation | 39(4):e516–e529 |
| doi | [10.1519/JSC.0000000000005026](https://doi.org/10.1519/JSC.0000000000005026) |
| pmid | [39787033](https://pubmed.ncbi.nlm.nih.gov/39787033/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/39787033/](https://pubmed.ncbi.nlm.nih.gov/39787033/) |
| design | Randomised crossover |
| participants | — |
| sampleSize | 15 |
| exercise | Free-weight back squat and bench press |
| equipment | Barbell |
| device | — |
| velocityDefinition | Starting velocity |
| instructions | — |
| loading | 5 sets at 70% 1RM after a fatiguing protocol |
| sets | 5 |
| rest | — |
| equation | — |
| coefficients | — |
| predictionError | VBT prescription kept all sets within 5% of the intended starting velocity |
| validationMethod | Achieved vs intended starting velocity |
| findings | VBT had the most accurate prescription; no between-condition differences in neuromuscular fatigue or soreness. |
| limitations | Only the abstract was accessible. |
| applicability | Supports evaluating target-load prescription by the achieved starting velocity (spec §50). |
| informs | target-load |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-weakley-2021"></a>

### Weakley 2021: Velocity-Based Training: From Theory to Application

| Field | Value |
| --- | --- |
| id | weakley-2021 |
| authors | Weakley J; Mann B; Banyard H; McLaren S; Scott T; Garcia-Ramos A |
| year | 2021 |
| journal | Strength and Conditioning Journal |
| citation | 43(2):31–49 |
| doi | [10.1519/SSC.0000000000000560](https://doi.org/10.1519/SSC.0000000000000560) |
| pmid | — |
| pmcid | — |
| url | [https://doi.org/10.1519/SSC.0000000000000560](https://doi.org/10.1519/SSC.0000000000000560) |
| design | Narrative review |
| participants | — |
| sampleSize | — |
| exercise | — |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | — |
| coefficients | — |
| predictionError | — |
| validationMethod | — |
| findings | Framework covering velocity feedback, strength estimation, load–velocity profiles for load prescription, statistics for monitoring velocity and velocity loss thresholds. |
| limitations | Only the Crossref abstract was accessible; no method or coefficient is taken from it. |
| applicability | Context for load prescription from individual profiles and for monitoring statistics. |
| informs | target-load; performance-readiness |
| verification | Abstract only (Crossref abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-hirsch-2025"></a>

### Hirsch 2025: A Critical Appraisal of Using Barbell Velocity Data to Regulate Training

| Field | Value |
| --- | --- |
| id | hirsch-2025 |
| authors | Hirsch SM; Chapman CJ; Singh H; Baker DG; Frost DM |
| year | 2025 |
| journal | Journal of Strength and Conditioning Research |
| citation | 39(3):360–372 |
| doi | [10.1519/JSC.0000000000005050](https://doi.org/10.1519/JSC.0000000000005050) |
| pmid | [39977021](https://pubmed.ncbi.nlm.nih.gov/39977021/) |
| pmcid | — |
| url | [https://doi.org/10.1519/JSC.0000000000005050](https://doi.org/10.1519/JSC.0000000000005050) |
| design | Critical literature review |
| participants | — |
| sampleSize | — |
| exercise | — |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | — |
| coefficients | — |
| predictionError | — |
| validationMethod | — |
| findings | The authors believe current data do not support using velocity data to precisely regulate training intensity. Velocity data may help motivation, autonomy and focus of attention. |
| limitations | Only the abstract was accessible. |
| applicability | Readiness is shown as an observed deviation with suggested actions, never as an automatic load change or diagnosis. |
| informs | performance-readiness; target-load |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-zourdos-2016"></a>

### Zourdos 2016: Novel Resistance Training-Specific Rating of Perceived Exertion Scale Measuring Repetitions in Reserve

| Field | Value |
| --- | --- |
| id | zourdos-2016 |
| authors | Zourdos MC; Klemp A; Dolan C; Quiles JM; Schau KA; Jo E; Helms E; Esgro B; Duncan S; Garcia Merino S; Blanco R |
| year | 2016 |
| journal | Journal of Strength and Conditioning Research |
| citation | 30(1):267–275 |
| doi | [10.1519/JSC.0000000000001049](https://doi.org/10.1519/JSC.0000000000001049) |
| pmid | [26049792](https://pubmed.ncbi.nlm.nih.gov/26049792/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/26049792/](https://pubmed.ncbi.nlm.nih.gov/26049792/) |
| design | Cross-sectional comparison of experienced and novice squatters |
| participants | 15 experienced, 14 novice squatters |
| sampleSize | 29 |
| exercise | Back squat |
| equipment | — |
| device | — |
| velocityDefinition | Average velocity |
| instructions | — |
| loading | 1RM; singles at 60%, 75%, 90% 1RM; 8 repetitions at 70% 1RM |
| sets | — |
| rest | — |
| equation | RIR-based RPE scale: RPE 10 = 0 RIR, RPE 9 = 1 RIR, and so forth |
| coefficients | — |
| predictionError | Velocity–RPE correlation r = −0.88 (experienced), −0.77 (novice) |
| validationMethod | Correlation |
| findings | Inverse relationship between average velocity and RPE/RIR. |
| limitations | Only the abstract was accessible; the full scale table was verified in Helms et al. 2016. |
| applicability | Source of the RIR-based RPE scale used for RPE equivalents. |
| informs | rpe-equivalent |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-helms-2016"></a>

### Helms 2016: Application of the Repetitions in Reserve-Based Rating of Perceived Exertion Scale for Resistance Training

| Field | Value |
| --- | --- |
| id | helms-2016 |
| authors | Helms ER; Cronin J; Storey A; Zourdos MC |
| year | 2016 |
| journal | Strength and Conditioning Journal |
| citation | 38(4):42–49 |
| doi | [10.1519/SSC.0000000000000218](https://doi.org/10.1519/SSC.0000000000000218) |
| pmid | [27531969](https://pubmed.ncbi.nlm.nih.gov/27531969/) |
| pmcid | PMC4961270 |
| url | [https://pmc.ncbi.nlm.nih.gov/articles/PMC4961270/](https://pmc.ncbi.nlm.nih.gov/articles/PMC4961270/) |
| design | Applied review |
| participants | — |
| sampleSize | — |
| exercise | — |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | Table 1 (RIR-based RPE scale): 10 maximum effort; 9 = 1 repetition remaining; 8 = 2; 7 = 3; 5–6 = 4–6 repetitions remaining; 3–4 light effort; 1–2 little to no effort |
| coefficients | — |
| predictionError | — |
| validationMethod | — |
| findings | Scale table verified from the article figure; the prose contains a typo ("10 RPE = 1 RIR") contradicted by Zourdos et al. 2016 (RPE 10 = 0 RIR). |
| limitations | Scale is subjective; an RIR-derived value is an equivalent, not a measured RPE. |
| applicability | Exact table used by the RPE-equivalent calculator (features/predict/data/rpeScale.js). |
| informs | rpe-equivalent |
| verification | Full text (Europe PMC full text PMC4961270 (Table 1 image read)), checked 2026-12-10. Methodology verified: yes. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-panagiotopoulos-2025"></a>

### Panagiotopoulos 2025: Time-Course of Performance Recovery During Repeated Sets of Bench Press Exercise: A Modeling Approach

| Field | Value |
| --- | --- |
| id | panagiotopoulos-2025 |
| authors | Panagiotopoulos MG; Tsoukos A; Tsolakis C; Terzis G; Bogdanis GC |
| year | 2025 |
| journal | Journal of Strength and Conditioning Research |
| citation | 39(12):1235–1243 |
| doi | [10.1519/JSC.0000000000005221](https://doi.org/10.1519/JSC.0000000000005221) |
| pmid | [40845234](https://pubmed.ncbi.nlm.nih.gov/40845234/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/40845234/](https://pubmed.ncbi.nlm.nih.gov/40845234/) |
| design | Five sessions, randomised rest intervals |
| participants | Resistance-trained men, 25.0 ± 6.3 y |
| sampleSize | 13 |
| exercise | Bench press |
| equipment | Smith machine (load–velocity test) |
| device | — |
| velocityDefinition | Mean barbell velocity |
| instructions | As fast as possible |
| loading | Optimal (power) load, 56.3 ± 1.4% 1RM |
| sets | Four 10 s sets per session |
| rest | 30 s to 5 min |
| equation | Power curve of velocity recovery; time to 95% recovery from MNRslope and Vo |
| coefficients | — |
| predictionError | Power-curve model R² 0.68; neural network R² 0.90–0.99 |
| validationMethod | — |
| findings | Recovery time depended mainly on MNRslope (velocity decline in a test to exhaustion) and maximal theoretical velocity Vo. |
| limitations | Only the abstract was accessible. Requires inputs ARETE does not collect (MNRslope, Vo, optimal-load test). |
| applicability | Rest-duration prediction stays disabled: required inputs are missing and the model was not reproduced. |
| informs | performance-recovery |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-hopkins-2000"></a>

### Hopkins 2000: Measures of reliability in sports medicine and science

| Field | Value |
| --- | --- |
| id | hopkins-2000 |
| authors | Hopkins WG |
| year | 2000 |
| journal | Sports Medicine |
| citation | 30(1):1–15 |
| doi | [10.2165/00007256-200030010-00001](https://doi.org/10.2165/00007256-200030010-00001) |
| pmid | [10907753](https://pubmed.ncbi.nlm.nih.gov/10907753/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/10907753/](https://pubmed.ncbi.nlm.nih.gov/10907753/) |
| design | Review |
| participants | — |
| sampleSize | — |
| exercise | — |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | Typical (standard) error of measurement: the standard deviation of an individual’s repeated measurements |
| coefficients | — |
| predictionError | — |
| validationMethod | — |
| findings | Systematic changes in the mean between consecutive trials (learning, motivation, fatigue) must be removed from within-subject variation. |
| limitations | Only the abstract was accessible. |
| applicability | Readiness variability: typical error from consecutive between-session differences (SD of differences / √2), removing trend. |
| informs | performance-readiness; strength-progression |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-weir-2005"></a>

### Weir 2005: Quantifying test-retest reliability using the intraclass correlation coefficient and the SEM

| Field | Value |
| --- | --- |
| id | weir-2005 |
| authors | Weir JP |
| year | 2005 |
| journal | Journal of Strength and Conditioning Research |
| citation | 19(1):231–240 |
| doi | [10.1519/15184.1](https://doi.org/10.1519/15184.1) |
| pmid | [15705040](https://pubmed.ncbi.nlm.nih.gov/15705040/) |
| pmcid | — |
| url | [https://pubmed.ncbi.nlm.nih.gov/15705040/](https://pubmed.ncbi.nlm.nih.gov/15705040/) |
| design | Review |
| participants | — |
| sampleSize | — |
| exercise | — |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | SEM used to set the minimal difference for a true individual change (the spec gives SDC95 = 1.96 × √2 × SEM) |
| coefficients | — |
| predictionError | — |
| validationMethod | — |
| findings | The SEM can construct confidence intervals for individual scores and the minimal difference needed to be confident a true change occurred. Systematic error should be removed before estimating random error. |
| limitations | Only the abstract was accessible; the exact formula was not read in the paper (taken from the spec, a standard result). |
| applicability | Readiness smallest detectable change from the person’s own repeated measurements; never an invented SEM. |
| informs | performance-readiness |
| verification | Abstract only (PubMed abstract), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

<a id="ev-lesuer-1997"></a>

### LeSuer 1997: The Accuracy of Prediction Equations for Estimating 1-RM Performance in the Bench Press, Squat, and Deadlift

| Field | Value |
| --- | --- |
| id | lesuer-1997 |
| authors | LeSuer DA; McCormick JH; Mayhew JL; Wasserstein RL; Arnold MD |
| year | 1997 |
| journal | Journal of Strength and Conditioning Research |
| citation | 11(4):211–213 |
| doi | [10.1519/00124278-199711000-00001](https://doi.org/10.1519/00124278-199711000-00001) |
| pmid | — |
| pmcid | — |
| url | [https://doi.org/10.1519/00124278-199711000-00001](https://doi.org/10.1519/00124278-199711000-00001) |
| design | — |
| participants | — |
| sampleSize | — |
| exercise | Bench press, squat, deadlift |
| equipment | — |
| device | — |
| velocityDefinition | — |
| instructions | — |
| loading | — |
| sets | — |
| rest | — |
| equation | Repetition-based 1RM equations (including Epley) |
| coefficients | — |
| predictionError | — |
| validationMethod | — |
| findings | — |
| limitations | Only bibliographic metadata was accessible. |
| applicability | Epley and the other repetition-based equations stay research-only, out of training views: only metadata could be read, so their methodology is unverified. Requires further evidence. |
| informs | e1rm |
| verification | Metadata only (Crossref metadata), checked 2026-12-10. Methodology verified: no. |
| areteValidation | not-tested: No ARETE prediction has been evaluated against outcome data yet. |

## Exercise support matrix

Support matrix 1.0.0: 185 exercise rows (one per tracking variant that changes what is measured). Counts of rows in each state per prediction type:

| Prediction type | Unsupported | Research candidate | Personal calibration required | Experimental personal model | Independently evaluated | Release eligible |
| --- | --- | --- | --- | --- | --- | --- |
| Estimated 1RM | 9 | 172 | 4 | 0 | 0 | 0 |
| Relative intensity | 9 | 172 | 4 | 0 | 0 | 0 |
| Target load | 9 | 172 | 4 | 0 | 0 | 0 |
| Repetition capacity | 9 | 174 | 2 | 0 | 0 | 0 |
| RIR | 9 | 174 | 2 | 0 | 0 | 0 |
| RPE equivalent | 9 | 174 | 2 | 0 | 0 | 0 |
| Performance readiness | 17 | 0 | 168 | 0 | 0 | 0 |
| Velocity loss | 9 | 0 | 0 | 0 | 0 | 176 |
| Performance recovery | 17 | 0 | 0 | 0 | 0 | 168 |
| Strength progression | 17 | 0 | 0 | 0 | 0 | 168 |

**Priority lifts not in the tracking registry**

- Smith machine bench press (spec §43): not an exercise in the tracking registry; Low-Incline Smith Press is a different lift.

Per exercise (Cal = personal calibration required, Rel = release-eligible calculation, Res = research candidate, — = unsupported):

| Exercise | Measured as | Estimated 1RM | Relative intensity | Target load | Repetition capacity | RIR | RPE equivalent | Performance readiness | Velocity loss | Performance recovery | Strength progression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bench Press | vertical-bar-velocity | Cal | Cal | Cal | Cal | Cal | Cal | Cal | Rel | Rel | Rel |
| Incline Bench (Barbell) | vertical-bar-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Incline Bench (Dumbbells) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Flat Machine Chest Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Incline Machine Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Decline Machine Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Converging Chest Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Low-Incline Smith Press (Plates visible) | vertical-bar-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Low-Incline Smith Press (No plates in view) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Fly | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Dumbbell Fly | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Pec Deck (Hand grips) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Pec Deck (Elbow / forearm pads) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Push-Up | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Dip | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Assisted Dip | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Chest-Biased Assisted Dip | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Assisted Pull-Up | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Pull-Up | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Barbell Row | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Row (One handle (V-bar / bar)) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Row (Separate handles) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Chest-Supported Upper-Back Row | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Wide Chest-Supported Row | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| High Row | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Row | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| One-Arm Lat-Focused Row | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| T-Bar Row (One rigid handle) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| T-Bar Row (Separate handles) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Lat Pulldown (Straight bar) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Lat Pulldown (Separate handles) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Medium-Grip Lat Pulldown (Straight bar) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Medium-Grip Lat Pulldown (Separate handles) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Neutral-Grip Lat Pulldown (One neutral handle) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Neutral-Grip Lat Pulldown (Separate handles) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Single-Arm Cable Lat Pulldown | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Pullover | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Pullover (Upper-arm pads) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Pullover (Hand-driven lever) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Front Raise (Both arms) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Front Raise (One arm) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Front Raise (Dumbbells) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Front Raise (One plate or bar) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Full-ROM Machine Shoulder Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Shoulder Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Overhead Press (Barbell) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Overhead Press (Dumbbells) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Top-Half Shoulder Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Lateral Raise (Both arms) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Lateral Raise (One arm) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Dumbbell Lateral Raise | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Lateral Raise (Hand-held weight) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Lateral Raise (Elbow-pad machine) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Lateral Raise (Elbow / forearm pads) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Lateral Raise (Hand grips) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Upright Row (Barbell) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Upright Row (Dumbbells) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Rear-Delt Fly | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Rear Delt Fly (Hand-held weight) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Rear Delt Fly (Elbow pads) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reverse Pec Deck (Hand grips) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reverse Pec Deck (Elbow / forearm pads) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Face Pull | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine External Rotation | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Machine Internal Rotation | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Barbell Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Bayesian Cable Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hammer Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Biceps Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Preacher Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Preacher Curl (Bar) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Preacher Curl (Dumbbell(s)) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Preacher Hammer Curl (Both arms) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Preacher Hammer Curl (One arm) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Recline Cable Curl (Both arms) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Recline Cable Curl (One arm) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Recline Curl (Dumbbells) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Recline Curl (Rigid bar) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Recline Dumbbell Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reverse Curl (Barbell) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reverse Curl (Dumbbells) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Supinated Cable Curl (Rigid bar) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Supinated Cable Curl (One handle) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Skull Crusher | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Triceps Pushdown | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Close-Grip Machine Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| JM Press (Barbell) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| JM Press (Dumbbells) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Dip (Handles move) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Dip (Body moves) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Overhead Triceps Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Triceps Extension (Hand-driven) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Triceps Extension (Forearm pads) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Overhead Cable Triceps Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Single-Arm Cross-Body Triceps Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Single-Arm Overhead Triceps Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Skull Crusher (Barbell) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Skull Crusher (Dumbbells) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Tricep Pushdown | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Belt Squat | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Bulgarian Split Squat | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hack Squat | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Leg Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reclined Leg Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Leg Press (Footplate moves) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Leg Press (Seat moves) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Lunge | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Squat (Shoulder pads) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Squat (Belt or seat) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Pendulum Squat | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Smith Machine Squat (Plates visible) | vertical-bar-velocity | Cal | Cal | Cal | Res | Res | Res | Cal | Rel | Rel | Rel |
| Smith Machine Squat (No plates in view) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Squat (Barbell) | vertical-bar-velocity | Cal | Cal | Cal | Cal | Cal | Cal | Cal | Rel | Rel | Rel |
| Squat (Bodyweight) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Squat (Dumbbell / kettlebell) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Sumo Squat (Body movement) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Sumo Squat (Hand-held weight) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| 45-Degree Back Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Back Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Deadlift (Barbell) | vertical-bar-velocity | Cal | Cal | Cal | Res | Res | Res | Cal | Rel | Rel | Rel |
| Deadlift (Dumbbells) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Glute-Ham Raise | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Good Morning | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Kneeling Leg Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Leg Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Deadlift | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Nordic Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Prone Leg Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Romanian Deadlift (Barbell) | vertical-bar-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Romanian Deadlift (Dumbbells) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Seated Leg Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Standing Leg Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Stiff-Leg Deadlift (Barbell) | vertical-bar-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Stiff-Leg Deadlift (Dumbbells) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Adduction (Hip adduction (ankle cuff)) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Adduction (Shoulder adduction (handle)) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Hip Abduction | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hip Abduction Machine | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hip Adduction Machine | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hip Thrust | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Hip Extension (Foot / lower-leg pad) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Hip Extension (Thigh pad) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Hip Extension (Pelvis-driven) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Hip Flexion (Thigh pad) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Hip Flexion (Ankle contact) | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reverse Hyperextension | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Calf Raise (Heel rise) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Calf Raise (Shoulder-loaded (resistance proxy)) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Leg-Press Calf Raise | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Seated Calf Raise (Thigh pad (pad-motion proxy)) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Seated Calf Raise (Heel rise) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Standing Calf Raise (Heel rise) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Standing Calf Raise (Shoulder-loaded (resistance proxy)) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Tibialis Raise | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Shrug (Shoulder elevation) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Shrug (Handle proxy) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Shrug (Shoulder elevation) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Shrug (Hand-held proxy) | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Crunch | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Crunch | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hanging Knee Raise | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Hanging Leg Raise | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Machine Abdominal Crunch | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Pallof Press | landmark-velocity | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Reverse Crunch | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Rotary Torso (Torso moves) | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Rotary Torso (Pelvis moves) | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Russian Twist | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Plank | hold | — | — | — | — | — | — | — | — | — | — |
| Side Plank | hold | — | — | — | — | — | — | — | — | — | — |
| Cable Wrist Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Cable Wrist Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Finger Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Wrist Curl | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Wrist Extension | path-speed | Res | Res | Res | Res | Res | Res | Cal | Rel | Rel | Rel |
| Wrist Pronation | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Wrist Supination | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Neck Machine | angular-velocity | Res | Res | Res | Res | Res | Res | — | Rel | — | — |
| Isometric Curl | hold | — | — | — | — | — | — | — | — | — | — |
| Isometric Mid-Thigh Pull | hold | — | — | — | — | — | — | — | — | — | — |
| Isometric Pin Press | hold | — | — | — | — | — | — | — | — | — | — |
| Isometric Pin Squat | hold | — | — | — | — | — | — | — | — | — | — |
| Isometric Split Squat | hold | — | — | — | — | — | — | — | — | — | — |
| Isometric Towel Curl | hold | — | — | — | — | — | — | — | — | — | — |
| Farmer's Carry | travel-speed | — | — | — | — | — | — | — | — | — | — |

## RIR-based RPE scale

The only source of ARETE’s RPE equivalents (Zourdos et al. 2016; Table 1 of Helms et al. 2016). An RPE equivalent is converted from an estimated RIR range and is never the person’s own RPE.

| RPE | Repetitions in reserve | Description |
| --- | --- | --- |
| 10 | 0 | Maximum effort |
| 9 | 1 | 1 repetition remaining |
| 8 | 2 | 2 repetitions remaining |
| 7 | 3 | 3 repetitions remaining |
| 5–6 | 4–6 | 4–6 repetitions remaining |
| 3–4 | No repetition anchor | Light effort |
| 1–2 | No repetition anchor | Little to no effort |

## What ARETE does not predict

- Exact muscle hypertrophy from velocity loss
- Muscle growth percentages per set
- Exact effective repetitions from velocity alone
- Percentage of muscle fibres recruited
- Muscle fibre type distribution
- Testosterone response
- Growth hormone response
- Cortisol concentration
- Creatine phosphate depletion
- Glycogen depletion
- Blood lactate concentration
- Central nervous system fatigue percentage
- Exact physiological recovery time
- Injury probability
- Overtraining diagnosis
- Exact future strength gains
- Exact optimal weekly training volume
- Exact calories burned during lifting
- Force from velocity alone
- Joint stress from velocity alone
- Muscle-specific mechanical tension from velocity alone

**Models kept out of training views**

| Model | State | Why |
| --- | --- | --- |
| `rest-duration` | Unsupported | ARETE does not collect the model’s inputs; no substitutes are invented. Only observed recovery comparisons are shown. |
| `e1rm-published-v1rm` | Unsupported | No published 1RM velocity compatible with ARETE’s camera measurement has been verified; no threshold is invented. |
| `e1rm-last-rep-velocity` | Research candidate | Research comparison only. |
| `e1rm-daily-intercept` | Research candidate | A single slow warm-up does not prove strength declined; must be separately tested before any use. |
| `epley` | Research candidate | Source methodology not verified (metadata only); kept out of consumer views. |
| `rir-from-velocity-loss` | Research candidate | No compatible published f was verified (equations paywalled); individual agreement was unacceptable in Jukic 2023. No VL → RIR table exists in ARETE. |
| `rir-bench-thresholds` | Research candidate | Smith machine, T-Force, men only. Never applied to free-weight bench press, machines, curls, extensions or anatomical speeds. Research mode only. |
| `rtf-bench-garcia-ramos` | Research candidate | Its own authors found group equations unacceptable for individuals; overestimated RIR by ~5.7 repetitions at 60% 1RM (Qin 2025). Research mode only. |
