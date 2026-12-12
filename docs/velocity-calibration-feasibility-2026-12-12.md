# Cross-exercise velocity calibration: feasibility report (12 December 2026)

**Question.** We have thousands of videos of one exercise, each with a physical VBT device reading. Can they improve ARETE's velocity accuracy across every exercise, and cut how much exercise-specific calibration we need later?

**Scope.** Investigation only: no code or coefficients were changed. Findings come from the code at commit `b398515`, the calibration and validation work already in `docs/`, and published research (sources at the end).

**Evidence labels used throughout:**
- **[S] supported:** shown by our data or code, or by published research.
- **[P] plausible:** follows from how the system works, but nobody has measured it.
- **[E] needs an experiment:** unknown until tested.

No accuracy percentage or sample size in this report is a prediction. Where a number is needed, the report says how to get it.

**Unknown that matters most.** The brief doesn't name the exercise. The answer depends heavily on which one it is, because ARETE has three separate measurement paths (section 1). Where it matters, the report gives the answer per path.

---

## Summary verdict

1. **The dataset can't materially fix every tracker directly. It can materially fix the parts all trackers share, and it can give a principled starting point for everything else.**
   - **Errors that transfer [S][P]:** the parts of ARETE that every tracker runs through. These are frame timing, smoothing, the rule for where a rep's lifting phase starts and ends, quality gates, and the matching and QA pipeline. Most of these errors are shared by every tracker on the same path.
   - **Errors that don't transfer:** the largest errors we have actually measured. They come from which point is measured, how a joint movement becomes metres, camera angle and the pose model's depth, and machine mechanics.
     - In the 23 calibration videos, the speed ratios against the Vitruve ranged from 0.27× to 1.26× (`docs/calibration-findings-2026-12-11.md`).
     - Each had a different cause: wrist against stack, the wrist read too low at the bottom of the press, a side view of a frontal lift, and a mislabelled exercise.
     - One global correction would make some exercises worse.
2. **The layered design is right, but done as one statistical model, not three separate fudge factors.** That means fixing the shared algorithm first. After that comes a small hierarchical (partial-pooling) residual model, with three levels: universal → movement family → exercise. Exercises with no data of their own get the family estimate with honest, wide uncertainty.
3. **After the first dataset, breadth beats depth.** More videos of the same exercise help only if they add new people, cameras, speeds or places. The biggest unknowns are now between exercises. A small number of strategically chosen exercises (section 5.6) teaches more than thousands more of the same.
4. **Fix three things before using the dataset at all.** Otherwise a calibration would learn our own known faults and hide them:
   - file analysis stamps every frame on a fixed 30 fps grid;
   - the Vitruve's own errors;
   - wrist-against-stack pairs.

---

## 1. Audit of the existing velocity trackers

### 1.1 Every speed is distance ÷ time; the paths differ in both

| Path | Where | Exercises | Distance (metres) | Time (start and end of the lift) |
|---|---|---|---|---|
| **Plate** | `vision/plate3d.js`, `bar3d.js` `barMetrics` (l.367), `curl-lab.html` `plateRepVel` | Barbell squat, bench, deadlift | Plate rim → ellipse → the plate's 3D centre, using a known plate diameter (`arete_plate_cm`, default 45 cm) and a focal length the fit corrects by ±20% (`live/lens.js`). Height along gravity. Refused beyond `MAX_OFF_AXIS_DEG = 25` (`vision/geometry.js:16`) | Savitzky–Golay fit ±83 ms (`smooth.js:14`). Starts and ends where speed passes **5% of the rep's peak** (`LIFT_THRESHOLD`, `bar3d.js:242`), plus `tailK` |
| **Body landmarks** | `standard/services/liftTrackers.js` `LIFTS` (l.46–104), `liftFeatures.js`, `velocity.js` `concentricVelocity` (l.73) | Every other camera lift (curl, triceps, presses, pull-downs, rows, dips, flyes, leg ext/curl, calf, pull-up, hack squat, hip lifts…) | A joint feature (angle, reach, hand height, hand gap, body rise) from the pose model's 3D world landmarks. Then `per` × change × `unit` × height (`curl-lab.html` `mpu`, l.1097). `unit` is a segment length as a share of height, from Drillis & Contini via Winter (`velocity.js` `BODY`, l.15) | Even 10 ms grid, Gaussian σ = 50 ms. Starts and ends where speed passes **10% of the core's mean speed**, bridging dips under 200 ms |
| **Machine (no sticker)** | `machine-cam.html`, `vision/patchTracker.js`, `machineSet.js` | Weight stacks, sleds, plate horns, belt | A tapped point and a tapped known distance (scale and axis); template NCC, sub-pixel | Same as plate (`barMetrics`). The search is planned for a 1/60 s step (`patchTracker.js:95`) |
| Point path (recorded, not shown) | `pointPath.js` `pointSpeed` (l.104) | Registry point beside the body speed | Straight-line 3D displacement of the registry landmark × height scale | The body path's concentric window |

