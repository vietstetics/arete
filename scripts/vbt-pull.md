# Pulling the Vitruve tracker for the batch (for Claude)

The user's VBT tracker is a private claude.ai artifact: https://claude.ai/artifact/NExmD1vMuUyWdiiSzZz7kk
Its database holds one document per exercise in the collection `exercises` (body `{ sets: [...] }`, see the
`vbt-tracker-artifact` memory). The batch (`scripts/vbt-batch.mjs`) reads it from `test-videos/vbt/tracker.json`.

1. **Entries.** `ArtifactData` → `action: "list"`, `collection: "exercises"`, `out_dir:` a scratch folder (page
   with `query.cursor` if `next_cursor` comes back). Merge the files into one object `{ "<doc id>": { "sets": [...] } }`
   and write it to `test-videos/vbt/tracker.json`.
2. **Clips.** Most arrive by themselves: the camera pages keep every set's video on the phone and the user taps
   Speed accuracy → "Send everything to the computer" (or the same button in the Dev tools sheet) at home (they land in `test-videos/vbt`, named by code).
   **Stored tracker clips (20 MB or less).** For each set with `video.assetId`, `Artifact` → `action: "read"`, `url` as
   above, `path: <assetId>`, `out_dir: test-videos/vbt/clips`. Rename each to `<code> <video.name>` so the
   code is in the name. Bigger clips: the user uploads them with the Dev sheet into the `vbt` folder.
3. **Arete's records.** The user taps Speed accuracy → "Export for Claude". On the home Wi-Fi it lands in
   `test-videos/vbt/arete-records.json` by itself; otherwise they send the downloaded file.
4. **Body sandbox.** The user taps "Send to Claude" on body-sandbox.html: the tries and definitions land in
   `test-videos/sandbox/sandbox.json`, and each try's video in `test-videos/sandbox` named by its code
   (`SBX-MMDD-n …`), analysed there so its contact sheet (frames with the skeleton) can be looked at.
5. **Check nothing is missing.** `GET /__dev/vbt-status` (with the dev key), or the user's Speed accuracy page
   → "What Claude can see", lists every set, clip and try that hasn't reached the computer, by code. Ask the
   user to fix those before reading the report: never fill a gap with a guess.
6. **Run.** `node scripts/vbt-batch.mjs` (add `--rerun` to re-run machine clips from their saved taps), then
   read `test-videos/vbt/REPORT.md`.

Never commit anything from `test-videos/` (gitignored), and never use the user's clips as defaults for others.
