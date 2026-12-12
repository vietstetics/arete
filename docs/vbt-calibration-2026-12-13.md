# Pull-up and dip calibration against the Vitruve, 13 Dec 2026

Seven pull-up sets (PUP-1213-1 … 7, 102 reps) and one dip set (DIP-1213-1, 30 reps), filmed from behind
at home with a Vitruve clipped to a hip belt, uploaded through the VBT hub. The Vitruve readings are the
ones typed into `VBT speeds/Back/Pull-up` and `VBT speeds/Chest/Dip`; the sheets' **Rep check** column
now holds the result for every Vitruve rep.

These are one person's lifts in one place. They show how Arete's readings relate to the Vitruve on this
setup and what breaks the tracking. They are not norms, and no number below is a default for anyone.

Re-run everything from the videos' cached landmarks:

```
node scripts/extract-poses.mjs --out test-videos/.poses/vbt-hub/<CODE>.json "<video>"
node scripts/vbt-hub-compare.mjs "Back/Pull-up" pullUpShoulders --height=167 [--brief]
node scripts/vbt-hub-compare.mjs "Chest/Dip" dipShoulders --height=167 [--brief]
```

Each video is read the way the camera page reads an uploaded file (every frame at 30 fps, a fresh
session), and its reps are lined up with the Vitruve's in order, by speed and by timing (a rep Arete
missed leaves a double-length gap between its neighbours).

## Results

### Pull-ups (102 Vitruve reps)

| | Before: shoulders, torso ruler (workouts, calibration page) | Before: hips (`pullUp`) | Now: shoulders, arm ruler |
|---|---|---|---|
| Counted by both | 53 | 63 | 97 |
| Seen but judged short or unclear | 2 | 18 | 3 |
| Missed | 47 | 21 | 2 |
| Extra reps | 4 | 2 | 0 |
| Speed: mean difference | −0.219 m/s | −0.058 m/s | −0.018 m/s |
| Speed: 95% limits of agreement | −0.56 to +0.12 m/s | −0.43 to +0.32 m/s | −0.16 to +0.12 m/s |
| Speed: median error | 41.7% | 25.6% | 6.8% |
| Speed: median ratio to the Vitruve | 0.59 | 0.85 | 0.98 |

Per set (now): median ratio 0.92–1.10, rep-to-rep spread 6–12%, except PUP-1213-7 (see causes).
The camera page itself, run on PUP-1213-3, counted all 15 reps at a median 0.96× the Vitruve, a mean
error of 6.7%.

**No correction factor is applied to pull-ups.** The median ratio is 0.98 with no correction.

### Dip (30 Vitruve reps)

| | Before (elbow tracker) | Now from behind (shoulders, arm ruler) |
|---|---|---|
| Counted by both | 25 | 30 |
| Missed | 5 | 0 |
| Speed: median ratio to the Vitruve | 0.51 (noisy) | 1.29 (steady, SD 0.023 m/s) |

The camera page itself, run on the video with `dipShoulders`, counted 30/30 at a median 1.32× (1.22–1.44).
The range of motion now agrees (Arete 24–35 cm a rep, the Vitruve 28 cm). The speed is 1.29× because
Arete times each lift at about 0.5 s, where the Vitruve's own numbers (28 cm at 0.46 m/s) imply 0.61 s.
The video shows about 0.5 s from the bottom to lockout and 0.5 s back down. The likely cause is where the
Vitruve is clipped: the belt at the hips keeps rising slowly after the shoulders lock out (the hips
straightening), and the Vitruve counts that tail as part of the lift.

**No correction factor is applied to dips yet.** A factor of 0.775 would match this set almost exactly,
but it comes from one set in one session, and the difference is a timing definition that may depend on
tempo. Two more dip sets on another day (and ideally one side-on) would show whether it holds.

## What made reps go missing or extra, by cause