**How each angle or position becomes metres:**
- Curl: elbow angle × forearm + half a hand (`unit` 0.2 of height).
- Presses and rows: reach × arm length (0.332).
- Pull-down: hand height × upper arm (0.186).
- Fly: hand gap × 0.13.
- Leg extension and curl: knee angle × shank (0.246).
- Hip abduction and adduction: knee gap ÷ hip width × 0.05.
- Pull-up and calf raise: 2D body rise ÷ torso in the picture × 0.288.
- Shoulder press: wrist travel along its own fitted axis × 0.332 (`travelAxis`, `armRef`, changed 12 December).

Filtering before speed:
- **Body path:** a 0.15 s running median, then a One Euro filter (`createLiftTracker`, minCutoff 1.2, beta 0.04), then a glitch filter (`unglitch`) and left/right correction (`unswap`).
- **Plate path:** the height trace is median + One Euro in `pipeline.js` before `barMetrics`.

Existing correction coefficients: **none applied**. On purpose, every per-setup fit so far (calibration findings, shoulder press 1.19×) has been reported, not used.

### 1.2 What the code already has that a calibration programme needs [S]

| Need | Exists | Where |
|---|---|---|
| Same reps and speeds when the same file is analysed again | Stepped file analysis; `test-repeat-browser.mjs` gives the same result 7 times | `curl-lab.html` `startFile`/`stepFile` |
| Frozen algorithm output + version | `detected`/`uncounted`, algorithm and tracking-profile versions, corrections kept separate | `calibration.js`, `calibrationRaw.js` |
| Rep matching to reference readings | `suggestMatches` (time gap), manual resolve | `validation/matching.js` |
| Agreement statistics | Bias, SD, MAE, RMSE, Bland–Altman limits, `MAE_TARGET` 0.05, no verdict under 30 pairs | `vbtJoin.js` `velocityStats` (l.149) |
| Error decomposition | Proportional versus constant error, distance-versus-timing split from ROM, η² by factor | `vbtJoin.js` `diagnoseErrors` (l.259) |
| Held-out split | Fixed hash of date + visit | `vbtJoin.js` `splitOf` (l.200) |
| Per-rep quality and camera view | `viewCheck` (median view score ≥ cos 45°, `liftTrackers.js:138`), stand-in share, `measurementQuality.js` | `liftSession.js`, `curl-lab.html` `measureRep` |
| Per-set timing | fps analysed, dropped frames, longest gap, model time | `live/frameStats.js` |
| Exercise families | 138 exercises → 39 movement templates (plane, axis, phase angle, primary, secondary and reference landmarks) | `data/trackingRegistry.js` |
| Simulator for camera angle | 24 spots, depth squeeze `--depth=0.4` | `scripts/velocity-angles.mjs` |
| Regression suites | `stress-reps`, `rep-lifecycle`, `evaluate-trackers`, `tracker-repair`, unit tests | `scripts/` |

This is a strong base. The missing parts are a batch ingester for external videos, true frame timestamps for files, and the hierarchical model.

### 1.3 Error sources: universal versus exercise-specific

Each speed is D̂/T̂. Errors enter D̂ (distance), T̂ (time) or the reference itself.

