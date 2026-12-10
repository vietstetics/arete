// The resistance-training RIR-based RPE scale (Zourdos et al. 2016; Table 1 of Helms et al. 2016, read from the
// article): the only source of ARETE's RPE equivalents. No half points and no values past the table.
//   10      maximum effort (0 repetitions in reserve; Zourdos: RPE 10 = 0 RIR)
//   9, 8, 7 1, 2, 3 repetitions remaining
//   5–6     4–6 repetitions remaining
//   3–4     light effort          (no repetition anchor)
//   1–2     little to no effort   (no repetition anchor)
export const RPE_SCALE = Object.freeze([
  { rpe: [10, 10], rir: [0, 0], label: 'Maximum effort' },
  { rpe: [9, 9], rir: [1, 1], label: '1 repetition remaining' },
  { rpe: [8, 8], rir: [2, 2], label: '2 repetitions remaining' },
  { rpe: [7, 7], rir: [3, 3], label: '3 repetitions remaining' },
  { rpe: [5, 6], rir: [4, 6], label: '4–6 repetitions remaining' },
  { rpe: [3, 4], rir: null, label: 'Light effort' },
  { rpe: [1, 2], rir: null, label: 'Little to no effort' },
]);

/** The largest RIR the scale anchors to an RPE value. */
export const MAX_ANCHORED_RIR = 6;
