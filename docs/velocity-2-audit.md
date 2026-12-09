# Velocity 2.0: audit and stage 1–2 (9 December 2026)

Branch `velocity-2-registry`. Rollback point: tag `velocity-pre-registry-2026-12-09` (main before this work).
Spec: the VBT 2.0 brief plus [the exercise tracking registry](exercise-tracking-registry.md).

## What exists and is kept

| Part | Where | Verdict |
|---|---|---|
| Pose model | MediaPipe Tasks Vision **0.10.14** (pinned, jsDelivr) with `pose_landmarker_full` float16; Hand Landmarker loaded for palm mode | Keep. Lite and Heavy benchmarked on a laptop in stage 6 (not yet on phones). No new dependency needed. |
| Frame timing | `requestVideoFrameCallback` with media time (`frameClock.js`, `frameGrabber.js`), duplicate-timestamp guard | Keep |
| Lift trackers | `features/standard/services/liftTrackers.js`: 19 joint-action trackers, each naming its speed point (`end`), plane and view check | Keep; becomes the anatomical provider |
| Rep engine | `repEngine.js` (counter with hysteresis, One Euro filter, rep 1 sets the standard) | Keep |
| Bar speed (SBD) | `plateSession.js`, `vision/plate*.js`: plate found and followed in 3D, diameter from the user | Keep; this is the equipment provider |
| Machine stack | `machine-cam.html` + `patchTracker.js` (taps + known distance) | Keep; a separate measurement (stack speed) |
| Records and history | `record.js`, `workout.js`, Supabase sync, Validation Lab, `scripts/vbt-batch.mjs` | Keep |

## What the audit found

Run `npm run validation:exercise-coverage` for the live list. On the 138 logger exercises:

- **67 already measure the registry's point.** "Matches" is about the point only. Their m/s still comes from a joint angle × an average segment length (height-scaled), not from the point's tracked path, so it's an estimate until checked against the Vitruve.
- **14 measure a different point:**
  - pull-ups measure the hips; the registry says shoulders;
  - hack, pendulum and machine squats, and the leg press, measure hip-to-ankle travel; the registry says shoulders, or the footplate (ankles);
  - lateral raises measure the elbow; the registry says the wrists for hand-held weights;
  - seated calf raise uses the standing calf raise's "body rises" signal;
  - cable hip abduction and adduction measure the knee; the registry says the ankle cuff;
  - machine dip and Smith squat have the same kind of mismatch.
- **50 have no camera setup.** Examples: incline bench, RDL, stiff-leg deadlift, push-up, face pull, rear-delt fly, shrugs, the core work, wrists and neck.
- **6 isometric exercises** go to `isometric.html` (hold time and angle).
- **1 has no velocity:** Farmer's Carry.
- **Isometric curls:** `trackerModeFor` on its own matches isometric curls to the normal curl tracker. There is no live bug, because `workouts.html` sends isometrics to the isometric page first.
- **Exercise choice happens by name pattern.** Each exercise is matched to a camera setup by name patterns (`workout.js trackerModeFor`), with no central profile. Equipment variants (barbell or dumbbells, pads or grips) are never asked.
- **Plate size:** it defaults to 45 cm when the user doesn't enter one (`curl-lab.html`). Fixed in stage 6: the size is asked for and confirmed.
- **Records don't say what was measured.** Until this change, a saved set didn't record which body or equipment point it measured.

## Built in this stage

- **`features/velocity/data/trackingRegistry.js`:** 138 profiles built on 39 movement templates. Each profile has:
  - its mode, measurement point and MediaPipe landmark IDs;
  - supporting and reference points;
  - the phase angle, and whether that angle opens or closes while lifting (not "up the screen");
  - the quantity and unit, which side(s) are measured and how reps are counted;
  - which phase the set starts with, and the orientations it works in;
  - variants that must be chosen first.

  Squat, bench and deadlift barbell lifts (including RDL, stiff-leg, incline and Smith with visible plates) are measured at the plate, in vertical bar velocity.
- **`features/velocity/services/trackingProfile.js`:** loads a profile before recording.
  - It won't start until the variant and working side are chosen.
  - `measurePoint` reads exactly the profile's point, and reports it missing rather than swapping in another body part, the other side or a midpoint.
  - `observation()` stores pixels as pixels, never as metres.