| # | Error source | Enters | Scope | Evidence |
|---|---|---|---|---|
| U1 | **Where a rep starts and ends** (threshold rule versus the VBT device's own rule) | T̂, and D̂ a little | **Universal per path**: one rule for the body path (10% of the core's mean speed), one for plate and machine (5% of peak). The Vitruve's rule is not published | [S] the two rules in code; [S] devices disagree partly because of phase definitions (Weakley et al. 2021) |
| U2 | **Frame timestamps in file analysis** | T̂ | **Universal**: every frame is stamped `(k+0.5)/30` s (`FILE_FPS = 30`, `curl-lab.html:1532`), whatever the video's real frame rate or variable timing | [S] code. [P] 24/25 fps and variable-rate phone videos get misplaced times. 60 fps is subsampled (that loses timing resolution, but the times aren't wrong) |
| U3 | Live frame timing, dropped frames, phone load | T̂ | Universal | [S] `frameStats.js`; edge-gap error measured on synthetic lifts (`bar3d.js` header: one skipped edge frame −1.5% mean at 30 fps) |
| U4 | Smoothing bandwidth (SG ±83 ms; Gaussian 50 ms) | T̂ at the edges, peak speed | Universal per path, but how much it costs depends on speed (explosive, short reps lose more) | [S] `smooth.js` notes; [P] the size of the bias depends on rep duration |
| U5 | Pose-model landmark noise and drift | D̂, T̂ | **Per landmark and view**, so shared across exercises that use the same landmark from the same view | [S] `pose-depth-check.mjs`: jitter x 0.78, y 0.84, z 1.63 cm; [S] BlazePose accuracy depends on view and task (Dill et al. 2024; JMIR 2026) |
| U6 | **Pose depth squeeze** (3D limb lengths read short when pointing at the phone) | D̂ | Per segment × view. Shared by lifts using that segment, but how much depends on the angle | [S] medians: upper arm 69%, forearm 83%, thigh 63%, shin 60%; simulator ±40–150% off-view |
| E1 | **Segment ratio × height** (`unit`) | D̂ (proportional) | Per segment. Also **per person**: the same person's forearm error repeats on every forearm lift | [S] Drillis–Contini ratios come from a poorly documented population; individual segments predicted within about 2.5% on average at best (SAE 2020-01-0523) |
| E2 | **Movement model** (angle × lever = arc; reach × arm; hand gap × 0.13) | D̂ | Exercise-specific | [S] shoulder press 1.7–1.8× before the travel-axis change; 1.19× after (one set, in-sample) |
| E3 | **Measured point ≠ reference point** (wrist versus handle, bar or stack) | D̂ | Exercise and equipment | [S] pec deck 3.6× "too fast" = a different quantity (calibration findings §1) |
| E4 | Machine mechanics (cams, levers, pulleys) | D̂ | Each machine | [S] pulley ratio unresolved on the lat pulldown |
| E5 | Plane and view (side-on versus front-on) | D̂ | Exercise (its `plane`) × camera spot | [S] lat pulldown filmed side-on: view 0.14–0.22, reads about 22% low |
| E6 | Occlusion and stand-ins (far limb, hands overhead) | D̂, T̂ | Exercise × spot | [S] `vel.standIn`; real clips |
| E7 | Rep-1 / standard logic, part-reps | Which reps get speeds | Exercise | [S] fixed 12 Dec (`record.js`) |
| R1 | **Reference device error** (Vitruve) | The target itself | Device × speed × exercise | [S] Vitruve agreement worsens as speed rises; peak velocity "very high" error; advised only below about 0.45 m/s mean propulsive (bench) and 0.75 m/s (squat) against T-Force (González-Galán et al. 2024). Not valid against GymAware for most outcomes (Ruiz Alías et al. 2024) |
| R2 | Tether angle and horizontal bar travel (single-tether LPT) | The target | Exercise × setup | [S] about 1.5% at 10° (Cormie, cited in Sensors 2025); 15 cm offset → up to 0.05 m/s |
| R3 | Device rep window versus ARETE's | Pairing, T̂ | Device | [P] same as U1 |

**What the audit shows.** Our largest measured errors (E2, E3, E5, plus E6 for some lifts) are exercise-specific. The errors one exercise can teach (U1–U4) are real but smaller per rep [P]. They are also the easiest to fix in the algorithm rather than with a coefficient.

---

## 2. What could transfer from one exercise

The table assumes the dataset is filmed in normal conditions with the VBT device on what ARETE measures.

| Error | Can the single-exercise dataset correct it for other exercises? | Why | Label |
|---|---|---|---|
| Over- and under-estimation (overall bias) | **Not as a number.** The overall bias is the product of everything below. Its value is specific to the exercise and setup | Our 4 setups' ratios ranged 0.27–1.26 for different reasons | [S] |
| Distance and scale | **Plate path: yes**, for plate lifts (same plate, lens and focal-length fit). **Body path: only for the segments the exercise uses**, and only for the population scale error, not a new user's own error. **Machine path: tapped-scale error is per setup** | The scale comes from different sources on each path | [S] for the mechanism; [E] for the size |
| Camera perspective and position | **Partly**: only if the dataset contains varied camera spots. Then it can measure how speed error depends on view score for that landmark and plane, and set the `viewCheck` cut-off with evidence. It can't model planes or landmarks it never saw | The simulator says the error depends on view, segment and plane (`velocity-angles.mjs`) | [P]; [E] |
| Frame rate and timestamps | **Yes, strongly.** File timing (U2), dropped frames and edge gaps are the same code for every exercise | Shared code | [S] mechanism; [E] size |
| Pose noise and landmark drift | **For the same landmarks and views, yes.** It gives a noise model (per landmark, visibility, distance) that the quality gates and uncertainty can use. A wrist-based dataset tells us nothing about the ankle | Per-landmark behaviour | [P] |
| Smoothing and filtering | **Yes, as a choice of bandwidth.** The best setting depends on rep duration and frame rate more than on the exercise. A dataset spanning slow-to-fast reps can choose it for each path | Same filter for every lift on a path | [P] |
| Concentric phase detection | **Yes. This is the most transferable correction.** Aligning ARETE's start/end rule to the reference device's rule is a per-path, per-device property | U1 / R3 | [P]; needs ROM + duration per rep to confirm |
| Slow versus explosive reps | **Partly.** Edge-timing and smoothing bias that depends on speed is universal. How the Vitruve's own error grows with speed (R1) is a reference artefact. It must not be "learnt" as truth | González-Galán 2024 | [S] reference side; [E] ARETE side |
| Anthropometric differences | **Only as a population estimate.** It can measure how much segment-ratio error varies between people (the uncertainty), not correct a new person. A person's correction learnt on one forearm lift could plausibly carry over to their other forearm lifts | E1 is per person and per segment | [P]; [E] |

