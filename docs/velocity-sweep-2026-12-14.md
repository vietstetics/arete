# Camera checks before collecting more calibration sets

## Recording a new exercise

Start with a fixed phone, an unobstructed view of the moving point and the recommended position for that exercise. Keep the lens, camera height, distance, equipment and Vitruve attachment the same for the first comparison. Enter the lifter's actual height or the plate's measured outer diameter. Keep the full first and last reps in frame.

To test camera placement, film the same set from two positions at once if possible. Keep one phone at the original position. Record the angle, height and distance of each phone. Pair both videos with the same Vitruve reps and check the match by eye. Reserve another day for testing any proposed correction. Keep comparisons of different physical points separate, especially hand versus stack and shoulder versus hip belt.

## What the checks established

The body tracker simulation used 22 trackers, eight horizontal directions and three elevations (−15°, 0°, +25°) at 2.6 m. Each position had one simulated five-rep set with depth compression and landmark noise. The reference was the same tracker with idealised landmarks in its intended view. These are software comparisons. They cannot establish real camera accuracy or repeatability between people.

| Tracker | Positions passing the view check with five counted reps | Median / worst absolute speed difference at those positions |
| --- | ---: | ---: |
| Calf raise | 24 of 24 | 13.7% / 20.0% |
| Pull-up, shoulders | 24 of 24 | 3.6% / 12.4% |
| Dip, shoulders | 24 of 24 | 10.3% / 18.1% |
| Curl | 6 of 24 | 8.2% / 14.3% |
| Pulldown | 16 of 24 | 14.1% / 20.2% |
| Lateral raise | 16 of 24 | 6.3% / 21.8% |

Calf raises previously divided by a new torso length each frame. Locking it for the set reduced the simulated median / worst difference from 21.0% / 48.4%. The simulation now moves the shoulders in both vertical demos and uses a frontal baseline for frontal movements. Speed summaries cover positions with all five reps counted and a finite set speed. One run per position gives no estimate of between-set variability.

Replaying the [13 December data](vbt-calibration-2026-12-13.md) from the existing landmark cache gave 97 of 102 pull-ups matched, 94 with paired speeds, median absolute percentage error 6.8%. Dips gave 30 of 30 matched, 29 with paired speeds, median ratio 1.293 against the hip belt. Neither result establishes accuracy for other setups. The dip comparison still needs recordings on another day. No multiplier was applied.

## Reproducing the checks

```powershell
node scripts/velocity-angles.mjs --depth --seeds=1
node scripts/evaluate-trackers.mjs
node scripts/vbt-hub-compare.mjs "Back/Pull-up" pullUpShoulders --height=167 --brief
node scripts/vbt-hub-compare.mjs "Chest/Dip" dipShoulders --height=167 --brief
```

The last three commands need local recordings or cached landmarks. The height of 167 cm belongs to those recordings only. New extractions use full video resolution, reset the models per clip and record the sampling mode. The default 30 Hz seek grid can repeat or skip source frames in variable-rate footage. Old caches remain unchanged. Check the recorded sampling mode before comparing extractions.