- **`features/velocity/services/trackingCoverage.js`:** compares the registry with what the camera measures today. Every camera set record (`curl-lab.html`, `machine-cam.html`) now saves `trackingProfile`: the registry target, the point it actually measured, and whether they match. Calibration pairs can then be compared like with like.
- **`npm run validation:exercise-coverage`:** the coverage report. It exits 1 if any logger exercise has no profile.
- **Tests:** `features/velocity/__tests__/trackingRegistry.test.js` (10). Full suite 600/600, typecheck clean, velocity and machine browser tests pass.

Nothing in the measurement itself changed yet. Reps and speeds are exactly as before; only the labels are new.

## Stage 3: the camera follows the registry (branch `velocity-2-stage3`)

- **`features/velocity/services/cameraPlan.js`** decides, for each exercise and variant, which camera setup runs and which point it measures.
  - `speed` is true only when that point is the registry's point.
  - Otherwise the camera counts reps, gives no m/s (`speed=off`), and shows and saves the reason.
  - Custom names outside the registry keep the old name match.
- **Logger** (`workout.js prepareWorkoutTracking`, `workouts.html`):
  - The camera button and its setup now come from the plan.
  - An exercise with variants opens **`camera-setup.html`** first. It asks how you're doing it (barbell or dumbbells, pads or grips, which part moves) and remembers the answer per exercise (`arete_tracking_choices`). The camera page has a "Change how you do it" link.
  - The working side isn't asked: the lift session already tracks each side on its own.
- **The 14 exercises that measured another point:**
  - **Pull-up and assisted pull-up:** the shoulders (new `pullUpShoulders`: shoulder height in torso lengths).
  - **Hack squat, pendulum squat, shoulder-pad machine squat and Smith squat without plates:** the shoulders (new `hackSquatShoulders`). Reps still come from hip→ankle; speed comes from the shoulders' travel away from the feet.
  - **Hand-held, cable and grip lateral raises:** the wrist (new `lateralRaiseWrist`: raise angle × shoulder→wrist distance × arm length). Elbow-pad machines stay at the elbow.
  - **Leg press:** the same hip↔ankle reading, now labelled as the end that moves (footplate → ankle, seat → hips).
  - **Smith squat with plates:** the plate page.
  - **Machine dip:** handles → the triceps (wrist) setup; body moves → dip (shoulders).
  - **No camera setup until a tracker for the right movement exists,** each with its reason saved:
    - seated calf raise: the standing setup reads the whole body rising;
    - cable hip abduction and adduction: the hip machine setup reads both knees;
    - RDL and stiff-leg deadlift: the deadlift page starts from the floor.
- **Also routed now:** incline bench (barbell → plate, dumbbells → press) and the low-incline Smith press.
- **What each record saves:** every set saves its variant and measured point. If the plate is lost (bar speed falls back to the body) or speed is off, the set is kept but marked not accepted, so it never counts as that exercise's speed.
- **Coverage:** `npm run validation:exercise-coverage` now lists every exercise and variant (185 setups):
  - 104 have speed at the registry point;
  - 5 count reps only;
  - 67 have no camera yet;
  - 8 are holds (6 go to the isometric page; Plank and Side Plank have no camera yet);
  - 1 has no velocity.
- **Algorithm version:** the registry and camera plan files are now part of it.
- **Tests:**
  - `cameraPlan.test.js` (7) and `registryLifts.test.js` (5). The new trackers count the same reps as their originals; the hand's arc is longer than the elbow's; pull-up shoulders and hips agree within 10%.
  - The velocity browser test runs the three new setups, a speed-off Pec Deck, and the setup-page flow.
  - Full suite 621/621, typecheck, validation 4/4 + 1/1, velocity, machine and startup browser tests pass.

Still estimates: the new speeds use the same average body proportions as before. Nothing is checked against the Vitruve yet.

## Stage 4: point-path speed (`point-path-v1`)

- **`features/velocity/services/pointPath.js`** follows the registry's own point relative to an anchor on the body (shoulder for arm points, hip for leg points, feet or hands for whole-body lifts), in world landmarks, scaled by the torso (0.288 × height).
- Each rep saves `rep.point` (`mcv`, peak, path length, displacement, duration) beside the existing speed. It is a separate measurement version: nothing that was there before changed.
- A missing or low-visibility point gives `{ missing }`, never another point.

