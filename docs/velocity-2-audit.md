# Velocity 2.0: audit and stage 1–2 (9 December 2026)

Branch `velocity-2-registry`. Rollback point: tag `velocity-pre-registry-2026-12-09` (main before this work).
Spec: the VBT 2.0 brief plus [the exercise tracking registry](exercise-tracking-registry.md).

## What exists and is kept

| Part | Where | Verdict |
|---|---|---|
| Pose model | MediaPipe Tasks Vision **0.10.14** (pinned, jsDelivr) with `pose_landmarker_full` float16; Hand Landmarker loaded for palm mode | Keep. Lite/Heavy not yet benchmarked on phones. No new dependency needed. |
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
- **Plate size:** it defaults to 45 cm when the user doesn't enter one (`curl-lab.html`).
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

## Next stages

**6. Physical accuracy**
- Plate-size prompt instead of the 45 cm default.
- Physical reference calibration.
- Benchmark the Lite, Full and Heavy pose models on the phone.

**7. Diagnostics**
- Developer overlay: green for the measurement point, blue for supporting points, orange for reference points, red for missing (`curl-lab ?diag` is the starting point).

**8. Calibration against the Vitruve**
- Needs real recordings. There are none yet, so no accuracy is claimed for any exercise (all `validation: 'unverified'`).

## Blockers
- **No recordings yet:** no paired Vitruve recordings exist (the Validation Lab and tracker are empty as of today), so there's no accuracy baseline.
- **Phone benchmarks:** these need your phone.
- **Plate detector:** there's no licensed or trained general plate detector. The current plate tracker relies on the user tapping or framing the plate, and that stays until data says otherwise.

## Rollback
`git checkout main`. Or, after a merge, `git revert` the merge commit. Or `git reset --hard velocity-pre-registry-2026-12-09` on a local copy.
