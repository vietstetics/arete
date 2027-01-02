# Live velocity prototype 2

Open **Velocity → Live velocity · Prototype 2** or use the same link on a workout exercise. The original camera routes and the Prototype 1 restore tag remain available.

## Using the camera

1. Choose an exercise and confirm height. Start the camera, allow it to load the Heavy model, then wait for the start cue. Use a fixed phone and keep the complete motion in frame. Motion access is optional and helps detect camera rotation.
2. For a barbell, film square to the plate and tap the top and bottom edges of a stationary plate of known diameter. For a selectorized machine, choose **Weight stack**, then tap a distinctive mark on the resting selector. An optional measured distance to a second point above it gives a scale in the plane of the stack. Keep the phone level.
3. For body tracking, use the indicated view. The model estimates 33 landmarks for one person per processed frame. The display uses visible joints and projected angles. Height and a compatible saved body scan or segment proportions give a fixed pixel scale for the set. A wrist, hip, or half the separation change of two knees measures a different movement from a cable or plate peg.
4. The first completed concentric establishes range and reports its own distance and mean speed when measurable. The ring compares the latest speed to the fastest valid speed so far. The table also shows lift and return times. Use **Remove last rep** before ending if racking was counted.
5. **End set** saves the entry to Velocity and links a valid workout destination. Experimental measurements are excluded from prediction calibration and cross-session performance comparisons. A counted rep with an unclear speed has no invented zero or prior speed. A timed hold displays visible time only.

The app uses camera timestamps and a bounded set of recent observations. A reversal or settled position confirms the rep. Stack tracking uses a short confirmation delay to avoid jumping between similar pins. Frames can be skipped on slow hardware. The live page has no upload or post-set video analysis. Local recordings are used only by the development scripts below.

## Using 0.5×

Select **0.5× Wide** before starting the camera. Check which lens opened and keep the working joint or plate near the centre throughout the rep. Confirm your height for body tracking. For a weight stack, a ruler measured on the stack avoids scale errors when you are closer to the phone than the weight.

At 0.5×, a barbell plate can change apparent size during the lift. Each time the tracker detects a rep, it uses the visible rim, plate diameter and available gravity reading to estimate vertical travel in 3D. A partial outline may support a count without a reliable speed. The 1× plate tracker retains its original projected measurement.

The camera tests use generated motion and simulated optics. A physical comparison needs a known lens, independent recordings and a reference device on the same moving point. The earlier replay below does not establish 0.5× accuracy.

## Development replay, 31 December 2026

The review covered 28 local workbooks and 61 videos, yielding 57 paired recordings, 1,247 reference readings and 17 exercises. The user's height was 167 cm and the barbell plates were 45 cm. Heavy was replayed at 15 Hz using source timestamps. Equipment was tracked from the reviewed starting taps on 360 × 640 frames at recorded cadence. No expected counts or speeds enter the frame detector.

The default selections use plate tracking on bench, squat and deadlift and body tracking elsewhere. They produced **1,244 counts, 1,131 displayed speeds and 48 of 57 matching set totals**. Body-only replay produced 1,242 counts and 46 matching totals. A missed rep can cancel an extra one. These figures cannot establish rep precision or recall without independently marked rep boundaries.

| Default tracking | Sets with matching totals | Counted / reference | Speeds shown |
| --- | ---: | ---: | ---: |
| Hip adduction | 2/2 | 50/50 | 50 |
| Hip abduction | 4/4 | 100/100 | 95 |
| Lat pulldown | 4/4 | 83/83 | 83 |
| Pull-up | 6/7 | 99/102 | 98 |
| Sagittal plane row | 2/4 | 80/80 | 1 |
| T-bar row | 5/5 | 100/100 | 100 |
| Barbell bench press | 1/1 | 25/25 | 0 |
| Machine chest press | 3/3 | 125/125 | 125 |
| Dip | 0/1 | 29/30 | 29 |
| Machine pec fly | 4/4 | 80/80 | 80 |
| Barbell deadlift | 2/2 | 48/48 | 48 |
| Machine hip thrust | 2/4 | 102/100 | 102 |
| Seated leg curl | 3/4 | 83/84 | 81 |
| Barbell squat | 1/1 | 10/10 | 10 |
| Machine leg extension | 2/3 | 74/75 | 73 |
| Machine shoulder press | 3/4 | 81/80 | 81 |
| Triceps pushdown | 4/4 | 75/75 | 75 |

