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

## Next stages

**3. Measurement providers**
- Route the camera through `profileFor` instead of `trackerModeFor`.
- Ask for the variant and side before recording.
- Move the 14 different-point exercises to their registry point: a new `end`, or a point-path tracker (`measurePoint`) for velocity.

**4. Engine adapter**
- Feed `observation()` trajectories (point path, real timestamps) into `barMetrics`.
- Keep the joint angle for phases only.
- Store old and new results as separate measurement versions.

**5. Movement recognition**
- Phase from `phaseAngle` + `concentricAngle`.
- Eccentric-first and concentric-first starts.
- Per-side counters for independent and alternating limbs.
- Regression tests:
  - a fast eccentric must not add a rep;
  - an immediate start must count rep 1;
  - an alternating curl must count each side.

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
