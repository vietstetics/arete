# ARETE stack estimates, 20 December 2026

These are exploratory replays of one lifter (167 cm), 30 kg, using full pose inference sampled at 30 Hz. The reference point is the moving weight stack. Excel values were used as entered. Mean concentric speed is assumed because the sheets only label speed in m/s. Body-point speeds remain separate. No exercise is certified for general use.

| Station | Reference reps | Paired | MAE m/s | Signed bias m/s | Within ±0.05 | Direction correct on adjacent changes |
|---|---:|---:|---:|---:|---:|---:|
| SPR seated press | 80 | 78 | 0.0178 | +0.0056 | 76/78 | 44/59 |
| TBR supported row | 100 | 73 | 0.0202 | −0.0008 | 68/73 | 48/63 |
| LPU wide pulldown | 83 | 54 | 0.0562 | +0.0027 | 40/54 | 29/38 |
| LCM seated curl | 84 | 25 | 0.0448 | +0.0128 | 17/25 | 14/16 |

Only adjacent pairs in the same set with different reference speeds count toward direction. A tied estimate on a reference change is a miss. Within-band percentages apply only to paired readings. Counted reps before review were 81, 87, 80 and 71, respectively. Counts alone do not establish precision or recall. Full speed coverage allowed fastest-to-last loss comparison on SPR sets 1 and 2 (7.2 and 3.0 percentage points absolute error) and TBR set 5 (3.9 points).

## Calibration and limitations

- SPR uses vertical wrist displacement scaled by visible shoulder width. LPU combines shoulder and grip widths. Scale estimates come from the first two recordings of each station. The pulldown was filmed from behind despite the Front tag. LPU set 2 rep 6 retains the 0.03 m/s entry. Verify the original export.
- The supported T-bar profile uses the central 70% of the projected wrist displacement, with the gain fitted through the origin on the first two sets. All sets have previously informed development. The cropped third clip has 16 detections against 19 reference reps.
- LCM uses the recorded full 40 cm of stack travel divided by observed lift time. The roller obscures the ankles. The app cannot confirm that every rep moves the stack exactly 40 cm. In sets 3 and 4 the model detected 19 and 24 movements against 20 and 25 readings. No automatic speed-based alignment was used.
- Fourth clips were initially reserved. The raw full-clip run did not establish a clean validation result. A post-review window based on rep top times excludes a separate initial press and adjustment before 6 s in SPR set 4 and the bar release after 28.85 s in LPU set 4. The full recordings still run through the tracker. After review SPR set 4 has 19/20 paired, MAE 0.0292, 17/19 in band. LPU set 4 has 18/24 paired, MAE 0.0204, 16/18 in band. These are exploratory scores. Collect new untrimmed sets with a frozen algorithm to measure independent performance.

## Reproduce locally

Run from the repository with the original workbooks and extracted pose caches. The optional JSON output contains the rep rows and count summaries.

```powershell
node scripts/vbt-hub-compare.mjs "Shoulders/Shoulder press" shoulderPress --height=167 --ordinal --machine-stack --reviewed-release=SPR-1220-1 --windows=SPR-1220-4:6:28 --json=test-videos/SPR-current.json
node scripts/vbt-hub-compare.mjs "Back/Lat pulldown" pulldown --height=167 --ordinal --machine-stack --windows=LPU-1214-4:0:28.85 --json=test-videos/LPU-current.json
node scripts/vbt-hub-compare.mjs "Hamstrings/Leg curl machine" legCurl --height=167 --ordinal --machine-stack --json=test-videos/LCM-current.json
node scripts/vbt-hub-compare.mjs "Back/T-bar row" row --height=167 --ordinal --tbar-stack --json=test-videos/tbar-current.json
```