The sagittal row view frequently hid the wrist or showed too much rotation for a trustworthy projected speed. One set had an extra count and another was short. The hip thrust replay includes the final racking motion as a counting error. Setup movements and short late reps remain difficult to distinguish.

### Direct equipment comparisons

The separate equipment replay counted 208/208 across seven recordings. It included the four barbell sets already in the default results plus the three chest press sets using the selector. Only matching totals were paired by repetition order. Metrics exclude unavailable speeds and must be read alongside coverage.

| Movement | Available / reference | MAE in m/s | Bias in m/s | Within 0.05 m/s |
| --- | ---: | ---: | ---: | ---: |
| Bar, squat and deadlift | 58/58 | 0.084 | +0.032 | 38% |
| Bar, bench press | 0/25 | — | — | — |
| Chest press selector | 91/125 | 0.059 | −0.057 | 44% |

Bench was too oblique for speed. Texture allowed counting at both 30 and 15 Hz. The mean absolute error in fastest-to-final velocity loss on the three fully measured barbell sets was 24.0 percentage points. For adjacent visible readings with a reference change of at least 0.03 m/s, direction agreed 46% on the bar and 85% on the stack. No direct stack set had full speed coverage.

### Calibration decision

No exercise passed the full requirements. A diagnostic fit used earlier complete sets and reserved the final recording for the speed comparison. On the fixed stack setup it estimated pixels per metre from the visible earlier reps. This reduced the last set's error from 0.053 to 0.041 m/s on 14 of 23 reps. A pec fly hand-to-stack fit reached 0.025 m/s on the final set, but only 90% were within 0.05 m/s and loss error was 6.2 percentage points. None of the fitted factors ship in the tracker.

The recordings also informed detector development. Independent days, loads, viewpoints and athletes with confirmed attachment points, matched velocity definitions and marked repetitions are still needed. The app routes 890 names including aliases and manual choices. 642 support automatic dynamic tracking, 61 offer visible hold time and 187 require a user-selected movement or other assessment. Synthetic coverage checks exercise software behavior only.

## Reproduce locally

Keep footage, reference values, pose files and reports under their existing private local paths. The reference reader excludes the two duplicated adduction sets as requested. It uses the owner's reviewed correction for sagittal row set 4, pairs LFX with LEX set 3 and preserves the unverified 0.03 m/s pulldown reading. A pushdown set lacks video and calf raise and cable crunch videos lack paired readings.

Use Node 24, Python with MediaPipe, OpenCV and NumPy, and the [Google Heavy task](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task) at `test-videos/prototype2/pose_landmarker_heavy.task`. The extraction script reuses existing pose caches unless given `--force`. Regenerate after changing recordings.

```sh
node scripts/prototype2-reference.mjs
python scripts/prototype2-extract.py --fps 15
node scripts/prototype2-equipment.mjs
node scripts/prototype2-compare.mjs
node scripts/prototype2-calibrate.mjs
node scripts/prototype2-equipment.mjs --half-rate
node scripts/prototype2-compare.mjs --half-rate
node --test --test-force-exit "features/velocity/__tests__/*.test.js"
node scripts/prototype2-browser.mjs
node scripts/prototype2-browser.mjs --heavy
```

The browser checks use a simulated camera. The first drives known landmarks through the live workflow. The second downloads and runs the real model. Neither verifies a lifter on a physical phone.
