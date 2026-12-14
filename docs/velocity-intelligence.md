# Velocity Intelligence · 14 December 2026

## Entry points and records

- `velocity.html`, `css/velocity.css` and `features/velocity/dashboard.js` provide Overview, Sets, Progress and Profile. Old Measure, Perform and Predict hashes resolve to their successors. The range ends at the most recent recorded session for that setup.
- `features/velocity/services/analytics.js` and the Predict measurement adapter supply valid reps, chronological loss, matched history and display records. The workout history join prefers workout labels, overlays the latest saved calibration review by record ID and maps false reps by zero-based counted index. The original detector records and manual ratings remain intact.
- `curl-lab.html` and `workouts.html` use existing camera, workout and set stores. New camera records carry the load convention, protocol, controlled-tempo flag, capture setup, feedback settings and available side and phase information. Rep identity falls back to record ID and raw row index. Unknown times are missing, never inferred from guessed range.
- Existing account storage sync covers the new arete_velocity_target_ and arete_velocity_setup_ settings. No database schema change. The generated Predict registry snapshot updates the readiness definition. No SQL was applied to a remote service.

## Interpretation and release conditions

The primary measurement is the tracked point's own concentric displacement divided by elapsed time. Proxy estimates, partial reps and missing observations do not qualify as reference measurements. In Sets, tap an uncertain reading to see its recorded value. Maximum loss is the highest chronological loss, even when a later rep becomes the fastest. Loss cues require a confirmed plate measurement and valid tracking. Programme limits take priority over personal targets. An assumed height scale does not qualify for those alerts.

Benchmarks require five earlier matched sessions and use a rolling median over 90 days by default. The current session is excluded. The comparison uses the fastest of the first three valid reps at the same recorded kg, set position and protocol. Match rest within 15 seconds, allowing missing rest on opening sets only. Enter a consistent protocol label for ROM, tempo, order and camera setup. These self-reported conditions cannot verify camera geometry. Historical sets without this context remain descriptive. Set-to-set decline uses the best valid rep of each comparable set.

The research engine remains available for evaluation. Production does not honor an old experimental toggle. Numerical predictions require release eligibility, validated tracking, matched personal holdouts and an uncertainty interval. Profile safeguards include at least three weights, a negative slope, at least 20% load span relative to the highest weight, residual error at most 0.05 m/s, at most 90 days of age and at most 25% e1RM extrapolation beyond the heaviest calibration weight. The provisional RIR target is held-out MAE at most one rep. These are engineering filters. They do not establish scientific validity. No exercise or hardware configuration was promoted by this change.

## Calibration and verification

The 100-rep VBT collection goal is unchanged. The validation dataset and CLI now report first-crossing agreement at 10, 20, 30 and 40 percent loss on complete matched sets. Review detection precision, recall and missing observations alongside these numbers. The existing agreement summaries include bias, MAE, RMSE and limits of agreement. Review angle, distance, camera height, lens, athlete, device and algorithm separately. Use independent sessions and hold out people for generalization tests. Device repeatability and smallest detectable differences require repeated standardized measurements. No new real-world reference trials or cloud account sync were performed.

Local checks passed for 829 feature tests, 10 SQL tests in the isolated database, the type check, web build and generated science document check. Browser checks covered the camera demos, two-set handoff, workout history and exports, dashboard views at 320, 390 and 1440 pixels, a saved correction, target persistence, offline reload and a simulated remote change. Fixtures are isolated from user history. Browser tests validate the workflows, not instrument accuracy.

The final optional screenshot pass timed out during isolated browser startup. Automated viewport checks had passed. The final calibration form visibility and Train history filtering adjustments were built and type-checked after the browser checks and need a fresh visual pass.