## Stage 5: phase cross-check (`phase-machine-v1`)

- **`features/velocity/services/phaseMachine.js`** reads the profile's phase angle in 3D (no screen direction) and turns it into progress with the registry's `concentricAngle` (closes or opens while lifting).
  - States: initialising, setup, ready, concentric, concentric-complete, eccentric, pause, partial, interrupted.
  - Eccentric-first (bench, squat) and concentric-first (curl, deadlift) starts both work; only completed concentrics count.
  - Linked limbs share one machine; independent and alternating limbs get one per side, and reps that overlap in time are one rep.
- It runs beside the rep counter and is saved with the set (`record.phaseCheck`: its count, whether it agrees). It never changes the count shown.
- Tests: `phaseMachine.test.js` (8): fast lowering and bounce, eccentric-first and immediate starts, partial and pause, loss mid-rep, orientation, alternating arms.

## Stage 6: physical accuracy (10 December 2026)

**Plate size (brief §9).**
- On a plate lift, `curl-lab.html` asks for the plate's outer diameter before it starts. One tap confirms 45 cm (full-size iron and bumper plates); any other size can be typed.
- The answer is remembered on the phone (`arete_plate_cm`). Start camera and Analyse a video wait until it's given; the demo doesn't.
- Each record saves `calibration.diameterConfirmed` and `calibration.status`: `confirmed`, or `assumed` for a set filmed without it, which drops its speeds to elevated uncertainty.
- It isn't asked when the camera plan measures a point other than the plate.
- The speed never silently switches to the wrist or shoulders: a lost plate still shows "Body · estimate (no plate seen)", and the record is marked not accepted.

**Scale and perspective, audited (stage 6e).**

