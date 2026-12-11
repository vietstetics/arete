# Video reports

Use Video reports to show Claude Code a tracking bug on the actual video, without screenshots, transcribed timestamps or retyped context.

Open it from **Dev tools → Video reports for Claude Code**, or at `http://<computer>.local:8787/reports.html` while `npm run dev` is running. It works on a phone at the gym and on a computer.

## Make a report

1. Tap **New report**. Give it a title and the exercise, then pick the video source:
   - **Upload a video**: an .mp4, .mov, .m4v or .webm, up to 4 GB. The computer checks it can decode the file, and says so if it can't.
   - **An analysed calibration set**: any set already sent from Calibrate with Send to computer. The report points at that set's clip and keeps a frozen copy of its analysis: reps, trace, versions, pulley and camera spot.
2. Pause where it goes wrong and tap **Add issue at this moment**. Only a description is required. You can also add:
   - an issue type, an end time for a range, expected and actual behaviour, the rep number, the correct rep count and a severity;
   - a reference reading. Enter only what the device showed. It is compared with ARETE only when both measure the same motion, so a Vitruve on the stack is never compared with a wrist.
3. When you save an issue, the computer pulls frames around it from the original video with their real presentation times. The frame marked ● is the one on screen at your mark. If you need more, use **More frames** or **Wider**. **Mark frame** lets you add a point, circle or arrow; the plain frame is kept too.
4. Any comment's time, or any timeline marker, seeks the video to that moment. Frame steps move one frame interval. Chrome shows the time of the frame actually on screen; other browsers' steps are approximate.

## Hand it to Claude Code

- **Export for Claude Code** writes a folder on this computer. The page shows its path and a **Copy prompt for Claude Code** button. Paste the prompt into Claude Code in this repo.
- The folder holds:
  - REPORT.md and manifest.json;
  - every frame as a JPEG named by order and time;
  - the annotated frame and the trace image;
  - per-issue diagnostics JSON;
  - the analysis snapshots;
  - the original video.
- **Download zip** is for another computer. It leaves the video out unless you choose **Zip with video**, which allows up to 600 MB.
- Exported doesn't mean read. The page only says Claude Code fetched a report when it actually did, over MCP.

### MCP

Over MCP, Claude Code can fetch a report by id without the export step. It is registered for this repo only:

```
claude mcp add arete-reports -s local -- node C:/Users/nguye/jarvis/scripts/reports/mcp.mjs
```

Start a new Claude Code session after adding it. Then ask, for example: "Fetch ARETE report rep-20261211-db4hxa and look at the frames for each issue." The server has four tools:

| Tool | What it returns |
| --- | --- |
| `list_reports` | The reports on this computer |
| `get_report` | The report as Markdown |
| `get_issue_evidence` | The frames and trace as images, plus that moment's diagnostics |
| `post_diagnosis` | Posts Claude's notes back to the report page; it doesn't change the status |

Each fetch is logged in the report's `retrievals.json`.

## After a fix

Record the root cause and the fix reference.

To check the fix, run the same video through Calibrate again and send it to the computer. Then use **Analyses → Attach analysis** in the report. The new run sits beside the original at the same timestamps; nothing earlier is overwritten.

Mark the report **Verified** only after the original example passes. It asks for a note on how you checked, and on anything still open.

## Where things live

| What | Where |
| --- | --- |
| Reports | `test-videos/reports/<id>/` (gitignored, never served as static files) |
| Routes | `scripts/reports/server.mjs` |
| Storage, frames, bundle | `scripts/reports/store.mjs` |
| Shared shapes and text | `features/reports/model.js` |
| MCP server | `scripts/reports/mcp.mjs` |

Access is the dev server's pairing check: the home Wi-Fi, or the pairing key with `DEV_REQUIRE_KEY=1`. The deployed app has no report routes.

Delete a report from its page. That removes its folder and any uploaded video. A calibration clip it pointed at stays.

Frames need ffmpeg and ffprobe on the computer (`winget install Gyan.FFmpeg.Essentials`).

## Tests

```
npm run test:reports           # report logic, server end to end, auth lockout, MCP (fixtures)
npm run test:reports-browser   # the page in headless Chrome (fixtures)
```