**The identifiability problem.** With one exercise filmed one way, scale, view, anthropometry and the device's rep window are all multiplicative and inseparable: you can only fit their product. Two things separate them:
- **Variation in the data:** many camera spots, heights, loads and people.
- **Extra measurements:** the device's per-rep ROM and duration, and the lifter's measured segment lengths.

`diagnoseErrors` already splits distance from timing when both ROMs are known. Without the device's ROM per rep, the dataset can't tell a distance error from a timing error [S].

---

## 3. Recommended calibration architecture

### 3.1 Options compared

| Approach | Accuracy potential | Transfers to unseen exercises | Consistency and repeatability | Fits ARETE's infrastructure | Main risk |
|---|---|---|---|---|---|
| **A. Fix the measurement algorithm** (timing, rep-edge rule, smoothing, point and movement model, quality gates) | High where errors are systematic and explainable | **Best**: fixes shared code, so every tracker gains | Deterministic, testable with existing suites | Fits: all changes go into code we own and test | Slow; needs careful A/B on held-out data |
| **B. Plain regression per exercise** (`v_ref = a + b·v_arete`) | Fine within one setup | **None** | Fine | Easy | Hides causes; needs data for every exercise; the calibration findings show it would mask wrong-quantity pairs |
| **C. Hierarchical / mixed-effects residual model** (universal → family → exercise, plus person and session as random effects) | Good on top of A | **Partial, with honest uncertainty**: an unseen exercise gets its family's estimate and a wide interval | Deterministic once fitted; versioned coefficients | Fits: a small JSON of coefficients per path, family and exercise; fitted offline | Families must be defined by measurement mechanics, not muscle groups |
| **D. End-to-end ML** (video or trace → velocity) trained on one exercise | Possibly high **in-distribution** | **Poor.** Learns shortcuts specific to the exercise, environment and person (domain shift) | Opaque; harder to make repeat exactly | Heavy (on-device model, training infrastructure) | Overfits the one exercise and the Vitruve's errors |
| **E. Transfer learning** (pre-train on the big set, fine-tune per exercise) | Good if target data exists | Needs labelled target data anyway; reduces it [P] | Moderate | Heavy | Same as D for unseen exercises |
| **F. Biomechanical modelling** (person-specific segment lengths, bone-length-constrained inverse kinematics, implement models) | Directly attacks E1/E2/U6 | Good: physics is shared | Deterministic | Medium: we tried bone-length depth (`scripts/experiments/bone-depth.mjs`); it helped the simulator and cost reps on real clips | Brittle on real pose output; needs real validation |

### 3.2 Recommendation: A first, then C, with F as targeted research

**Step 1: correct the measurement before calibrating it.** Use the dataset as a test bench for the shared code. Accept a change only if it reduces held-out error and passes every regression suite:
- **(a)** Use true frame presentation times in file analysis (fixes U2).
- **(b)** Compare ARETE's rep-edge rules with the device's ROM and duration, and choose one rule per path (U1/R3).
- **(c)** Choose smoothing bandwidths per path across speed bands (U4).
- **(d)** Turn landmark noise and view into the per-rep uncertainty `measurementQuality.js` reports (U5/E5).

**Step 2: a hierarchical residual model, fitted offline, shipped as versioned coefficients.** Predict the reference speed from ARETE's speed and the covariates already recorded:
- view score;
- stand-in share;
- fps and edge gaps;
- speed band;
- lens and plate status.

Coefficients are partially pooled at three levels:
- **Universal, one per path.** Body, plate and machine have different physics and must never share a universal level.
- **Family, from the registry's movement templates.** Group by measurement mechanics: same path, same `end` landmark or point, same plane, same quantity (linear or arc), same scale source. Example: "body path · wrist · sagittal · reach × arm" covers chest press, row and cable press. Muscle groups are the wrong unit.
- **Exercise.**

Each level's estimate is pulled toward its parent in proportion to how much data it has (empirical Bayes / random effects). This is the standard statistical form of "universal → family → exercise". Person and session are random effects, so thousands of reps from a few people aren't treated as thousands of independent facts. Every prediction carries an interval. An exercise with no data inherits its family's coefficients and a wide interval, so the app can say "estimate" honestly.

Fit for prediction (reference from ARETE) with grouped cross-validation. Use errors-in-variables methods (Deming or orthogonal) to *describe* agreement, since the Vitruve has error too. Today's `diagnoseErrors` fits ARETE on Vitruve by ordinary least squares, which is fine for diagnosis but not for the calibration itself.

**Step 3: biomechanical improvements where the audit points.** The shoulder press wrist reads low at the bottom of the rep, the curl's arc radius is fixed, and the calf raise depends on camera height. The fix is better geometry, judged on the same held-out data. A coefficient isn't a fix here.

**Two things to never do:**
- Apply a correction to an exercise whose reference pairs measure a different quantity, like wrist against stack.
- Correct towards the Vitruve's own known biases.