| Measurement | Scale from | Perspective | Known gaps |
|---|---|---|---|
| Plate (squat, bench, deadlift, plated variants) | The plate's confirmed outer radius. The camera's focal length comes from a 63° field of view across the long side (the 0.5× lens's is derived from it) and is refined per set (`focalScale`). | 3D. The plate's facing comes from its ellipse, and vertical from the phone's motion sensors. Views up to 20° off axis pass, or more when the plate is held level and steady. | The field of view is a research default (Gyroflow profiles), not measured on each phone. The rim must be clear (`rimFit` 0.85 or more). |
| Body lifts with a height | Height × average segment shares (Drillis & Contini): arm 0.332, leg 0.491, torso 0.288, curl radius 0.2. | A 2D path, foreshortened when the movement turns from the camera. Each rep gets a view score; below 0.71 (about 45°) its speed is elevated. | A person's segments differ from the average by several percent. These speeds are estimates by design. |
| Point path (stage 4) | MediaPipe world landmarks, rescaled so the torso is 0.288 × height. | 3D from the model's own depth. | Model depth is noisy when filmed from the front. Unvalidated. |
| Machine camera (stack, sled, lever) | Two taps a known distance apart along the moving part. | Assumes the movement is parallel to the picture at the tapped depth. | The camera's angle to the stack, and taps at a different depth from the moving part. |
| No height, no plate | None. | – | Relative speed and velocity loss only. m/s is `unsupported`. |

**Camera geometry on plate sets.** Each plate set now saves what the plate tracker worked out about the camera in `calibration.camera`:
- the lens and its assumed field of view;
- how far the focal length was refined;
- how far off the plate's axis the phone stood;
- the bar's tilt and spread;
- how clear the rim was, and the share of the set where the plate was lost.

With these, stage 8 can trace a scale error back to the camera.

**Signal processing** was benchmarked in the rep lifecycle work. The 0.15 s running median goes before the One Euro filter, and was checked on the stress test and the real clips (project memory, "Rep lifecycle"). The pose models are benchmarked below.

**Frame timing (brief §13).**
- **Already in place:**
  - frames are timed at capture (camera) or by media time (files) through `requestVideoFrameCallback`;
  - `frameClock` refuses repeats and out-of-order frames;
  - the pose model only ever gets increasing timestamps.
- **New, `live/frameStats.js`:** for each set it measures:
  - frames analysed per second;
  - frames dropped (gaps over 1.5× the median) and frames refused;
  - the longest gap, and the interval CV;
  - the pose model's time (median and p95);
  - the lag from capture to analysis (median and p95).
- **Where it goes:**
  - saved as `record.timing`, with the pose model and whether it ran on GPU or CPU;
  - shown live in `?diag`;
  - used by the quality check.
- **Bounded:**
  - 15 minutes of frame times kept; lag samples capped;
  - no queue: a frame that arrives while the last one is being analysed is skipped by the browser, and that skip shows up in the dropped count.

**Measurement quality (brief §24), `measurementQuality.js`.**
- **Classes:** reliable, elevated uncertainty, rejected or unsupported. Every reason is kept, the most serious first.
- **Limits:** set out in [supported-conditions.md](supported-conditions.md).
- **Where it's saved:**
  - per rep as `rep.measurementQuality`, and per set as `record.measurementQuality`;
  - Validation Lab packages carry each rep's reason as `rejection_reason`, and the set's quality in `calibration.measurementQuality`.
- **Speed only.** Rep counting is judged separately: a counted rep can have a rejected speed, and the value is never replaced.
- **Separate from `quality.accepted`** (whether a set may feed personal calibration) **and `calibration.validated`** (false until a reference device agrees).
- **"Reliable" means the measurement ran as designed. It is not accuracy.**

**Pose models.** `curl-lab ?model=lite|heavy` (full by default) picks the model, saved in `record.timing.model`. `scripts/extract-poses.mjs --model` and `scripts/evaluate-trackers.mjs --poses` benchmark them on the test clips.

The benchmark below ran on a laptop in headless Chrome, on 6 test clips with 43 real reps between them. Rep counting uses the trackers as tuned for the full model:

| Model | Reps found | Counted as full reps | Extra reps (counted) | Model time per frame, Lat pulldown | Model time per frame, Hack squat |
|---|---|---|---|---|---|
| Lite | 39/43 | 36/43 | 7 (4) | 40.0 ms (p95 47.2) | 151.9 ms (p95 160.3) |
| **Full (default)** | 40/43 | **38/43** | 2 (1) | 43.3 ms (p95 48.4) | 155.1 ms (p95 161.7) |
| Heavy | 36/43 | 31/43 | 1 (0) | 55.8 ms (p95 73.4) | 166.8 ms (p95 173.6) |

- **Clips:** Curl 1, Dips, Chest fly 2, Lat pulldown, Hack squat and Leg Extension.
- **Timing:** two clips, each model run alone.
- **Verdict:** full stays the default. Lite adds extra reps (the curl and the fly) for about 3 ms less a frame. Heavy finds fewer reps, judging more of them short, and costs about 12 ms more.
- **Two cautions:**
  - the trackers were tuned on full-model landmarks, which favours full;
  - on this laptop a per-clip overhead (the frame upload: about 40 ms on one clip, about 150 ms on the other, whatever the model) outweighs the model's own time.
- **Phone numbers:** the phone's real times come from `?model=…&diag` and from `record.timing` in each set.

## Stage 7: diagnostics and validation tooling

**Overlay (brief §25), `curl-lab ?diag`, `diagOverlay.js`.**
- **Colours:** green is the measured point, blue the points that recognise the movement, orange the body's reference points, red anything missing (visibility under 0.55).
- **Built points** (shin contact, shoulder or hip midpoint) are drawn where they are measured, not at their source joints.
- **Plate lifts:** the plate's centre and its last 3 s path, green while the speed comes from it and red when it's lost.
- **`&traj=1`:** adds the measured point's raw path (thin white) and filtered path (thick green).
- **Which profile:** the camera plan's, else the registry's by exercise name, else the lift tracker's own end (labelled "lift default").

**Panel.** It now covers every exercise, not just lift sessions:
- exercise, ID, profile, mode and tracking;
- target, side, phase, the measure now, reps and the standard;
- scale, calibration status and speed now;
- fps, model and its time, lag, longest gap, refused frames;
- confidence in the measured point, and the last thing not used, with its reason.

Lift sessions keep their lifecycle lines. Lifters never see the panel: it needs `?diag`.

**Lab package.** It now also carries:
- the pose model and processor (`device`);
- the set's frame timing (`camera.timing`);
- the plate-size status and set quality (`calibration`);
- each rep's quality and rejection reason.

**Data access, checked 10 December 2026.**
- `npm run validation:status` signs in and pulls the lab tables: 0 sessions, 0 reference readings, 0 of 6,720 planned paired reps.
- `npm run test:validation` passes 4/4 + 1/1.
- Replay: `npm run validation:replay -- --mode landmark|video|trace` replays from saved landmarks (observation), from the full video re-tracked, or from the plate trace.

**Tests:**
- unit tests: `measurementQuality.test.js` (9), `frameStats.test.js` (5), `diagOverlay.test.js` (6);
- the velocity browser test now asserts, on every one of its 36 setups:
  - each set's timing, quality classes and reasons;
  - the panel's lines and the overlay's colours (curl at the wrist, squat at the plate);
  - the plate-size gate.

## Stage 8: calibration against the Vitruve (tooling only: no recordings yet)

**Built.**
- **`diagnoseErrors` (vbtJoin.js)** tells apart three kinds of systematic error:
  - **proportional:** the slope of Arete against the Vitruve is off 1, which is a scale problem;
  - **constant:** an offset at every speed, which points to where reps start and end;
  - **overall bias:** the fit can't attribute it, usually because the speeds span too narrow a range.

  It also does two more things:
  - splits the error into distance and timing when both devices give ROM;
  - ranks factors by how much of the error's spread each explains (η²): camera angle, distance, height, side, lens, calibration, quality class, model, fps band and speed band.
- **Tests:** they recover planted errors:
  - an 8% scale error is found as proportional;
  - a −0.04 m/s offset is found as constant;
  - +3% over a narrow range is found as bias;
  - a side-on +10% is attributed to camera angle, which explains over 80% of the spread.
- **`scripts/vbt-batch.mjs` REPORT.md** gains "Systematic errors (tuning sessions only)", and its top finding leads the fix list.
- **`reps.csv`** gains the `quality`, `fps` and `model` columns.
- **`npm run validation:conditions`** writes [supported-conditions.md](supported-conditions.md) from the registry, the camera plans and the quality limits. All 185 setups are unverified.

**Calibration procedure, once recordings exist.**
1. **Record.** Validation Lab sessions per exercise and camera spot (the tracker plan: 6 spots × 5 sets). Plate lifts at 60 fps with the plate size confirmed. Vitruve readings per rep.
2. **Sync.** `npm run validation:sync`, then check coverage with `validation:status`.
3. **Compare.**
   - `validation:analyse` per exercise and per method, plate and anatomical reported separately: MAE, RMSE, bias, limits of agreement, rep precision and recall, coverage.
   - `node scripts/vbt-batch.mjs` for the tracker website's sets.
4. **Diagnose on tuning sessions only.** Read the "Systematic errors" section:
   - proportional points to plate size, field of view or height proportions;
   - a constant offset points to the rep start/end rule (the rule table);
   - a ranked factor points to the camera spot, lens or fps.
5. **Change only what step 4 justifies,** one parameter at a time, with `validation:tune` on tuning sessions.
6. **Re-test every previous recording:**
   - `validation:regression`;
   - `scripts/rep-lifecycle.mjs`, `scripts/stress-reps.mjs` and `scripts/evaluate-trackers.mjs`;
   - the browser tests.
7. **Judge on held-out sessions** (`validation:final` for the frozen set). Never tune on them.
8. **Update the supported conditions.** A condition stops being unverified only when its held-out MAE is 0.05 m/s or less over at least 30 pairs.

Steps 1–8 can't run until recordings exist. No accuracy is claimed for any exercise.

## Blockers
- **No recordings yet:** no paired Vitruve recordings exist (the lab has 0 sessions as of 10 December 2026), so there's no accuracy baseline.
- **Phone benchmarks:** the pose-model numbers (stage 6) come from a laptop. `?model=lite|heavy` with `?diag` shows fps and model time live on the phone, and every set saves them (`record.timing`).
- **Camera field of view:** a 63° default, not measured on each phone. Calibrating per phone (for example by filming a known object) isn't built.
- **Plate detector:** there's no licensed or trained general plate detector. The plate tracker relies on the plate being found near the bar while the lifter is still, and that stays until data says otherwise.

## Rollback
`git checkout main`. Or, after a merge, `git revert` the merge commit. Or `git reset --hard velocity-pre-registry-2026-12-09` on a local copy.
