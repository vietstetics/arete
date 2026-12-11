# ARETE 360° velocity validation report

Generated 2026-12-11T13:17:31.131Z by `npm run validation:360`. Do not edit by hand.

## Summary

- **There is no physical velocity validation yet.** Every real-world velocity claim, for every exercise and camera position, is NOT TESTED. ARETE needs held-out recordings against a reference that measures the same quantity.
- **Most PASS results here are software-only.** They come from a made-up lifter, a model of the pose model's errors and exact plate outlines, all run through the production lift session and plate path. They show what the tracking logic does from each camera position. They do not show what the pose model or the rim finder does on real video.
- **Real video evidence covers rep counting and side only.** There are 30 cached clips of one person with by-eye rep times. Camera positions were drafted from free-text notes and have not been checked. They have no velocity reference.
- **Physical reference data is 7 Vitruve calibration set(s).** Some of them compare a body landmark with a Vitruve on the weight stack, which are different quantities, so they are reported apart and never counted as accuracy.
- **Software determinism:** identical output on a repeated run. **Plate unit tests:** ℹ tests 32, ℹ pass 32, ℹ fail 0 (exit 0).

Status key, in the order identification, reps, velocity, repeatability: ✓ PASS · ✗ FAIL · – UNSUPPORTED (the product declares it, or refuses that view) · ? NOT TESTED (no evidence, or not enough).

## Reproduce

```
npm run validation:360            # full grid, about 10 to 20 minutes on 12 cores
npm run validation:360 -- --quick  # 2 trackers, small grid (checks the runner)
```

| Item | Value |
| --- | --- |
| Git | 8c06950fbfc5637731b7f36bc3d336261f049d6c (uncommitted changes present) |
| Node / platform | v24.22.3 · win32 x64 |
| Config | v1.0.0 · sha c84ae8d5afd333f4 |
| Registry | 1.0.0 |
| Run time | 2125 s |
| Grid | yaws 0/45/90/135/180/225/270/315° plus boundary offsets · pitch -15/0/25° · 1.5/2.6/4 m · 3 seeds · pose-depth model 0.4 |
| Harness hashes | velocity-angles.mjs 763edb29a150a3b6, stress-reps.mjs ca243d23a48b0e3d, evaluate-trackers.mjs 8aea7bcbcac56409, sim.mjs f2a5ef2fd54d90e2, plate.mjs 88fba646aa2d288d, run.mjs b48c08e4b82dbcdd, report.mjs eceeb124298106e0, liftSession.js 9903da467cd9987c, liftTrackers.js 73bbd6e55189ac99, plate3d.js 2fd6556ff0f363b3, plateSession.js b5394fe8f79f0fcd |

Yaw is measured around the lifter: 0° = the phone in front of them, 90° = their left side, 180° = behind, 270° = their right side. Pitch is the phone above (+) or below (−) the middle of the body.

## Acceptance criteria (predeclared in config.json)

| Outcome | Criterion |
| --- | --- |
| Target identification | target landmark seen in ≥ 99% of rep frames; no wrong-side reps |
| Rep detection | precision ≥ 98% and recall ≥ 98% (sim: rep top within the true rep ±0.3 s; real: within 1.2 s of the by-eye top) |
| Velocity | MAE ≤ 0.05 m/s, \|bias\| ≤ 0.03 m/s, ≥ 95% of valid reps within 0.10 m/s, ≥ 95% of reps with a valid speed |
| Repeatability | deterministic; set-to-set SD ≤ 0.05 m/s (software); typical error and ICC(2,1) for physical trials |
| Enough evidence | real-video ≥ 50 labelled reps; physical ≥ 50 held-out, quantity-matched pairs; otherwise NOT TESTED |

In the software simulation the velocity truth is the **same pipeline reading the same set with perfect 3D from the side**. It tests whether the speed changes with camera position. It does not validate the speed model itself, for example whether elbow angle × 0.2 × height equals the real wrist speed.

## Exercise inventory (185 setups)

speed 104 · reps-only 5 · no-camera 67 · isometric 8 · unsupported 1

<details><summary>Every setup with a speed or rep plan: quantity, target, side rule and assumptions</summary>