The fix for the second is to fit the model in the speed range where the reference is validated. Check a subset against a stronger reference (a GymAware or T-Force LPT, or motion capture). Never calibrate peak velocity to the Vitruve: its peak velocity error is very high in published validation [S].

### 3.3 Why not just learn it end to end

With one exercise, a learnt model can't tell which part of its correction is "phones film at 30 fps" (transfers) from which part is "this exercise's wrist sits low at the bottom" (doesn't). The hierarchical model on top of a corrected algorithm keeps those apart by design. It also keeps the app's current principle intact: show causes, never apply silent fudge factors (calibration findings, "None is used by the app").

---

## 4. The dataset

### 4.1 What each video needs

| Item | Needed? | Why |
|---|---|---|
| Per-rep **mean concentric (or mean) velocity** | **Required** | The main target. Use the device's MV. Its MPV is a different quantity, kept separate. ARETE's MCV ≈ MV, not MPV |
| Per-rep **peak velocity** | Nice to have, **not for calibration** | The Vitruve's peak velocity is unreliable in published validation |
| Per-rep **ROM / displacement and duration** | **Required** | Without them, distance and timing errors can't be separated (`diagnoseErrors` split). The Vitruve shows ROM per rep |
| **Continuous velocity or position trace** | Strongly preferred, if the device can export it | Enables exact rep alignment, edge-rule comparison (U1) and checks for speed-dependent smoothing bias. Without it, alignment is by rep order and timing only |
| **Synchronised timestamps** | Required in some form | Device clock ↔ video time offset. Best: device timestamps per rep plus a sync event visible on video (tap or clap on the bar). Acceptable: rep order plus the gap pattern, aligned automatically (4.2) |
| Original video file, untouched | Required | Real frame times (variable rate), resolution, fps. No re-encodes or screen recordings |
| **Frame rate and timing** | From the file (ffprobe), per frame | U2/U3 |
| **Camera angle, height, distance** | Required as a label (even coarse: the yaw chips on calibrate.html) | To separate view error (E5/U6) from scale; to set the `viewCheck` cut-off with evidence |
| Device, lens (1×/0.5×), orientation | Required | Lens field of view affects the plate path; device affects timing and noise |
| **Athlete height** | Required for the body path | Scale (E1) |
| **Body proportions** (forearm, upper arm, shank, arm span) on a subset | Strongly preferred | The only way to separate segment-ratio error (E1) from movement-model error (E2) |
| **Equipment**: plate diameter, bar, handle, machine model, pulley ratio, **where the device is attached** | Required | Quantity matching (E3/E4); plate scale |
| **Load** | Required | Speed-band coverage; load–velocity sanity checks |
| **Athlete ID, session ID, date, location** (pseudonymised) | **Required** | Grouped splits; random effects; independence |
| Rep labels: full or partial, failed, and so on | Helpful | Pairing and quality gates |
| Consent and licence to use the footage for this purpose | **Required before ingestion** | Thousands of identifiable people. Videos stay off the cloud, as the project already does for test videos |

**Variety needed for generalisation:**
- many independent athletes;
- multiple sessions per athlete;
- a range of loads from light to near-maximal, which gives the velocity range;
- multiple phones, camera spots, distances and lighting conditions;
- several gyms.

### 4.2 Automatic processing at scale

1. **Manifest.** One row per video: file hash, IDs, metadata from 4.1, the device export file.
2. **Probe.** ffprobe per frame: real presentation times, rotation, variable-rate flag. Reject unreadable files, files with too few frames (calibration findings §6 shows how silent failures happen), and files outside the supported fps range.
3. **Analyse offline, the same code the app runs.** Run the camera page's file analysis headless (the dev server and the `test-*-browser` harnesses already do this). Use **true frame times** (fix U2 first). Freeze the outputs with the algorithm and profile version, exactly like `calibrationRaw.js`. Cache pose landmarks per video (as `test-videos/.poses`) so re-analysis after an algorithm change doesn't re-run the pose model.
4. **Align ARETE reps with device reps.** Treat it as sequence alignment (Needleman–Wunsch / DTW over rep onset times and durations, allowing insertions and deletions), seeded by the sync event if present. The cost is a time-offset term plus a duration and ROM mismatch. `matching.js` `suggestMatches` (fixed 0.35 s gap) is the starting point. One global offset per video is fitted first, then rep-level matching.
5. **Quality gates (automatic, each with a reason):**
   - **Video and rep problems:** too few frames, an fps gap at a rep's start or end, view score under the cut-off, stand-in share over 0.3, a rep partly lost.
   - **Count mismatch:** ARETE and the device count differ by more than one rep per set.
   - **Device problems:** ROM implausible for the exercise (the device lost the tether or included the descent), device duration implausible, duplicate reps.
   - **Outliers:** robust residual (MAD) outliers within a set, *flagged, not deleted*. Rejection rates are reported by cause (`vbtJoin.js` `rejectedStats`).
