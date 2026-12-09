# ARETE Validation Lab

The developer-only lab for the 30-day velocity calibration against the Vitruve:

- 1,200 reps across 8 exercises and 6 participants;
- weeks of 240, 240, 480 and 240 reps;
- week 4's two participants form an unseen final test.

The lab records sets, keeps everything raw, pairs ARETE's reps with the reference readings, and reports agreement.

The Vitruve is a reference with its own error, not ground truth. Statistics are only calculated where both devices measure a comparable quantity.

## Where things live

| What | Where |
|---|---|
| Lab page (phone or laptop) | `validation-lab.html`, with 12 sections reached by hash routes; one recording is at `#session/<id>` |
| Recording | `curl-lab.html?ex=<lift>&lab=<session id>`, opened from the lab's Record form (1080p at 60 fps, pose points every frame) |
| Database + pose files | Supabase: the `val_*` tables and the private `validation` storage bucket ([supabase/validation.sql](supabase/validation.sql)) |
| Videos | The laptop only, in `validation-data/videos/`: sent from the phone over home Wi-Fi to `npm run dev` and checked by SHA-256. Never sent to the cloud or Git |
| Phone queue | IndexedDB `arete-lab`. A recording stays on the phone until every part is sent; the video is freed once the laptop confirms its checksum |
| Local copy for analysis | `validation-data/`, which is gitignored: `db/`, `landmarks/`, `traces/`, `videos/`, `replays/`, `reports/` and `manifest.json` |
| Code | `features/validation/` (protocol, stats, matching, landmarks, replay, rest, upload, dataset, labdb, labStore, version) and `scripts/validation/` (cli, lab-videos, fake-supabase) |

## One-time setup

1. **Run the SQL.** In the Supabase SQL editor, run all of [supabase/validation.sql](supabase/validation.sql). It is safe to run again.
2. **Make yourself the lab developer.** Run the line at the end of the file with your account's email:
   `insert into public.val_developers (user_id) select id from auth.users where email = '<your email>' on conflict do nothing;`
3. **Give the CLI its sign-in.** Create `.env.validation` in the repo root (it is gitignored and excluded from Vercel):
   ```
   VALIDATION_EMAIL=<your Arete account email>
   VALIDATION_PASSWORD=<its password>
   # optional: SUPABASE_URL / SUPABASE_ANON_KEY (default: read from js/auth.js), VALIDATION_DIR (default validation-data)
   ```
   The CLI signs in as you, so the database rules apply to it. No service-role key is used anywhere.

## Typing a set in (the quick way)

The lab opens on **Workouts**: the VBT tracker's 28 exercises (from `features/velocity/data/vbtExercises.js`), grouped by body part. Each shows its paired reps out of 150, and the next video in the tracker's plan.

The plan is the tracker's:

- 30 max-effort videos per exercise: 6 sessions of 5, each session from its own camera spot.
- Done at 150+ paired reps within ±1% (the 95% range inside ±1.5%), from 6+ sessions on 3+ days, no session over 20%.
- Each exercise lists what it **covers** (movements measured the same way).
- Each **variation** gets one check set, which transfers within ±2%.
- Calibration sets, variation checks and handle-clipped sets are kept out of the main numbers.
- A project saved under the first lab plan (8 exercises) moves to this one by itself. The old exercises are switched off, never deleted.

1. Tap an exercise, then **Type a set**.
2. Fill in the weight, the video in the plan (filled in for you), the variation, the set type, the visit, where the Vitruve was clipped, and where the phone was.
3. Type each rep's speed from the Vitruve and from Arete. Leave a box empty if that device missed the rep.
4. Tick the 4 checks, then press **Save set**. It's sent straight away, or kept on the phone until it can be.

The exercise page then shows how far Arete is from the Vitruve on average, the plan, and every set.

Saved sets aren't edited. **Fix a mistake** marks the set as removed and copies its numbers into a new one.

Typed sets have no video or pose points, so the laptop can't replay them. They count toward the plan, and the CLI lists them as typed.

## Recording a set with the camera

1. **Start the laptop.** Run `npm run dev` on the laptop, then open the printed **Validation Lab** link on the phone (same Wi-Fi).
2. **Fill in the Record form and press Start.**
   - The form takes the participant, exercise, weight, condition, camera distance, angle and height, orientation, and lighting.
   - It also takes the reference device, where the device is attached, and whether the cable runs along the movement.
   - You don't need to stand still before starting.
3. **Lift, then end the set.** The camera page saves the set to the phone and shows **Enter the reference readings**.
4. **Enter the readings on the review page.**
   - Type or paste the Vitruve readings (speed and optional ROM, one line per rep; `x` for a rep the Vitruve missed), or import its CSV.
   - Check the suggested matches. Tick any ARETE rep that wasn't a real rep, and add notes. Notes and corrections never overwrite ARETE's own output.
5. **Press Save and send.** If the laptop or the network is away, the recording waits; **Send everything waiting** retries it later.

## CLI (laptop)

```
npm run validation:status                    progress, partitions, what to record next, problems
npm run validation:sync                      pull rows + pose files, check videos and checksums, write manifest.json
npm run validation:analyse [-- --partition development|validation|all]
npm run validation:replay  [-- --mode landmark|video|trace --session S-… --partition …]
npm run validation:benchmark [-- --run <id> --partition validation --method auto|<name> --local]
npm run validation:compare -- <runA> <runB>
npm run validation:regression [-- --run <id>]
npm run validation:tune                      fit on development, judge on validation (never auto-deployed)
npm run validation:freeze                    freeze the current algorithm version
npm run validation:final -- --confirm        the one-off final test: totals only
```

**Replay modes:**
- `landmark` reruns the trackers on the saved pose points.
- `video` re-extracts poses from the laptop's video at the phone's own frame times (`scripts/extract-poses.mjs --out --times`).
- `trace` reruns the speed calculation on the saved bar trace of a plate lift.

**Replay methods**, chosen by the quantity the reference measures:

| Method | What it follows |
|---|---|
| `arete-path` | The live method |
| `world-vertical` | The hand's vertical speed |
| `world-axis` | The hand along its main axis |
| `plate-trace` | The plate's bar trace |

A benchmark records the algorithm version (a hash of the tracking source files), the git commit, the dataset version and the partition.

## Rules the data keeps

- **Partitions.** Each participant is in `development` (tuning), `validation` (choosing between versions) or `final` (unseen). P01's sessions are `mixed`: a fixed hash sends a third of them to validation.
  - Tune on development and judge on validation.
  - The CLI refuses the final partition everywhere except `final`.
- **Final-test readings are sealed in the database** the moment they are sent. Nobody can read or change them, and no script can either.
  - `val_final_evaluate` returns totals only, and only for a frozen version.
  - Evaluating a second version marks the final test as no longer independent.
- **Nothing is overwritten.**
  - Live reps can be inserted but never updated.
  - Replays are separate rows, one per run.
  - References, matches and annotations are kept apart from ARETE's output.
- **Participants.**
  - Only pseudonymous codes are used (`P01`…).
  - Consent is required before anyone is filmed.
  - Each participant has a keep-until date.
  - **Delete data** in Participants removes every row and file, and lists the laptop videos to delete.
- **Personal recordings are never a default** for other users.

## Tests

```
npm run test:validation           SQL rules (PGlite) + the data path through the CLI, against a local Supabase stand-in
npm run test:validation-browser   lab page → camera demo in lab mode → readings → send (rows, pose file, video) → CLI
node --test features/validation/__tests__/validation.test.js
```

The tests use synthetic sets. They check the plumbing and the rules, never the tracker's accuracy. Real accuracy needs the real recordings.