### 1. The pose model turns the lifter upside down at the hang (pull-ups)
Filmed from behind with the arms overhead, the model regularly puts the wrists down by the hips for a few
frames, at full confidence. Those frames read as the body dropping half a metre. They made reps short or
unclear, and when they came after a gap they were taken on trust and every correct reading after them was
rejected as a jump, so the rep was lost (PUP-1213-1 rep 15, PUP-1213-4 rep 8).

Fix: pull-ups have a posture (`liftTrackers.js` `posture`): the hands are on the bar all set, so a frame
with the wrists more than 10% of an arm below the shoulders is skipped. Tested by
`registryLifts.test.js` (fails without the check).

### 2. The hips are hidden (pull-ups)
The old pull-up tracker read the hips, scaled by the torso length. A long top and knees bent up in front
(PUP-1213-2 onwards) hide the hips, so the model guesses them: the range read 25–30 cm instead of about
50 cm, and many reps were judged short. The shoulders were clean in the same frames.

Fix: `pullUpShoulders` (the setup the workout logger and the calibration page already use) now reads
the shoulders' height against the arm's length in the picture (shoulder → elbow → wrist, the 80th
percentile of the set's first second, the arm nearest straight). Arm length is 0.332 of height (standard
segment proportions). The torso ruler it replaced read 0.49–0.68× from set to set on the sets it could follow; the arm ruler
reads 0.92–1.10×.

### 3. The bottom of the rep unseen for a moment (pull-ups)
At the dead hang the model loses the body for 0.1–0.2 s. Arete gave no speed when it couldn't see the lift
start from rest, so a third of the reps on some sets had no speed.

Fix: `velocity.js` `repConcentric` measures across a gap of at most 0.35 s at the start of the lift (the
trace is joined linearly). A longer gap still gives no speed. Tested in `velocity.test.js`.

### 4. Filmed from behind, where the elbow can't be read (dips)
The dip tracker reads the elbow angle and needs a side-on view (the camera page's guide says so). From
behind it missed 5 of 30 reps, and its speeds were half the Vitruve's and noisy.

Fix: a new `dipShoulders` setup reads the dip like the pull-up (the hands stay on the bars, the shoulders'
height in arm lengths). The calibration page picks it when the camera spot is Front, Behind or a
diagonal, and the elbow setup when it is Left side or Right side. Side-on, the elbow tracker is still
better (21/21 against 20/21 on the older side-on dip clips). The workout logger still opens dips side-on.

### 5. Filming and the set itself (not tracker faults)
- **Dark clothes in a dim room**: most of the frames the model lost were black clothing against a dark
  background (PUP-1213-1, 4). More light or lighter clothing helps more than anything in the code.
- **Motion blur** (PUP-1213-7): every frame shows ghost images of the body. This set has the noisiest
  speeds and the 3 reps still judged short or unclear. The Vitruve also logged 27 cm of range there, half
  the other sets, so the reps themselves may have been shorter.
- **Getting on the bar** (PUP-1213-6): standing on the foot rests for 3 s, then lifting the legs, was
  read as part of rep 1, which got a slow 2.3 s speed (0.16 m/s against 0.42).
- **The video ending mid-rep** (PUP-1213-1 rep 15, PUP-1213-2 at the start): a rep cut off by the start
  or end of the recording can't be counted. Start recording before the first rep and stop after the last.

## Checks

- `npm run test:standard` 235 pass; `npm run test:velocity` 266 pass; `npm run test:validation` pass.
- `scripts/evaluate-trackers.mjs` (31 older real clips): identical to before.
- `scripts/stress-reps.mjs` (2,259 camera-trouble runs, every lift): identical except 3 fewer reps
  judged short.
- Browser: velocity (every setup's demo, including `pullUpShoulders` and `dipShoulders`), calibrate,
  machine, startup and sandbox tests pass.

## Decisions (2026-12-13)

- Pull-ups: finished. Marked with `VBT speeds/Back/Pull-up/FINISHED.txt`, which the VBT hub shows as Finished.
- Dips: the 1.29× factor waits for two or more further dip sets filmed on another day.
