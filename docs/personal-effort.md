# Personal RIR and RPE

ARETE keeps three separate values. Velocity loss compares the current mean concentric speed to the fastest valid rep so far. Reported effort comes from the lifter. Estimated RIR comes from a personal model, with a range and an RPE equivalent where the existing scale supports one. There is no universal velocity loss conversion.

## Recording a set

1. Choose the exact exercise and equipment. Record the load, load convention and a repeatable benchmark protocol. For plate tracking, confirm the diameter. Keep the measurement point, lens, range of motion and technique consistent.
2. In **Personal RIR and alerts**, choose technical or muscular failure as the endpoint. Select maximal intent only if you intend to lift every rep as fast as possible. Leave it off for controlled tempos.
3. After the set, log your own rating. **4+** and **Unsure** remain separate from numeric ratings. **0** alone never confirms a failure set. Only confirm an endpoint you actually reached without assistance. Calibration is optional.
4. Use **Vitruve check**, or open the exercise settings in Train and expand the recorded set under **Effort & calibration by set**. Paste one mean concentric velocity in m/s per line. Confirm only when the movement, direction and order agree for every rep. A wrist measurement and a weight stack measurement are different. Verify counts manually. Equal counts cannot detect a missing rep offset by an extra detection.

## When estimates appear

The pilot requires at least nine earlier sets across three loads, with at least three sets in each of the 5–8, 9–12 and 13–20 rep ranges. Reserve at least three later sets spanning all three ranges. Sessions stay together, so the minimum can be higher. The current session is excluded. Start with bench press or squat where the camera and device can both follow the bar. Check the actual measurement point separately for machine movements.

For each confirmed set of N reps, rep i has N − i remaining. The service compares linear speed, quadratic speed, first-rep capacity and nearest-neighbour models. The last uses speed, running loss, load, rep index and available set order or rest. Earlier sessions fit candidates. A separate group selects one and supplies a typical error range. The selected model is refitted on the earlier data and tested on the latest sessions. Device and camera series are evaluated independently.

Both series must meet the following engineering thresholds on later sessions. These are pilot criteria and do not demonstrate population accuracy.

- Mean absolute error at most 1 rep, absolute bias at most 0.5 reps and predictions for at least 85% of reps.
- At least 85% of actual 0–3 RIR observations within one rep, counting missing predictions as misses.
- At least 95% of returned estimates inside the selected error range, with a radius of at most two reps before rounding.
- Camera against device mean absolute speed error at most 0.03 m/s, absolute bias at most 0.02 m/s, at least 95% within 0.05 m/s and maximum running loss difference at most five percentage points.

The camera checks establish agreement on manually paired sets only. They do not verify detection recall, arbitrary camera positions or the accuracy of every live preview. The final plate reconstruction may revise speeds. Alerts are optional and fire at most once per live set.

The implementation is in `features/predict/services/personalEffort.js`. The stored set fields are `reportedEffort`, `failureEndpoint`, `effortReference` and `personalEffort`. Profiles are rebuilt from available local records. The browser smoke test uses simulated observations in an isolated browser profile.