6. **Generate calibration rows.** One row per matched rep:
   - ARETE MCV, distance and duration on each path, plus the point-path speed;
   - device MV, ROM and duration;
   - all covariates;
   - IDs.

   Same shape as `reps.csv`, extended.
7. **Report.** Through the existing `diagnoseErrors` and `velocityStats`, run on training athletes only.

### 4.3 Is there enough independent variation?

That can't be judged from the video count, and this report doesn't guess. **The effective sample size is the number of athletes and sessions, not videos or reps.** Reps within a set and sets within a session are strongly correlated (Bland & Altman 2007), so "thousands of videos" from few people is weak evidence.

**What to measure first, from the manifest alone:**
- athletes, and sessions per athlete;
- the spread of camera spots, phones, fps and gyms;
- the velocity range covered.

Then check two things:
- **Precision:** the confidence intervals of the universal-level coefficients, from grouped resampling (bootstrap over athletes).
- **Stability:** coefficients refitted on halves split by athlete should agree within their intervals.

If the camera spot never varies, the dataset can't calibrate view effects, however large it is.

---

## 5. Scientific validation

### 5.1 Splits

- **Group by athlete; sessions nest inside athletes.** No athlete appears in more than one partition.
- **Training** fits algorithm choices and coefficients. **Validation** selects between candidates. **Test** is sealed and used once per release. The Validation Lab already seals its final-partition references.
- A second, **external test**: videos from a different gym or phone than training, to check domain shift.
- Choices are made only on training and validation (`diagnoseErrors` already notes: "the held-out sessions judge the result, never choose it").

### 5.2 Metrics (per exercise, path and device placement)

- **Accuracy and agreement:** bias, MAE, RMSE, and Bland–Altman 95% limits of agreement. Use the repeated-measures form (Bland & Altman 2007), because reps cluster within people.
- **Proportional versus constant error:** Deming slope and intercept.
- **Distance versus timing split:** from ROM.
- **By velocity band:** for example < 0.3, 0.3–0.5, 0.5–0.75, 0.75–1.0, > 1.0 m/s, aligned with where the reference is validated.
- **Before and after:** the same held-out reps, raw against corrected, with paired differences and intervals over athletes.
- **Acceptance:** predeclared margins (the project's `MAE_TARGET` 0.05 m/s and the dashboard's bias and interval rules) tested as **equivalence** (two one-sided tests), not as "no significant difference".

### 5.3 Repeatability

- **Same footage:** analysing the same file repeatedly must give identical numbers (`test-repeat-browser.mjs`: 7 analyses identical). Corrections must be deterministic functions of recorded inputs.
- **Same performance, different phones:** two phones filming one set give inter-camera agreement. This also measures view effects directly.
- **Test–retest:** typical error and ICC(2,1) across sessions (the plan already proposes `icc21` in `stats.js`).

### 5.4 Testing on exercises excluded from calibration

- **Leave one exercise out:** fit the universal and family levels without exercise X, predict X, compare with X's reference. This is the direct test of the claim that calibration transfers.
- **Leave one family out:** the harder test. It shows whether the universal level alone helps a new kind of movement.
- **Transfer counts as shown** only where held-out error improves on raw ARETE with intervals clear of zero, and no velocity band gets worse.

### 5.5 Regression protection

Every candidate change runs:
- `test:standard` and `test:velocity`;
- `stress-reps`, `rep-lifecycle`, `evaluate-trackers` and `tracker-repair`;
- `velocity-angles` (all lifts);
- the repeat test;
- `calibration:report` on every exercise with reference pairs.

Each exercise's held-out MAE is tracked per release, and **a change that improves one exercise but worsens another beyond its interval is rejected**. This extends the rule already used in this repo: rerun the evaluator, stress tests and browser test on every lift.

### 5.6 How much more data, and which exercises

**How much.** No credible fixed number exists, so collect sequentially:
- add athletes in blocks per exercise;
- stop when the held-out bias interval sits inside the margin, or clearly outside it;
- record the stopping rule before collecting.

What sets the amount: the spread of errors between people (estimated from the big dataset) and the margin. Adding athletes shrinks the interval much faster than adding reps from the same athletes. The dashboard's targets (150+ reps from 6+ sessions on 3+ days, no session over 20%) are reasonable internal minimums, not scientific requirements.

**Which exercises.** Pick exercises that cover distinct cells of path × measured point × plane × scale source × equipment mechanics, each with the Vitruve on what ARETE measures:

