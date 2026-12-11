# Calibration findings, 11 Dec 2026

What the 23 calibration videos (CAL-1211-1 … 26) and their records show about Arete's speed against the
Vitruve. Investigation only: nothing in the tracker or the speed calculation was changed. Re-run the
numbers with `npm run calibration:report` (the last section is the per-setup fit).

## The data

- 23 videos reached the computer; **only 7 sets have Vitruve readings** (lat pulldown 6, 7, 9; shoulder
  press 11; triceps pushdown 13; pec deck 17, 18). The other 16 were analysed on the phone but never
  saved with the Vitruve's numbers, so they can't be compared.
- **Two lifters**: the lat pulldown, shoulder press and triceps sets were filmed in a home rack (heights
  entered 190 cm for lat pulldown 6/7/9 and shoulder press, 167 cm for lat pulldown 3 and triceps); the
  pec deck and curl sets in a commercial gym (167 cm). Body speeds are scaled by the height entered.
- All videos are 4K, 30 fps, H.264, portrait.

## What goes wrong, by cause

### 1. Wrong comparison: the wrist against the weight stack (pec deck, triceps)
On a pec deck the hands sweep an arc of about 0.65 m (Arete reads 0.64–0.71 m every rep, consistently),
while the Vitruve on the stack implies 0.15–0.25 m: the machine's cam moves the stack far less than the
hands. Arete is 3.6× "too fast" only because it measures a different thing. Since 4805da7 these sets count
toward Speed accuracy anyway. **Not an Arete error; these pairs should not be scored as accuracy.**

### 2. The main body speed overstates the shoulder press (~1.8×)
The main body speed (`liftTrackers.js` `shoulderPress`) is the wrist's height above the shoulder
(`liftFeatures.js` `handUp`, in upper-arm lengths from the pose model's 3D landmarks) × 0.186 × height.
Every shoulder press rep reads 0.84–0.91 m of travel; the Vitruve on the bar implies about 0.5 m. The
trace shows why: lockout reads correctly (1.7–1.8 upper-arm lengths = a straight arm), but the start of
each rep reads 0.8 upper-arm lengths (~28 cm) *below* the shoulder, with the bar actually at shoulder
height. The 3D pose model puts the wrist too low at the bottom of the press when filmed from the front.

The point-path speed recorded beside it (`pointPath.js`, wrist from shoulder, straight-line
displacement) is much closer here: MAE 0.08 m/s against 0.30 for the main speed.

### 3. Lat pulldown filmed from the wrong angle (reads ~22% low)
A pulldown is measured in the frontal plane and needs the phone in front or behind. These were filmed
from the side and close: view score 0.14–0.22 (cut-off 0.71), hands partly out of frame overhead. Arete
under-reads the top of each pull (0.45–0.58 m of travel). The calibration page marks those reps as
estimates but still scores them. The point-path speed fails here (wrists too faint to read).

Unresolved: with a 2:1 pulley the stack should move half as far as the handle, but the Vitruve implies
0.6–0.8 m of stack travel, more than a pulldown's handle moves. Either the pulley is 1:1 or the Vitruve's
own rep window differs from Arete's. Recording the Vitruve's range of motion per rep would settle it.

### 4. "Curl" sets are dumbbell curls on an incline bench
All 8 curl videos show a dumbbell curl lying back on an incline bench, with the Vitruve on the dumbbell.
They were analysed as a standing supinated cable curl (registry profile `supinated-cable-curl`, bar,
side view). Result: in 5 of 8 sets every rep is "unclear"; the rest are flagged "phone wasn't side-on".
The exercise needs its own entry (incline dumbbell curl) or the phone side-on to the bench.

### 5. One short first rep voids the whole set (known bug)
`buildLiveSetRecord` (`features/velocity/services/record.js`) takes the first rep as the set's reference;
when that rep has no speed, every later rep becomes "unclear: Original reference measurement
unavailable". Lat pulldown 3 and shoulder press 4 and 10 lost all their speeds this way (~22 reps).

### 6. File analysis that reads no frames is saved as if it worked
Pec deck 15 and 16 and curl 23 read 0, 1 and 4 frames of 30 s videos (the phone's playback stalled), yet
were saved with no warning. Pec deck 17 and 18, the same format, analysed normally.

### 7. Triceps analysed at 15 fps
Both triceps sets ran at 15 fps (everything else 30); two of the three matched reps have concentric
windows of 0.18–0.21 s, too short to be real.

## Per-setup fit (Vitruve ≈ k × Arete), for reference only

| Setup | Reps / sets | k | Held-out k |
|---|---|---|---|
| Shoulder press, Vitruve on bar | 10 / 1 | 0.56 | — |
| Lat pulldown, stack, "2:1" | 18 / 3 | 1.26 | 1.22–1.28 |
| Pec deck, stack | 13 / 2 | 0.27 | 0.24–0.32 |
| Triceps pushdown, stack, 2:1 | 3 / 1 | 0.30 | — |

These factors mix the causes above (different quantity, camera angle, 3D error), so applying them would
hide problems rather than fix them. None is used by the app.

## Proposed fixes (not made; each needs a decision)

1. Score accuracy only where Arete and the Vitruve measure the same thing (Vitruve on the handle, bar or
   dumbbell); keep wrist-vs-stack pairs as their own "machine ratio" data.
2. Leave reps with a failed view check out of accuracy (show them, don't score them).
3. Fix the first-rep dependency so one short rep can't void a set.
4. Refuse to save a file analysis that read too few frames, and say why.
5. Add the incline dumbbell curl as its own exercise / tracking profile.
6. Ask for the Vitruve's range of motion per rep on the calibration page (it shows it), so distance
   errors and timing errors can be told apart.
7. Compare the main body speed with the point-path speed on more front-filmed presses before choosing
   which one the app shows.

## Filming checklist for the next sets

- Vitruve on what Arete measures: the handle, bar or dumbbell, not the stack.
- Phone where the lift's plane is seen square on: side-on for curls and triceps, in front or behind for
  presses, pulldowns and flies. The whole movement, hands included, in frame, not close up.
- Type the Vitruve's readings and save every set before the next one.