| Exercise | Status | Tracker | Physical quantity | Side rule | How the speed is formed (assumption) |
| --- | --- | --- | --- | --- | --- |
| Bench Press | speed | plate | Bar vertical velocity at the plate centre (m/s) | The plate nearer the phone | plate outline → 3D centre (plate diameter for scale) |
| Incline Bench · Barbell | speed | plate | Bar vertical velocity at the plate centre (m/s) | The plate nearer the phone | plate outline → 3D centre (plate diameter for scale) |
| Incline Bench · Dumbbells | speed | press | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Flat Machine Chest Press | speed | press | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Incline Machine Press | speed | press | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Decline Machine Press | speed | press | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Converging Chest Press | speed | press | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Low-Incline Smith Press · Plates visible | speed | plate | Bar vertical velocity at the plate centre (m/s) | The plate nearer the phone | plate outline → 3D centre (plate diameter for scale) |
| Low-Incline Smith Press · No plates in view | speed | press | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Cable Fly | speed | fly | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.13 × height (wrist; plane frontal) |
| Dumbbell Fly | speed | fly | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.13 × height (wrist; plane frontal) |
| Pec Deck · Hand grips | speed | fly | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.13 × height (wrist; plane frontal) |
| Pec Deck · Elbow / forearm pads | reps-only | fly | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.13 × height (wrist; plane frontal) |
| Dip | speed | dip | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.186 × height (shoulder; plane sagittal) |
| Assisted Dip | speed | dip | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.186 × height (shoulder; plane sagittal) |
| Chest-Biased Assisted Dip | speed | dip | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.186 × height (shoulder; plane sagittal) |
| Assisted Pull-Up | speed | pullUpShoulders | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.288 × height (shoulders; plane vertical) |
| Pull-Up | speed | pullUpShoulders | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.288 × height (shoulders; plane vertical) |
| Barbell Row | speed | row | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Cable Row · One handle (V-bar / bar) | speed | row | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Cable Row · Separate handles | speed | row | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Chest-Supported Upper-Back Row | speed | row | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Wide Chest-Supported Row | speed | row | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| High Row | speed | row | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Machine Row | speed | row | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| One-Arm Lat-Focused Row | speed | row | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| T-Bar Row · One rigid handle | speed | row | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| T-Bar Row · Separate handles | speed | row | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Lat Pulldown · Straight bar | speed | pulldown | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Lat Pulldown · Separate handles | speed | pulldown | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Medium-Grip Lat Pulldown · Straight bar | speed | pulldown | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Medium-Grip Lat Pulldown · Separate handles | speed | pulldown | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Neutral-Grip Lat Pulldown · One neutral handle | speed | pulldown | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Neutral-Grip Lat Pulldown · Separate handles | speed | pulldown | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Single-Arm Cable Lat Pulldown | speed | pulldown | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Full-ROM Machine Shoulder Press | speed | shoulderPress | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Machine Shoulder Press | speed | shoulderPress | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Overhead Press · Barbell | speed | shoulderPress | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Overhead Press · Dumbbells | speed | shoulderPress | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Top-Half Shoulder Press | speed | shoulderPress | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.186 × height (wrist; plane frontal) |
| Cable Lateral Raise · Both arms | speed | lateralRaiseWrist | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | travel in body lengths × 0.332 × height (wrist; plane frontal) |
| Cable Lateral Raise · One arm | speed | lateralRaiseWrist | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | travel in body lengths × 0.332 × height (wrist; plane frontal) |
| Dumbbell Lateral Raise | speed | lateralRaiseWrist | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | travel in body lengths × 0.332 × height (wrist; plane frontal) |
| Lateral Raise · Hand-held weight | speed | lateralRaiseWrist | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | travel in body lengths × 0.332 × height (wrist; plane frontal) |
| Lateral Raise · Elbow-pad machine | speed | lateralRaise | Elbow path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.186 × height (elbow; plane frontal) |
| Machine Lateral Raise · Elbow / forearm pads | speed | lateralRaise | Elbow path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.186 × height (elbow; plane frontal) |
| Machine Lateral Raise · Hand grips | speed | lateralRaiseWrist | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | travel in body lengths × 0.332 × height (wrist; plane frontal) |
| Barbell Curl | speed | curl | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Bayesian Cable Curl | speed | curl | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Hammer Curl | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Machine Biceps Curl | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Machine Preacher Curl | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Preacher Curl · Bar | speed | curl | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Preacher Curl · Dumbbell(s) | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Preacher Hammer Curl · Both arms | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Preacher Hammer Curl · One arm | speed | curl | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Recline Cable Curl · Both arms | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Recline Cable Curl · One arm | speed | curl | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Recline Curl · Dumbbells | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Recline Curl · Rigid bar | speed | curl | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Recline Dumbbell Curl | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Reverse Curl · Barbell | speed | curl | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Reverse Curl · Dumbbells | speed | curl | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Supinated Cable Curl · Rigid bar | speed | curl | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Supinated Cable Curl · One handle | speed | curl | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Cable Skull Crusher | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Cable Triceps Pushdown | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Close-Grip Machine Press | speed | press | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.332 × height (wrist; plane sagittal) |
| Machine Dip · Handles move | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Machine Dip · Body moves | speed | dip | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.186 × height (shoulder; plane sagittal) |
| Machine Overhead Triceps Extension | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Machine Triceps Extension · Hand-driven | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Machine Triceps Extension · Forearm pads | reps-only | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Overhead Cable Triceps Extension | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Single-Arm Cross-Body Triceps Extension | speed | triceps | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Single-Arm Overhead Triceps Extension | speed | triceps | Wrist path speed along its measured direction (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Skull Crusher · Barbell | speed | triceps | Wrist path speed along its measured direction (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Skull Crusher · Dumbbells | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Tricep Pushdown | speed | triceps | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.2 × height (wrist; plane sagittal) |
| Belt Squat | speed | hackSquat | Hip travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.491 × height (hips; plane sagittal) |
| Hack Squat | speed | hackSquatShoulders | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.491 × height (shoulders; plane sagittal) |
| Leg Extension | speed | legExtension | Ankle path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Reclined Leg Extension | speed | legExtension | Ankle path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Leg Press · Footplate moves | speed | hackSquat | Ankle path speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.491 × height (hips; plane sagittal) |
| Leg Press · Seat moves | speed | hackSquat | Hip travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.491 × height (hips; plane sagittal) |
| Machine Squat · Shoulder pads | speed | hackSquatShoulders | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.491 × height (shoulders; plane sagittal) |
| Machine Squat · Belt or seat | speed | hackSquat | Hip travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.491 × height (hips; plane sagittal) |
| Pendulum Squat | speed | hackSquatShoulders | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.491 × height (shoulders; plane sagittal) |
| Smith Machine Squat · Plates visible | speed | plate | Bar vertical velocity at the plate centre (m/s) | The plate nearer the phone | plate outline → 3D centre (plate diameter for scale) |
| Smith Machine Squat · No plates in view | speed | hackSquatShoulders | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | travel in body lengths × 0.491 × height (shoulders; plane sagittal) |
| Squat · Barbell | speed | plate | Bar vertical velocity at the plate centre (m/s) | The plate nearer the phone | plate outline → 3D centre (plate diameter for scale) |
| Squat · Bodyweight | speed | hackSquat | Hip travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.491 × height (hips; plane sagittal) |
| Squat · Dumbbell / kettlebell | reps-only | hackSquat | Hip travel speed (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.491 × height (hips; plane sagittal) |
| 45-Degree Back Extension | speed | backExtension | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.288 × height (shoulders; plane sagittal) |
| Back Extension | speed | backExtension | Mid-shoulder travel speed (m/s) | Both sides as one (their mean) | joint angle (rad) × 0.288 × height (shoulders; plane sagittal) |
| Deadlift · Barbell | speed | plate | Bar vertical velocity at the plate centre (m/s) | The plate nearer the phone | plate outline → 3D centre (plate diameter for scale) |
| Deadlift · Dumbbells | speed | plate | Wrist path speed along its measured direction (m/s) | Each side followed on its own; a rep per side | plate outline → 3D centre (plate diameter for scale) |
| Kneeling Leg Curl | speed | legCurl | Ankle path speed (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Leg Curl | speed | legCurl | Ankle path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Prone Leg Curl | speed | legCurl | Ankle path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Seated Leg Curl | speed | legCurl | Ankle path speed (m/s) | Each side followed on its own; a rep per side | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Standing Leg Curl | speed | legCurl | Ankle path speed (m/s) | One side, chosen by the lifter (or the side seen best) | joint angle (rad) × 0.246 × height (ankle; plane sagittal) |
| Hip Abduction Machine | speed | hipAbduction | Knee path speed (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.05 × height (knee; plane frontal) |
| Hip Adduction Machine | speed | hipAdduction | Knee path speed (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.05 × height (knee; plane frontal) |
| Hip Thrust | speed | hipThrust | Hip travel speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.288 × height (hips; plane sagittal) |
| Calf Raise · Heel rise | speed | calfRaise | Heel rise speed (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.288 × height (heel; plane vertical) |
| Calf Raise · Shoulder-loaded (resistance proxy) | reps-only | calfRaise | Heel rise speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.288 × height (heel; plane vertical) |
| Standing Calf Raise · Heel rise | speed | calfRaise | Heel rise speed (m/s) | Each side followed on its own; a rep per side | position in % of a body length × 0.288 × height (heel; plane vertical) |
| Standing Calf Raise · Shoulder-loaded (resistance proxy) | reps-only | calfRaise | Heel rise speed (m/s) | Both sides as one (their mean) | position in % of a body length × 0.288 × height (heel; plane vertical) |

</details>

<details><summary>Setups without camera speed (UNSUPPORTED or NOT TESTED by design)</summary>

| Exercise | Status | Why |
| --- | --- | --- |
| Push-Up | no-camera | No camera setup for this exercise yet |
| Cable Pullover | no-camera | No camera setup for this exercise yet |
| Machine Pullover · Upper-arm pads | no-camera | No camera setup for this exercise yet |
| Machine Pullover · Hand-driven lever | no-camera | No camera setup for this exercise yet |
| Cable Front Raise · Both arms | no-camera | No camera setup for this exercise yet |
| Cable Front Raise · One arm | no-camera | No camera setup for this exercise yet |
| Front Raise · Dumbbells | no-camera | No camera setup for this exercise yet |
| Front Raise · One plate or bar | no-camera | No camera setup for this exercise yet |
| Upright Row · Barbell | no-camera | No camera setup for this exercise yet |
| Upright Row · Dumbbells | no-camera | No camera setup for this exercise yet |
| Cable Rear-Delt Fly | no-camera | No camera setup for this exercise yet |
| Rear Delt Fly · Hand-held weight | no-camera | No camera setup for this exercise yet |
| Rear Delt Fly · Elbow pads | no-camera | No camera setup for this exercise yet |
| Reverse Pec Deck · Hand grips | no-camera | No camera setup for this exercise yet |
| Reverse Pec Deck · Elbow / forearm pads | no-camera | No camera setup for this exercise yet |
| Face Pull | no-camera | No camera setup for this exercise yet |
| Machine External Rotation | no-camera | No camera setup for this exercise yet |
| Machine Internal Rotation | no-camera | No camera setup for this exercise yet |
| JM Press · Barbell | no-camera | No camera setup for this exercise yet |
| JM Press · Dumbbells | no-camera | No camera setup for this exercise yet |
| Bulgarian Split Squat | no-camera | No camera setup for this exercise yet |
| Lunge | no-camera | No camera setup for this exercise yet |
| Sumo Squat · Body movement | no-camera | No camera setup for this exercise yet |
| Sumo Squat · Hand-held weight | no-camera | No camera setup for this exercise yet |
| Glute-Ham Raise | no-camera | No camera setup for this exercise yet |
| Good Morning | no-camera | No camera setup for this exercise yet |
| Machine Deadlift | no-camera | No camera setup for this exercise yet |
| Nordic Curl | no-camera | No camera setup for this exercise yet |
| Romanian Deadlift · Barbell | no-camera | No top-down deadlift setup yet (the deadlift page starts from the floor) |
| Romanian Deadlift · Dumbbells | no-camera | No top-down deadlift setup yet (the deadlift page starts from the floor) |
| Stiff-Leg Deadlift · Barbell | no-camera | No top-down deadlift setup yet (the deadlift page starts from the floor) |
| Stiff-Leg Deadlift · Dumbbells | no-camera | No top-down deadlift setup yet (the deadlift page starts from the floor) |
| Cable Adduction · Hip adduction (ankle cuff) | no-camera | No one-leg cable setup yet (the hip machine setup reads both knees) |
| Cable Adduction · Shoulder adduction (handle) | no-camera | No one-leg cable setup yet (the hip machine setup reads both knees) |
| Cable Hip Abduction | no-camera | No one-leg cable setup yet (the hip machine setup reads both knees) |
| Machine Hip Extension · Foot / lower-leg pad | no-camera | No camera setup for this exercise yet |
| Machine Hip Extension · Thigh pad | no-camera | No camera setup for this exercise yet |
| Machine Hip Extension · Pelvis-driven | no-camera | No camera setup for this exercise yet |
| Machine Hip Flexion · Thigh pad | no-camera | No camera setup for this exercise yet |
| Machine Hip Flexion · Ankle contact | no-camera | No camera setup for this exercise yet |
| Reverse Hyperextension | no-camera | No camera setup for this exercise yet |
| Leg-Press Calf Raise | no-camera | No camera setup for this exercise yet |
| Seated Calf Raise · Thigh pad (pad-motion proxy) | no-camera | No seated calf raise setup yet (the standing one reads the whole body rising) |
| Seated Calf Raise · Heel rise | no-camera | No seated calf raise setup yet (the standing one reads the whole body rising) |
| Tibialis Raise | no-camera | No camera setup for this exercise yet |
| Machine Shrug · Shoulder elevation | no-camera | No camera setup for this exercise yet |
| Machine Shrug · Handle proxy | no-camera | No camera setup for this exercise yet |
| Shrug · Shoulder elevation | no-camera | No camera setup for this exercise yet |
| Shrug · Hand-held proxy | no-camera | No camera setup for this exercise yet |
| Cable Crunch | no-camera | No camera setup for this exercise yet |
| Crunch | no-camera | No camera setup for this exercise yet |
| Hanging Knee Raise | no-camera | No camera setup for this exercise yet |
| Hanging Leg Raise | no-camera | No camera setup for this exercise yet |
| Machine Abdominal Crunch | no-camera | No camera setup for this exercise yet |
| Pallof Press | no-camera | No camera setup for this exercise yet |
| Reverse Crunch | no-camera | No camera setup for this exercise yet |
| Rotary Torso · Torso moves | no-camera | No camera setup for this exercise yet |
| Rotary Torso · Pelvis moves | no-camera | No camera setup for this exercise yet |
| Russian Twist | no-camera | No camera setup for this exercise yet |
| Plank | isometric | A hold: time and joint angle, no velocity |
| Side Plank | isometric | A hold: time and joint angle, no velocity |
| Cable Wrist Curl | no-camera | No camera setup for this exercise yet |
| Cable Wrist Extension | no-camera | No camera setup for this exercise yet |
| Finger Curl | no-camera | No camera setup for this exercise yet |
| Wrist Curl | no-camera | No camera setup for this exercise yet |
| Wrist Extension | no-camera | No camera setup for this exercise yet |
| Wrist Pronation | no-camera | No camera setup for this exercise yet |
| Wrist Supination | no-camera | No camera setup for this exercise yet |
| Neck Machine | no-camera | No camera setup for this exercise yet |
| Isometric Curl | isometric | A hold: time and joint angle, no velocity |
| Isometric Mid-Thigh Pull | isometric | A hold: time and joint angle, no velocity |
| Isometric Pin Press | isometric | A hold: time and joint angle, no velocity |
| Isometric Pin Squat | isometric | A hold: time and joint angle, no velocity |
| Isometric Split Squat | isometric | A hold: time and joint angle, no velocity |
| Isometric Towel Curl | isometric | A hold: time and joint angle, no velocity |
| Farmer's Carry | unsupported | No velocity for this exercise |

</details>

## Coverage matrix: software simulation, by tracker and yaw

Each cell reads identification, reps, velocity, repeatability, taken as the worst over every pitch and distance at that yaw. A tracker's row stands for every setup that uses it (listed). The full per-setup matrix, boundary yaws included, is in `matrix.csv`.

| Tracker (setups) | 0° | 45° | 90° | 135° | 180° | 225° | 270° | 315° |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| backExtension (2) | ✓✓–– | ✓✓–– | ✓✓✗✓ | ✓✓–– | ✓✓–– | ✓✓–– | ✓✓✗✓ | ✓✓–– |
| calfRaise (4) | ✓✗✗✓ | ✓✓✗✓ | ✗✗✗✓ | ✓✗✗✓ | ✓✓✗✓ | ✓✓✗✓ | ✗✓✗✓ | ✓✗✗✓ |
| curl (18) | ✓✓–– | ✓✓–– | ✓✓✗✓ | ✓✓✗– | ✗✗✗– | ✓✓✗– | ✓✓✗✓ | ✓✓–– |
| dip (4) | ?✗✗– | ✓✓–– | ✓✓✗✓ | ✓✓✗– | ✓✓–– | ✓✓–– | ✓✓✗✓ | ✓✓–– |
| fly (4) | ✓✓✗✓ | ✓✓✗✓ | ?✗✗– | ?✗✗✓ | ✓✓✗✓ | ?✗✗✓ | ✗✗✗– | ✓✓✗✓ |
| hackSquat (6) | ✓✓–– | ✓✓–– | ✓✓✓✓ | ✓✓✗– | ?✗✗– | ✓✓–– | ✓✓✓✓ | ✓✓–– |
| hackSquatShoulders (4) | ✓✓✗– | ✓✓–– | ✓✓✗✓ | ✓✓✗– | ?✗✗– | ✓✓–– | ✓✓✗✓ | ✓✓–– |
| hipAbduction (1) | ✓✓✗✓ | ✓✓✗✓ | ?✗✗– | ?✗✗✓ | ?✗✗✓ | ✗✗✗✓ | ?✗✗– | ✓✓✗✓ |
| hipAdduction (1) | ✓✓✗✓ | ✓✓✗✓ | ✗✗✗– | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ✗✗✗✓ | ✓✓✗✓ |
| hipThrust (1) | ✓✓–– | ✓✓–– | ✓✓✓✓ | ✓✓✗– | ?✗✗– | ✓✓✗– | ✓✓✓✓ | ✓✓–– |
| lateralRaise (2) | ✓✓✓✓ | ✓✓✗✓ | ✓✓–– | ✓✓✗✓ | ✓✓✓✓ | ✓✓✗✗ | ✓✓–– | ✓✓✗✓ |
| lateralRaiseWrist (5) | ✓✓✗✓ | ✓✓✗✓ | ✓✓–– | ✓✓✗✓ | ✓✓✗✓ | ✓✓✗✓ | ✓✓–– | ✓✓✗✓ |
| legCurl (5) | ✓✓–– | ✓✓–– | ✗✓✗✓ | ✗✓✗– | ?✗✗– | ✗✓✗– | ✗✓✗✓ | ✓✓–– |
| legExtension (2) | ✓✓–– | ✓✓–– | ✗✓✗✓ | ✗✓✗– | ?✗✗– | ✗✓–– | ✗✓✗✓ | ✓✓–– |
| plate (7) | ?––– | ?✓✓✓ | ?✓✓✓ | ?✓✓✓ | ?––– | ?✓✓✓ | ?✓✓✓ | ?✓✓✓ |
| press (7) | ?✗✗? | ?✗✗? | ✓✓✗✓ | ?✗✗? | ?✗✗? | ✗✗✗? | ✓✓✗✓ | ?✗✗? |
| pullUpShoulders (2) | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ |
| pulldown (7) | ✓✓✗✓ | ✓✓✗✓ | ✓✓–– | ✓✓✗✓ | ✓✓✗✓ | ✓✓✗✓ | ✓✓–– | ✓✓✗✓ |
| row (10) | ?✗✗? | ?✗✗? | ✓✓✓✓ | ?✗✗? | ?✗✗✓ | ✗✗✗? | ✓✓✓✓ | ?✗✗? |
| shoulderPress (5) | ✓✓✗✓ | ✓✓✗✓ | ✓✗–– | ✓✓✗✗ | ✓✓✗✓ | ✓✓✗✓ | ✓✗–– | ✓✓✗✓ |
| triceps (12) | ✓✓–– | ✓✓–– | ✓✓✗✓ | ✓✓✗– | ✓✓–– | ✓✓✗– | ✓✓✗✓ | ✓✓–– |

### Around the supported-view boundary

These are the finer yaws added where each tracker's plane leaves the view the product supports. Velocity status by yaw (✓ PASS, – flagged or refused, ✗ FAIL):

- **backExtension**: 0°– 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°– 150°– 180°– 210°– 225°– 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–
- **calfRaise**: 0°✗ 45°✗ 90°✗ 135°✗ 180°✗ 225°✗ 270°✗ 315°✗
- **curl**: 0°– 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°✗ 150°– 180°✗ 210°– 225°✗ 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–
- **dip**: 0°✗ 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°✗ 150°– 180°– 210°– 225°– 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–
- **fly**: 0°✗ 15°✗ 30°✗ 45°✗ 60°– 90°✗ 120°✗ 135°✗ 150°✗ 165°✗ 180°✗ 195°✗ 210°✗ 225°✗ 240°✗ 270°✗ 300°– 315°✗ 330°✗ 345°✗
- **hackSquat**: 0°– 30°– 45°– 60°✗ 75°✓ 90°✓ 105°✓ 120°✗ 135°✗ 150°– 180°✗ 210°– 225°– 240°✗ 255°✓ 270°✓ 285°✓ 300°✗ 315°– 330°–
- **hackSquatShoulders**: 0°✗ 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°✗ 150°– 180°✗ 210°– 225°– 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–
- **hipAbduction**: 0°✗ 15°✗ 30°✗ 45°✗ 60°✗ 90°✗ 120°✗ 135°✗ 150°✗ 165°✗ 180°✗ 195°✗ 210°✗ 225°✗ 240°✗ 270°✗ 300°✗ 315°✗ 330°✗ 345°✗
- **hipAdduction**: 0°✗ 15°✗ 30°✗ 45°✗ 60°✗ 90°✗ 120°✗ 135°✗ 150°✗ 165°✗ 180°✗ 195°✗ 210°✗ 225°✗ 240°✗ 270°✗ 300°✗ 315°✗ 330°✗ 345°✗
- **hipThrust**: 0°– 30°– 45°– 60°✗ 75°✓ 90°✓ 105°✗ 120°✗ 135°✗ 150°– 180°✗ 210°– 225°✗ 240°✗ 255°✓ 270°✓ 285°✓ 300°✗ 315°– 330°–
- **lateralRaise**: 0°✓ 15°✓ 30°✗ 45°✗ 60°– 90°– 120°– 135°✗ 150°✗ 165°✓ 180°✓ 195°✗ 210°✗ 225°✗ 240°– 270°– 300°– 315°✗ 330°✗ 345°✓
- **lateralRaiseWrist**: 0°✗ 15°✗ 30°✗ 45°✗ 60°– 90°– 120°– 135°✗ 150°✗ 165°✗ 180°✗ 195°✗ 210°✗ 225°✗ 240°– 270°– 300°– 315°✗ 330°✗ 345°✗
- **legCurl**: 0°– 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°✗ 150°– 180°✗ 210°– 225°✗ 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–
- **legExtension**: 0°– 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°✗ 150°– 180°✗ 210°– 225°– 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–
- **plate**: 0°– 30°✓ 45°✓ 60°✓ 75°✓ 90°✓ 105°✓ 120°✓ 135°✓ 150°✓ 180°– 210°✓ 225°✓ 240°✓ 255°✓ 270°✓ 285°✓ 300°✓ 315°✓ 330°✓
- **press**: 0°✗ 30°✗ 45°✗ 60°✓ 75°✗ 90°✗ 105°✗ 120°✓ 135°✗ 150°✗ 180°✗ 210°✗ 225°✗ 240°✓ 255°✓ 270°✗ 285°✗ 300°✗ 315°✗ 330°✗
- **pullUpShoulders**: 0°✗ 45°✗ 90°✗ 135°✗ 180°✗ 225°✗ 270°✗ 315°✗
- **pulldown**: 0°✗ 15°✗ 30°✗ 45°✗ 60°– 90°– 120°– 135°✗ 150°✗ 165°✗ 180°✗ 195°✗ 210°✗ 225°✗ 240°– 270°– 300°– 315°✗ 330°✗ 345°✗
- **row**: 0°✗ 30°✗ 45°✗ 60°✗ 75°✗ 90°✓ 105°✓ 120°✓ 135°✗ 150°✗ 180°✗ 210°✗ 225°✗ 240°✗ 255°✓ 270°✓ 285°✗ 300°✗ 315°✗ 330°✗
- **shoulderPress**: 0°✗ 15°✗ 30°✗ 45°✗ 60°– 90°– 120°– 135°✗ 150°✗ 165°✗ 180°✗ 195°✗ 210°✗ 225°✗ 240°– 270°– 300°– 315°✗ 330°✗ 345°✗
- **triceps**: 0°– 30°– 45°– 60°✗ 75°✗ 90°✗ 105°✗ 120°✗ 135°✗ 150°– 180°– 210°– 225°✗ 240°✗ 255°✗ 270°✗ 285°✗ 300°✗ 315°– 330°–

### Secondary conditions (8 main yaws, pitch 0°, 2.6 m)

| Tracker | landscape | mirror | fps60 | drop10 | fps15 |
| --- | --- | --- | --- | --- | --- |
| backExtension | ✓✓✗– | ✓✓✗– | ✓✓–– | ✓✓✗– | ✓✓✗– |
| calfRaise | ✗✓✗✓ | ✗✓✗✓ | ✗✓✗✓ | ✗✓✗✓ | ✗✗✗✓ |
| curl | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗– |
| dip | ✓✓–– | ✓✓–– | ✓✓–– | ✓✓✗– | ✓✓–– |
| fly | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– |
| hackSquat | ✓✗–– | ✓✗–– | ✓✗–– | ✓✗–– | ✓✗✗– |
| hackSquatShoulders | ✓✗✗– | ✓✗✗– | ✓✗✗– | ✓✗–– | ✓✗✗– |
| hipAbduction | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ |
| hipAdduction | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ |
| hipThrust | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– |
| lateralRaise | ✓✓✗– | ✓✓✗– | ✓✓–– | ✓✓✗– | ✓✓✗– |
| lateralRaiseWrist | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗– |
| legCurl | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– |
| legExtension | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– | ?✗✗– |
| press | ?✗✗? | ?✗✗? | ?✗✗? | ?✗✗? | ?✗✗? |
| pullUpShoulders | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ | ?✗✗✓ |
| pulldown | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗✗ |
| row | ?✗✗? | ?✗✗? | ?✗✗? | ?✗✗? | ?✗✗? |
| shoulderPress | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗– | ✓✓✗✗ |
| triceps | ✓✓✗– | ✓✓✗– | ✓✗✗– | ✓✓✗– | ✓✓✗– |

Each cell is the worst over the 8 yaws. Velocity is "–" wherever the view check flags the spot, as in the base grid.

## Rep counting under trouble (software stress)

20 trackers × 32 scenarios × 3 seeds. Failing combinations (14):

| Tracker | Who | Scenario | Runs right | Finished reps counted | Extra | Doubled | Part-reps counted | Wrong side |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| calfRaise | B | noisy | 1/3 | 17/18 | 2 | 0 | 0 | 0 |
| calfRaise | B | slowEcc | 0/3 | 18/18 | 2 | 2 | 0 | 0 |
| calfRaise | B | midPause | 2/3 | 17/18 | 0 | 1 | 0 | 0 |
| calfRaise | B | tenReps | 2/3 | 30/30 | 0 | 1 | 0 | 0 |
| calfRaise | B | fatigue | 2/3 | 18/18 | 0 | 0 | 2 | 0 |
| curl | alt | farHidden | 0/3 | 9/18 | 0 | 0 | 0 | 0 |
| curl | L | swaps | 3/3 | 18/18 | 0 | 0 | 0 | 1 |
| fly | B | farHidden | 0/3 | 0/18 | 0 | 0 | 0 | 0 |
| hipAbduction | B | farHidden | 0/3 | 0/18 | 0 | 0 | 0 | 0 |
| hipAdduction | B | farHidden | 0/3 | 0/18 | 0 | 0 | 0 | 0 |
| hipAdduction | B | fps15 | 2/3 | 17/18 | 1 | 0 | 0 | 0 |
| press | B | front | 0/3 | 0/18 | 0 | 0 | 0 | 0 |
| row | B | front | 0/3 | 0/18 | 0 | 0 | 0 | 0 |
| triceps | L | swaps | 3/3 | 18/18 | 0 | 0 | 0 | 2 |

Repro: `node scripts/stress-reps.mjs <tracker> --scen=<scenario>`, or `DBG=<tracker>/<who>/<scenario>/<seed>` for rep events.

## Real video (rep detection and side only)

These are one person's clips, as cached landmarks replayed through the production lift session. They test that tracking follows real gym footage. They never set norms or defaults for other users. Camera positions come from `test-videos/.poses/views.json (drafted from truth notes; unverified unless source "checked")`.

| Tracker | Yaw (folded) | Reps found | Precision (95% CI) | Recall (95% CI) | Side | Rep status | Reason |
| --- | --- | --- | --- | --- | --- | --- | --- |
| press | 0 | 2 | 1.000 (0.342–1) | 1.000 (0.342–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 2/2 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| fly | 0 | 10 | 0.900 (0.596–0.982) | 0.900 (0.596–0.982) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 9/10 reps found, 1 extra, over 2 clip(s) (needs 50+ labelled reps) |
| fly | unannotated | 5 | 0.833 (0.436–0.97) | 1.000 (0.566–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 5/5 reps found, 1 extra, over 1 clip(s) (needs 50+ labelled reps) |
| dip | 90 | 10 | 0.909 (0.623–0.984) | 1.000 (0.722–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 10/10 reps found, 1 extra, over 1 clip(s) (needs 50+ labelled reps) |
| dip | unannotated | 11 | 1.000 (0.741–1) | 1.000 (0.741–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 11/11 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| row | 90 | 11 | 1.000 (0.701–1) | 0.818 (0.523–0.949) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 9/11 reps found, 0 extra, over 2 clip(s) (needs 50+ labelled reps) |
| pulldown | unannotated | 6 | 1.000 (0.566–1) | 0.833 (0.436–0.97) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 5/6 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| shoulderPress | 0 | 3 | 1.000 (0.438–1) | 1.000 (0.438–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 3/3 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| shoulderPress | unannotated | 3 | 1.000 (0.438–1) | 1.000 (0.438–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 3/3 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| lateralRaise | unannotated | 6 | 1.000 (0.61–1) | 1.000 (0.61–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 6/6 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| curl | 90 | 21 | 1.000 (0.839–1) | 0.952 (0.773–0.992) | ? insufficient: 7 side-checked reps, none wrong | ? NOT TESTED | insufficient: 20/21 reps found, 0 extra, over 3 clip(s) (needs 50+ labelled reps) |
| triceps | unannotated | 17 | 0.938 (0.717–0.989) | 0.882 (0.657–0.967) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 15/17 reps found, 1 extra, over 4 clip(s) (needs 50+ labelled reps) |
| triceps | 0 | 3 | 1.000 (0.438–1) | 1.000 (0.438–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 3/3 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| hackSquat | 0 | 6 | 1.000 (0.61–1) | 1.000 (0.61–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 6/6 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| legExtension | 90 | 10 | 0.889 (0.565–0.98) | 0.800 (0.49–0.943) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 8/10 reps found, 1 extra, over 2 clip(s) (needs 50+ labelled reps) |
| backExtension | 45 | 8 | 1.000 (0.646–1) | 0.875 (0.529–0.978) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 7/8 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| legCurl | 30 | 5 | 1.000 (0.566–1) | 1.000 (0.566–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 5/5 reps found, 0 extra, over 1 clip(s) (needs 50+ labelled reps) |
| hipAbduction | 45 | 5 | 0.800 (0.376–0.964) | 0.800 (0.376–0.964) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 4/5 reps found, 1 extra, over 1 clip(s) (needs 50+ labelled reps) |
| hipThrust | 45 | 7 | 0.700 (0.397–0.892) | 1.000 (0.646–1) | ? no near/far side annotated for these clips | ? NOT TESTED | insufficient: 7/7 reps found, 3 extra, over 1 clip(s) (needs 50+ labelled reps) |

## Physical reference data

| Set | Exercise | ARETE measures | Vitruve on | Pulley | Pairs | Bias (m/s) | MAE (m/s) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CAL-1211-6 | Lat Pulldown | wrist | stack | 2:1 | 8 | -0.136 | 0.136 | different quantity: not accuracy |
| CAL-1211-7 | Lat Pulldown | wrist | stack | 2:1 | 4 | -0.098 | 0.098 | different quantity: not accuracy |
| CAL-1211-9 | Lat Pulldown | wrist | stack | 2:1 | 6 | -0.086 | 0.086 | different quantity: not accuracy |
| CAL-1211-11 | Machine Shoulder Press | wrist | handle | 1:1 | 10 | 0.298 | 0.298 | different quantity: not accuracy |
| CAL-1211-13 | Tricep Pushdown | wrist | stack | 2:1 | 3 | 0.315 | 0.326 | different quantity: not accuracy |
| CAL-1211-17 | Pec Deck | wrist | stack | 1:1 | 7 | 0.553 | 0.553 | different quantity: not accuracy |
| CAL-1211-18 | Pec Deck | wrist | stack | 1:1 | 6 | 0.353 | 0.353 | different quantity: not accuracy |

Not one of these sets is held out, and none records the camera position. Pairs between a body landmark and a Vitruve on the weight stack show how two different quantities relate. They are not ARETE's error.

## Does the view check predict error? (software)

- Over every simulated spot, 31269 rep speeds were shown as valid and 20445 were flagged as estimates by `viewCheck`.
- **Wrongly accepted:** 2154 valid-looking reps were off by more than 0.10 m/s.
- **Wrongly rejected:** 5079 flagged reps were actually within 0.05 m/s.
- On real video this check is untested. Real-video rows above carry no velocity reference.

## Prioritized failures (reproducible)

These are ranked by yaws × setups affected. Failures inside a view the product supports matter most, since a flagged view shows "–" instead.

| # | Tracker | Outcome | Condition | Yaws | Setups | Example | Repro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | row | reps | base | 0 30 45 135 150 180 210 225 315 330 | 10 | 7/15 reps found, 0 extra (worst: pitch -15°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 2 | row | vel | base | 0 30 45 135 150 180 210 225 315 330 | 10 | 0% of reps with a valid speed (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 3 | press | vel | base | 0 30 45 75 90 135 150 180 210 225 300 315 330 | 7 | 0% of reps with a valid speed (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs press --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 4 | curl | vel | base | 60 90 240 255 270 | 18 | MAE 0.080 m/s; bias -0.080 m/s; 4 rep(s) off by >0.10 m/s yet not flagged (worst: pitch 25°, 1.5 m) | `node scripts/velocity-angles.mjs curl --all --yaws=60 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 5 | triceps | ident | base | 60 75 105 255 285 300 | 12 | target landmark hidden in 6% of rep frames (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs triceps --all --yaws=60 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 6 | press | reps | base | 0 30 45 135 150 180 210 225 315 330 | 7 | 6/15 reps found, 0 extra (worst: pitch -15°, 2.6 m) | `node scripts/velocity-angles.mjs press --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 7 | triceps | vel | base | 90 105 120 240 255 300 | 11 | MAE 0.067 m/s; bias -0.063 m/s; 2 rep(s) off by >0.10 m/s yet not flagged (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs triceps --all --yaws=90 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 8 | lateralRaiseWrist | vel | base | 0 15 30 45 135 165 180 195 210 225 315 330 345 | 5 | 93% of reps with a valid speed (worst: pitch -15°, 4 m) | `node scripts/velocity-angles.mjs lateralRaiseWrist --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 9 | curl | vel | base | 75 285 300 | 18 | 2 rep(s) off by >0.10 m/s yet not flagged (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs curl --all --yaws=75 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 10 | row | vel | base | 60 75 240 285 300 | 10 | bias -0.035 m/s (worst: pitch 25°, 1.5 m) | `node scripts/velocity-angles.mjs row --all --yaws=60 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 11 | fly | reps | base | 90 120 135 150 165 195 210 225 240 270 | 4 | 4/15 reps found, 0 extra (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs fly --all --yaws=90 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 12 | legCurl | ident | base | 90 105 120 135 225 240 255 270 | 5 | target landmark hidden in 14% of rep frames (worst: pitch 25°, 1.5 m) | `node scripts/velocity-angles.mjs legCurl --all --yaws=90 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 13 | dip | vel | base | 0 60 75 90 105 120 255 270 285 | 4 | 0% of reps with a valid speed (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs dip --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 14 | curl | vel | drop10 | 90 270 | 18 | MAE 0.072 m/s; bias -0.053 m/s; 3 rep(s) off by >0.10 m/s yet not flagged (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs curl --all --yaws=90 --depth=0.4 --pitches=0 --drop=0.1` |
| 15 | pulldown | vel | base | 45 135 150 225 315 | 7 | MAE 0.097 m/s; bias +0.088 m/s; 8 rep(s) off by >0.10 m/s yet not flagged (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=45 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 16 | triceps | vel | base | 60 75 285 | 11 | 1 rep(s) off by >0.10 m/s yet not flagged (worst: pitch 0°, 1.5 m) | `node scripts/velocity-angles.mjs triceps --all --yaws=60 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 17 | fly | vel | base | 90 120 135 150 165 195 210 225 240 270 | 3 | 0% of reps with a valid speed (worst: pitch 0°, 4 m) | `node scripts/velocity-angles.mjs fly --all --yaws=90 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 18 | pulldown | ident | base | 60 120 240 300 | 7 | target landmark hidden in 14% of rep frames (worst: pitch -15°, 2.6 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=60 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 19 | pulldown | vel | landscape | 45 135 225 315 | 7 | MAE 0.083 m/s; bias +0.078 m/s; 3 rep(s) off by >0.10 m/s yet not flagged (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=45 --depth=0.4 --pitches=0 --landscape` |
| 20 | pulldown | vel | mirror | 45 135 225 315 | 7 | MAE 0.103 m/s; bias +0.103 m/s; 5 rep(s) off by >0.10 m/s yet not flagged (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=45 --depth=0.4 --pitches=0 --mirror` |
| 21 | pulldown | vel | fps60 | 45 135 225 315 | 7 | MAE 0.085 m/s; bias +0.085 m/s; 3 rep(s) off by >0.10 m/s yet not flagged (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=45 --depth=0.4 --pitches=0 --fps=60` |
| 22 | fly | vel | base | 0 15 30 45 180 315 330 345 | 3 | no valid speed (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs fly --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 23 | hackSquatShoulders | vel | base | 0 90 105 180 255 285 | 4 | 0% of reps with a valid speed (worst: pitch -15°, 2.6 m) | `node scripts/velocity-angles.mjs hackSquatShoulders --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 24 | triceps | vel | base | 135 225 | 11 | 7% of reps with a valid speed (worst: pitch 0°, 4 m) | `node scripts/velocity-angles.mjs triceps --all --yaws=135 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 25 | press | vel | base | 105 270 285 | 7 | bias -0.036 m/s (worst: pitch 25°, 1.5 m) | `node scripts/velocity-angles.mjs press --all --yaws=105 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 26 | press | vel | fps60 | 0 90 180 | 7 | 0% of reps with a valid speed (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs press --all --yaws=0 --depth=0.4 --pitches=0 --fps=60` |
| 27 | pulldown | vel | base | 0 165 345 | 7 | bias -0.036 m/s; 1 rep(s) off by >0.10 m/s yet not flagged (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=0 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 28 | pulldown | vel | base | 15 195 210 | 7 | 2 rep(s) off by >0.10 m/s yet not flagged (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs pulldown --all --yaws=15 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 29 | row | ident | base | 210 225 | 10 | target landmark hidden in 100% of rep frames (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs row --all --yaws=210 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |
| 30 | row | reps | landscape | 0 180 | 10 | 13/15 reps found, 0 extra (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --landscape` |
| 31 | row | vel | landscape | 0 180 | 10 | 0% of reps with a valid speed (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --landscape` |
| 32 | row | reps | mirror | 0 180 | 10 | 13/15 reps found, 0 extra (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --mirror` |
| 33 | row | vel | mirror | 0 180 | 10 | 0% of reps with a valid speed (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --mirror` |
| 34 | row | reps | fps60 | 0 180 | 10 | 9/15 reps found, 0 extra (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --fps=60` |
| 35 | row | vel | fps60 | 0 180 | 10 | 0% of reps with a valid speed (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --fps=60` |
| 36 | row | reps | drop10 | 0 180 | 10 | 12/15 reps found, 0 extra (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --drop=0.1` |
| 37 | row | vel | drop10 | 0 180 | 10 | 0% of reps with a valid speed (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --drop=0.1` |
| 38 | row | reps | fps15 | 0 180 | 10 | 13/15 reps found, 0 extra (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --fps=15` |
| 39 | row | vel | fps15 | 0 180 | 10 | 0% of reps with a valid speed (worst: pitch 0°, 2.6 m) | `node scripts/velocity-angles.mjs row --all --yaws=0 --depth=0.4 --pitches=0 --fps=15` |
| 40 | shoulderPress | vel | base | 15 135 225 330 | 5 | MAE 0.054 m/s; bias -0.054 m/s; 1 rep(s) off by >0.10 m/s yet not flagged (worst: pitch -15°, 1.5 m) | `node scripts/velocity-angles.mjs shoulderPress --all --yaws=15 --depth=0.4 --pitches=-15,0,25 --dists=1.5,2.6,4` |

## Recommended camera positions (software evidence only)

These are the yaws where every outcome passed at every pitch and distance in the simulation. Treat them as hypotheses for filming. They are not proven.

| Tracker | All ✓ (base grid) | Velocity ✓ only |
| --- | --- | --- |
| backExtension | none | none |
| calfRaise | none | none |
| curl | none | none |
| dip | none | none |
| fly | none | none |
| hackSquat | 75° 90° 105° 255° 270° 285° | 75° 90° 105° 255° 270° 285° |
| hackSquatShoulders | none | none |
| hipAbduction | none | none |
| hipAdduction | none | none |
| hipThrust | 75° 90° 255° 270° 285° | 75° 90° 255° 270° 285° |
| lateralRaise | 0° 15° 165° 180° 345° | 0° 15° 165° 180° 345° |
| lateralRaiseWrist | none | none |
| legCurl | none | none |
| legExtension | none | none |
| plate | none | 30° 45° 60° 75° 90° 105° 120° 135° 150° 210° 225° 240° 255° 270° 285° 300° 315° 330° |
| press | 60° 120° 240° 255° | 60° 120° 240° 255° |
| pullUpShoulders | none | none |
| pulldown | none | none |
| row | 90° 105° 120° 255° 270° | 90° 105° 120° 255° 270° |
| shoulderPress | none | none |
| triceps | none | none |

## Known limitations and proposed fixes (not applied)

- **Speed accuracy pools wrist speed with stack speed.** It counts body-landmark against Vitruve-on-stack pairs toward the 300-rep target (since commit 4805da7). The spec says a nominal 1:1 pulley does not make wrist path speed equal stack speed. **Proposed fix:** count only quantity-matched pairs, or validate the wrist-to-stack mapping separately on held-out machines.
- **The simulation shares the tracker's assumptions.** The lifter is made up: one body build, a smooth 1 s lift, and an occlusion model of the torso and limbs only. Equipment occlusion, clothing, lighting, blur, camera motion and multiple people are not modelled in the angle grid. Stress tests cover a bystander, swaps and dropouts for rep counting only.
- **The plate sweep uses exact outlines with rim-fit noise.** It does not test rim finding at steep angles, where the ellipse is thin, or the lifter or rack hiding the plate. Refusal edge-on is the only negative control.
- **Real-clip camera positions come from free-text notes.** Their yaw is folded to 0–180° because the side is unknown. Correct `views.json` by watching each clip, and set its source to "checked".
- **Live body sets depend on the first rep.** In `buildLiveSetRecord` (features/velocity/services/record.js), if the set's standard rep, the first counted rep, has no complete speed, every rep in the set is saved with velocity "unclear" ("Original reference measurement unavailable"). That matches real calibration sets CAL-1211-3 and CAL-1211-4, where every rep was unclear. The failure is unavailable output, not false numbers. **Proposed fix:** measure each rep on its own, and use the reference rep only for relative velocity loss.
- **First-rep ROM.** The stress scenarios include slow or explosive first reps, a set started at the top and part-reps (see the table above). Whether later reps are forced into the first rep's ROM has not been tested against independently measured ROM.

## Data needed to finish empirical validation

1. **Simultaneous multi-phone recordings.** Film each claimed exercise with 3–4 phones at once, at 0/45/90/135° (and their mirrors where the movement is one-sided), at level height and 2–3 m. That isolates the effect of viewpoint on the same reps.
2. **A reference that measures the same quantity.** Use a Vitruve or LPT on the bar for plate lifts. For a stack machine, use it on the stack, and only to validate a stack-equivalent output. For wrist or limb arcs, use calibrated multi-view video or optical motion capture.
3. **Independent annotation.** Rep events, target visibility and side need someone other than the person reviewing ARETE's output to label them.
4. **Provenance on every set.** Record yaw, height, distance, orientation, device and fps. The calibrate page records these now.
5. **A proposed pilot.** Run 5 participants × 2 sessions × 3 sets of 5 reps for each exercise and view condition, with participants split between development and held-out. This is a pilot, not a certification sample.

## Release recommendation

Do not claim validated camera velocity for any exercise or camera position yet. What the evidence supports today is limited:
- the tracking logic is viewpoint-stable inside the views it accepts, and it flags or refuses views outside them (software only);
- rep counting works on the real clips listed (one person).
Physical accuracy claims wait for held-out, quantity-matched reference data per exercise and view, judged against the criteria above.