| Priority | Exercise | Covers | Device placement |
|---|---|---|---|
| 1 | **The other plate lift** (bench if the dataset is squat; squat if bench) | Plate path, different camera geometry and ROM | Bar |
| 2 | **Standing shoulder press** (barbell or dumbbell) | Body path, wrist, frontal plane, arm-length scale, travel axis | Bar or handle |
| 3 | **Curl** (standing dumbbell or cable) | Body path, angular (arc) model, sagittal plane, forearm scale | Dumbbell or handle |
| 4 | **Seated cable row or lat pulldown** | Body path, wrist, pull family, reach or hand height | **Handle** (not stack) |
| 5 | **Leg extension or leg curl** | Body path, ankle landmark, shank scale, lower body | Ankle strap / pad (or report reps-only if it can't be attached) |
| 6 | **A stack machine on the machine camera** | Machine path: tapped scale + patch tracker | Stack (same quantity the machine camera measures) |
| 7 | **Pull-up** | 2D torso-scaled whole-body path | Belt |

Seven exercises cover all three paths and every scale source. If the dataset's exercise already fills one row, drop that row. Film each at 2–3 loads and from the recommended spot plus one off-axis spot, so view effects are measured rather than assumed.

---

## 6. Direct answers

1. **Can thousands of videos from ONE exercise materially improve velocity accuracy across all our other trackers?**
   **Not across all, not by themselves.** They can improve the shared components (frame timing, rep-edge rule, smoothing, quality gates and uncertainty) for every tracker on the same path. Each tracker's remaining error, mostly from geometry, measured point and view, needs its own or its family's reference data [S for the error structure; E for the size of the gain].

2. **Which parts of the tracking system would benefit most?**
   - true frame timing in file analysis (U2);
   - the start and end rule for the lift, against the device (U1/R3);
   - smoothing bandwidth by speed (U4);
   - landmark-noise and view-aware uncertainty in `measurementQuality.js` (U5/E5);
   - the ingestion, matching and QA pipeline itself, which every future batch reuses.

   If the dataset is a plate lift, the whole plate path also benefits.

3. **Which exercises would benefit most and least?**
   - **Most:** exercises on the same path, with the same measured point, plane and scale source as the dataset exercise. If it's a plate lift: the other plate lifts. If it's a wrist-based press: other wrist-based presses and rows from the same view.
   - **Least:**
     - angular lifts with lever assumptions (curl arc radius, leg extension and curl);
     - the hip machines (knee gap ÷ hip width × 0.05);
     - the calf raise (its speed depends on camera height, up to about 56% in the simulator);
     - flyes (hand gap × 0.13, and the shoulders move);
     - cam machines where the reference sits on the stack (a different quantity);
     - front-on presses in palm mode (no metres at all).

4. **Could this dataset become the foundation of a universal velocity calibration engine for ARETE?**
   **Yes, as the foundation: the pipeline, the universal level of each path, and the population prior. Not as the whole engine.** The engine's value grows with each new family's data.

5. **How much additional exercise-specific data would we still need?**
   Some reference data for every family we want to claim, and a held-out validation set for every exercise where we show m/s as accurate. The amount comes from the sequential precision rule (5.6), not a fixed number. If leave-one-exercise-out tests show family-level transfer holds, later exercises in that family need only a validation set, not a calibration set [E].

6. **Would more videos of this exercise beat smaller datasets across different exercises?**
   Only if the new videos add new athletes, phones, camera spots, gyms or speed ranges. Otherwise **breadth wins**: the biggest open errors are between exercises (section 1.3), and repeating one exercise can't measure them.

7. **What limits us from matching a physical VBT device?**
   - A single camera can't see depth reliably, and the pose model's depth is squeezed.
   - A pose landmark is not the implement. The wrist isn't the handle, and the hip isn't the bar.
   - Scale comes from height × average segment ratios, not the person's own segments.
   - Phone frame rate and timing, motion blur and occlusion.
   - The reference itself: the Vitruve's error grows with speed and its peak velocity is unreliable (González-Galán 2024; Ruiz Alías 2024).
   - Exercises where the implement's motion isn't the body's (cams, pulleys).

   Reviews conclude that smartphone apps are currently less valid and reliable than established LPTs (Weakley et al. 2021; Puppyn & Brughelli 2026). Some barbell-tracking apps approach LPTs for barbell MCV (Renner et al. 2024). Those apps track the bar, which is our plate path, not the body landmarks most of our trackers use.

8. **How should the system be structured so every future batch improves ARETE efficiently?**
   - **One record format** for every batch (the calibration set record plus the manifest fields above), with the algorithm output frozen and versioned.
   - **Cached pose landmarks** per video, so algorithm changes re-run in minutes.
   - **Batch ingester** (probe → analyse → align → gate → rows), the same code for one set or ten thousand.
   - **Hierarchical model** refitted offline per release. Coefficients are a versioned file keyed by path, family and exercise, each with its interval.
   - **Release gate:** grouped held-out metrics, leave-one-exercise-out results, every regression suite, and a per-exercise "verified / estimate / reps only" status that the app shows. This extends `supported-conditions.md`.
   - **Shadow mode** first: store corrected speeds beside raw ones, without showing them, until the gate passes.
   - A dashboard per family showing which cells still lack evidence, so the next recording session targets them (`vbt-dashboard.html` already does this per exercise).

---

## 7. Prioritised roadmap

| Phase | Work | Output | Gate to the next phase |
|---|---|---|---|
| **0** | Dataset inventory: which exercise, fields present (4.1), athletes and sessions, camera spots, fps, velocity range, device placement, consent and licence | A one-page dataset profile | Enough independent variation for the universal level (4.3) |
| **1** | Fix known faults that would contaminate a fit: true frame times in file analysis (U2); keep wrist-against-stack pairs out of accuracy; leave reps failing the view check out of scoring | Code changes with tests | Repeat test identical; regression suites unchanged or better |
| **2** | Batch ingester + aligner + QA gates; cache poses | Calibration rows for the whole dataset | Spot check: aligned pairs correct on a hand-checked sample |
| **3** | Error decomposition on training athletes: distance against timing, edge rule against device, smoothing by speed band, view effects | Findings report (like the calibration findings) | Each proposed algorithm change identified with its expected effect |
| **4** | Algorithm improvements (A), each judged on validation athletes, then the sealed test | Versioned algorithm | Held-out error improves; no exercise with reference data gets worse |
| **5** | Universal-level residual model per path, in shadow mode | Coefficients + intervals, stored not shown | Leave-one-athlete-out stability |
| **6** | Targeted collection of the 5–7 exercises (5.6), 2–3 loads, recommended + one off-axis spot | Reference sets per family | Sequential precision rule met per exercise |
| **7** | Family and exercise levels; leave-one-exercise-out and leave-one-family-out tests | Evidence of transfer, or of its failure, per family | Equivalence within margins on held-out exercises |
| **8** | Release: per-exercise status in the app (verified / estimate / reps only); corrections switched on only where verified | User-facing accuracy, honestly labelled | Ongoing: every new batch → refit → gate |
| Side track | Biomechanics (F): person-specific segment lengths (optional measured arm and shin length at setup), shoulder press bottom position, curl radius, calf-raise camera height | Geometry improvements | Same held-out gate |

Phases 0–2 are worth doing whatever the dataset turns out to contain: they make every future batch cheap.

---

## Sources

**Codebase.** Paths and line numbers above, at commit `b398515`. Earlier findings:
- `docs/calibration-findings-2026-12-11.md`
- `docs/project-memory.md` (velocity sections, tracker repair 12 Dec)
- `docs/velocity-2-audit.md`
- `docs/supported-conditions.md`
- `docs/validation-360/`

**Research:**
- Weakley J. et al. (2021). The validity and reliability of commercially available resistance training monitoring devices: a systematic review. *Sports Medicine* 51:443–502. https://link.springer.com/10.1007/s40279-020-01382-w
- González-Galán et al. (2024). Validity and concordance of a linear position transducer (Vitruve) for measuring movement velocity during resistance training. *Sensors*. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11479257/
- Ruiz Alías et al. (2024). Validity and reliability of velocity and power measures provided by the Vitruve linear position transducer. *PLOS ONE*. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11500865/
- Justo-Álvarez et al. (2025). Validity of a new portable sensor to measure velocity-based resistance training. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11755614/
- Renner et al. (2024). Concurrent validity of novel smartphone-based apps monitoring barbell velocity in powerlifting exercises. *PLOS ONE*. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11575817/
- Validation of a commercially available mobile application for velocity-based resistance training (Metric VBT vs Vicon). *PeerJ* (2024). https://peerj.com/articles/17789
- A systematic review using a multi-layered criteria framework for assessing velocity monitoring devices (2025). https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12416690/
- Video-based system for automatic measurement of barbell velocity in back squat. https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7866505/
- Validity and reliability of a linear position transducer during the bench press (tether and offset effects). https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11728576/
- Sensors (2025): LPT cable angle against motion capture, citing Cormie's 10° → 1.54% estimate. https://mdpi.com/1424-8220/25/19/5987
- Dill S. et al. (2024). Accuracy evaluation of 3D pose estimation with MediaPipe Pose (viewing-angle dependence). *Sensors*. https://tuprints.ulb.tu-darmstadt.de/28980/1/sensors-24-07772-v2.pdf
- Comparison of MediaPipe, stereo and YOLOv8 Pose against OptiTrack (2025). *Frontiers in Sports and Active Living*. https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2025.1712332/full
- Single-camera BlazePose knee angles (JMIR Rehabilitation and Assistive Technology, preprint). https://preprints.jmir.org/preprint/102399
- Accuracy of anthropometric scaling: using stature to estimate body segment lengths. SAE 2020-01-0523. https://saemobilus.sae.org/papers/accuracy-anthropometric-scaling-using-stature-estimate-body-segment-lengths-2020-01-0523
- Bland J.M., Altman D.G. (2007). Agreement between methods of measurement with multiple observations per individual. *J Biopharm Stat* 17:571–582. https://pubmed.ncbi.nlm.nih.gov/17613642/

**Notes on the sources:**
- I read abstracts and key passages, not every full text.
- Vitruve findings differ between studies and references (T-Force against GymAware).
- None of these studies tests a body-landmark (markerless) velocity method like ARETE's body path against an LPT. That gap is itself a reason ARETE's body path needs its own validation.
