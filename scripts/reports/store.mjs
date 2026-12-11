// Video reports on this computer: test-videos/reports/<id>/ (gitignored, never served as static files).
//
//   report.json                 the report: metadata, issues with their evidence, analysis list, handoff state
//   video/<file>                an uploaded video (a report made from a calibration set points at its clip instead)
//   thumb.jpg                   list thumbnail
//   frames/<issue>/*.jpg        frames pulled from the original video around each issue, named by order and time
//   frames/<issue>/annotated.png, trace.png   the marked frame with the developer's marks; the analysis trace
//   analyses/analysis-<n>.json  frozen snapshots: the calibration set as saved and its raw record (trace)
//   export/<stamp>/             the Claude Code bundle (REPORT.md, report.json, manifest.json, frames, diagnostics)
//   retrievals.json             each time the MCP server handed this report to Claude Code
//
// Used by the dev server (scripts/reports/server.mjs) and the MCP server (scripts/reports/mcp.mjs).
import { readFile, writeFile, readdir, stat, mkdir, rm, rename, link, copyFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, extname, basename, resolve, sep } from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  REPORT_VERSION, REPORT_ID_RE, ISSUE_ID_RE, newReportId, newIssueId, cleanMeta, cleanIssue, evidenceWindow, pickFrames, frameName,
  probeSummary, analysisSlice, bundleManifest, reportMarkdown, claudePrompt, fmtTime,
} from '../../features/reports/model.js';
import { loadCalibration } from '../calibration-report.mjs';

export const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const FFMPEG = process.env.FFMPEG || 'ffmpeg', FFPROBE = process.env.FFPROBE || 'ffprobe';
// Windows' own bsdtar writes zips (-a); Git Bash puts GNU tar first on PATH, which can't.
const TAR = process.env.TAR || (process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'bsdtar');
const BUNDLE_VIDEO_MAX = 600 * 1024 ** 2;   // copied into a downloaded zip up to this size; otherwise referenced

export function reportStore({ videosDir, root = resolve('.') }) {
  const base = join(videosDir, 'reports');
  const dirOf = (id) => { if (!REPORT_ID_RE.test(String(id || ''))) throw httpError(400, 'Not a report id.'); return join(base, id); };
  const fileOf = (id) => join(dirOf(id), 'report.json');

  async function read(id) {
    const r = await readJson(fileOf(id));
    if (!r) throw httpError(404, 'No such report.');
    return r;
  }
  async function save(r) {
    r.updatedAt = Date.now();
    const f = fileOf(r.id), tmp = f + '.tmp';
    await writeFile(tmp, JSON.stringify(r, null, 1)); await rename(tmp, f);
    return r;
  }
  async function list() {
    const out = [];
    for (const e of await readdir(base, { withFileTypes: true }).catch(() => [])) {
      if (!e.isDirectory() || !REPORT_ID_RE.test(e.name)) continue;
      const r = await readJson(join(base, e.name, 'report.json'));
      if (r) out.push(summaryOf(r, !!(await stat(join(base, e.name, 'thumb.jpg')).catch(() => null))));
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }
  const summaryOf = (r, thumb) => ({
    id: r.id, title: r.title, status: r.status, exerciseId: r.exerciseId, exercise: r.exercise, build: r.build, createdAt: r.createdAt, updatedAt: r.updatedAt,
    issues: r.issues.length, categories: [...new Set(r.issues.map((i) => i.category))], source: r.source?.kind, code: r.source?.code || null, thumb,
    hasVideo: !!r.video, analyses: (r.analyses || []).length,
  });

  /** The video's path on this computer, or null (with why). */
  async function videoPath(r) {
    if (!r.video) return { file: null, why: 'This report has no video yet.' };
    const file = r.video.kind === 'owned' ? join(dirOf(r.id), 'video', r.video.file) : join(videosDir, r.video.folder, r.video.clip);
    if (!file.startsWith(videosDir + sep)) return { file: null, why: 'Bad video path.' };
    const s = await stat(file).catch(() => null);
    if (!s) return { file: null, why: r.video.kind === 'owned' ? 'The uploaded video is missing from the report folder.' : `The clip ${r.video.folder}/${r.video.clip} is no longer on this computer.` };
    if (r.video.size && s.size !== r.video.size) return { file, why: null, changed: true };
    return { file, why: null };
  }

  async function create(input) {
    const meta = cleanMeta({ ...input, status: 'open' });
    if (meta.error) throw httpError(400, meta.error);
    const now = Date.now(), id = newReportId(now);
    const r = { id, version: REPORT_VERSION, createdAt: now, updatedAt: now, ...meta, appCommit: await gitHead(root), source: { kind: 'upload' }, video: null, probe: null, issues: [], analyses: [], handoff: { state: 'ready' }, history: [{ at: now, what: 'created' }] };
    await mkdir(join(base, id), { recursive: true });
    if (input.source === 'session') {
      const a = await sessionByCode(input.code);
      r.source = { kind: 'session', code: a.set.code, setId: a.set.id };
      r.exerciseId ||= a.set.exerciseId; r.exercise ||= a.set.exercise;
      if (!a.clip) { await rm(join(base, id), { recursive: true, force: true }); throw httpError(409, `${a.set.code} has no video on this computer yet. Send it from Calibrate (Send to computer) first.`); }
      const s = await stat(a.clip.file);
      r.video = { kind: 'ref', folder: 'vbt', clip: basename(a.clip.file), size: s.size, sha256: await sha256(a.clip.file) };
      await snapshotAnalysis(r, a, 'original');
      await probeAndThumb(r, a.clip.file);
    }
    await save(r);
    return r;
  }
  async function sessionByCode(code) {
    const cal = await loadCalibration(join(videosDir, 'vbt'));
    const want = String(code || '').toUpperCase();
    const a = cal.joined.find((j) => String(j.set.code || '').toUpperCase() === want || j.set.id === code);
    if (!a) throw httpError(404, `No calibration set ${code || ''} on this computer. Send it from Calibrate first.`);
    return a;
  }
  async function sessions() {
    const cal = await loadCalibration(join(videosDir, 'vbt'));
    return cal.joined.map(({ set, raw, clip }) => ({ code: set.code, id: set.id, exercise: set.exercise, exerciseId: set.exerciseId, createdAt: set.createdAt, reps: set.summary?.detected ?? null, video: !!clip, trace: !!raw }));
  }
  async function snapshotAnalysis(r, a, kind) {
    const n = (r.analyses.at(-1)?.n || 0) + 1;
    await mkdir(join(dirOf(r.id), 'analyses'), { recursive: true });
    const snap = { n, kind, attachedAt: Date.now(), set: a.set, raw: a.raw || null, clip: a.clip ? basename(a.clip.file) : null };
    await writeFile(join(dirOf(r.id), 'analyses', `analysis-${n}.json`), JSON.stringify(snap));
    r.analyses.push({ n, kind, code: a.set.code, setId: a.set.id, attachedAt: snap.attachedAt, measurementVersion: a.raw?.record?.measurementVersion || null, trace: !!a.raw, sameVideo: null });
    return snap;
  }
  /** A later run of the same video (re-analysed after a change): kept beside the original, never replacing it. */
  async function attachAnalysis(id, code) {
    const r = await read(id), a = await sessionByCode(code);
    if (r.analyses.some((x) => x.setId === a.set.id && x.measurementVersion === (a.raw?.record?.measurementVersion || null) && x.code === a.set.code)) throw httpError(409, `${a.set.code} is already attached.`);
    let same = null;
    if (a.clip && r.video?.sha256) same = (await sha256(a.clip.file)) === r.video.sha256;
    await snapshotAnalysis(r, a, r.analyses.length ? 'rerun' : 'original');
    r.analyses.at(-1).sameVideo = same;
    if (!r.video && a.clip) { const s = await stat(a.clip.file); r.video = { kind: 'ref', folder: 'vbt', clip: basename(a.clip.file), size: s.size, sha256: await sha256(a.clip.file) }; await probeAndThumb(r, a.clip.file); }
    r.history.push({ at: Date.now(), what: `analysis ${r.analyses.at(-1).n} attached (${a.set.code})` });
    return save(r);
  }
  async function loadAnalysis(id, n) { return readJson(join(dirOf(id), 'analyses', `analysis-${+n}.json`)); }

  async function updateMeta(id, input) {
    const r = await read(id);
    const meta = cleanMeta({ ...r, ...input, context: { ...r.context, ...(input.context || {}) } });
    if (meta.error) throw httpError(400, meta.error);
    if (meta.status !== r.status) {
      r.history.push({ at: Date.now(), what: `status ${r.status} → ${meta.status}` });
      if (meta.status === 'verified') r.verifiedAt = Date.now(); else if (r.status === 'verified') r.verifiedAt = null;
    }
    Object.assign(r, meta);
    return save(r);
  }
  async function remove(id) {
    const dir = dirOf(id);
    if (!(await stat(join(dir, 'report.json')).catch(() => null))) throw httpError(404, 'No such report.');
    await rm(dir, { recursive: true, force: true });   // an uploaded video goes with it; a calibration clip it pointed at stays
  }

  /** Streams an upload into the report folder, then checks ffprobe can read it. */
  async function receiveVideo(id, name, req, { max = 4 * 1024 ** 3 } = {}) {
    const r = await read(id);
    name = basename(String(name || ''));
    if (!name || name.startsWith('.') || /[\\/:*?"<>|\x00-\x1f]/.test(name) || !VIDEO_EXT.has(extname(name).toLowerCase())) throw httpError(415, 'Only .mp4, .mov, .m4v or .webm videos.');
    if (+req.headers['content-length'] > max) throw httpError(413, 'Over 4 GB.');
    if (r.video) throw httpError(409, 'This report already has its video.');
    const dir = join(dirOf(id), 'video'); await mkdir(dir, { recursive: true });
    const part = join(dir, `.${name}.part`), file = join(dir, name);
    await pipeTo(req, part, max).catch(async (e) => { await rm(part, { force: true }); throw e; });
    await rename(part, file);
    const p = probeSummary(await ffprobe(file).catch((e) => ({ error: e.message })));
    if (!p.ok) {
      await rm(file, { force: true });
      throw httpError(415, `This file couldn’t be read as a video (${p.error || 'unknown format'}). Export it from the phone as H.264 .mp4 or .mov and try again.`);
    }
    const s = await stat(file);
    r.video = { kind: 'owned', file: name, size: s.size, sha256: await sha256(file) };
    await probeAndThumb(r, file, p);
    r.history.push({ at: Date.now(), what: `video uploaded (${(s.size / 1024 ** 2).toFixed(1)} MB)` });
    return save(r);
  }
  async function probeAndThumb(r, file, p = null) {
    r.probe = p || probeSummary(await ffprobe(file).catch((e) => ({ error: e.message })));
    const t = r.probe.ok && r.probe.duration ? Math.min(1, r.probe.duration / 2) : 0;
    await run(FFMPEG, ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-ss', String(t + (r.probe.startTime || 0)), '-i', file, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '5', join(dirOf(r.id), 'thumb.jpg')]).catch(() => {});
  }

  /** Adds or edits an issue, then pulls its evidence from the original video. */
  async function saveIssue(id, input) {
    const r = await read(id);
    if (!r.video) throw httpError(409, 'Add the video first.');
    const clean = cleanIssue(input, { duration: r.probe?.duration });
    if (clean.error) throw httpError(400, clean.error);
    let issue = input.id ? r.issues.find((i) => i.id === input.id) : null;
    if (input.id && !issue) throw httpError(404, 'No such issue.');
    const moved = !issue || issue.t !== clean.t || issue.tEnd !== clean.tEnd;
    if (!issue) { issue = { id: newIssueId(), createdAt: Date.now() }; r.issues.push(issue); }
    Object.assign(issue, clean, { updatedAt: Date.now() });
    if (moved) { delete issue.annotation; delete issue.traceImage; issue.evidence = await extractEvidence(r, issue, {}); }
    r.issues.sort((a, b) => a.t - b.t);
    return { report: await save(r), issue };
  }
  async function deleteIssue(id, issueId) {
    const r = await read(id);
    if (!ISSUE_ID_RE.test(String(issueId))) throw httpError(400, 'Not an issue id.');
    r.issues = r.issues.filter((i) => i.id !== issueId);
    await rm(join(dirOf(id), 'frames', issueId), { recursive: true, force: true });
    return save(r);
  }
  /** More frames or a wider window around an issue (the earlier set is replaced only once the new one is decoded). */
  async function refreshEvidence(id, issueId, { widen = 0, max = 12 } = {}) {
    const r = await read(id), issue = r.issues.find((i) => i.id === issueId);
    if (!issue) throw httpError(404, 'No such issue.');
    issue.evidence = await extractEvidence(r, issue, { widen: Math.max(0, Math.min(5, +widen || 0)), max: Math.max(4, Math.min(48, +max || 12)), keepImages: true });
    return { report: await save(r), issue };
  }

  async function extractEvidence(r, issue, { widen = 0, max = issue.tEnd != null ? 16 : 12, keepImages = false } = {}) {
    const v = await videoPath(r), dir = join(dirOf(r.id), 'frames', issue.id), at = Date.now();
    const window = evidenceWindow(issue, { duration: r.probe?.duration, widen });
    const fail = (error) => ({ error, window, widen, max, at, frames: keepImages ? issue.evidence?.frames || [] : [] });
    if (!v.file) return fail(v.why);
    if (!r.probe?.ok) return fail('The video couldn’t be probed, so no frames were taken.');
    const st = r.probe.startTime || 0, tmp = dir + '.tmp';
    await rm(tmp, { recursive: true, force: true }); await mkdir(tmp, { recursive: true });
    const scale = "scale='if(gte(iw,ih),min(1280,iw),-2)':'if(gte(iw,ih),-2,min(1280,ih))'";
    const sel = `select='between(t,${(window[0] + st - 0.0005).toFixed(4)},${(window[1] + st + 0.0005).toFixed(4)})'`;
    let log;
    try {
      log = await run(FFMPEG, ['-hide_banner', '-nostdin', '-v', 'info', '-ss', String(Math.max(0, window[0] + st - 0.25)), '-t', String(window[1] - window[0] + 0.5), '-copyts', '-i', v.file,
        '-vf', `${sel},showinfo,${scale}`, '-fps_mode', 'passthrough', '-q:v', '4', join(tmp, 'f_%04d.jpg')]);
    } catch (e) {
      await rm(tmp, { recursive: true, force: true });
      return fail(e.code === 'ENOENT' ? 'ffmpeg isn’t installed on this computer, so no frames could be taken (winget install Gyan.FFmpeg.Essentials).' : `ffmpeg couldn’t decode this part of the video: ${String(e.message).split('\n').filter(Boolean).slice(-2).join(' ')}`);
    }
    const times = [...log.matchAll(/\[Parsed_showinfo[^\]]*\]\s*n:\s*(\d+)\s+pts:\s*-?\d+\s+pts_time:\s*(-?[\d.]+)/g)].map((m) => +m[2] - st);
    const decoded = (await readdir(tmp)).filter((f) => /^f_\d{4}\.jpg$/.test(f)).sort();
    if (!decoded.length || decoded.length !== times.length) {
      await rm(tmp, { recursive: true, force: true });
      return fail(decoded.length ? `Decoded ${decoded.length} frames but read ${times.length} timestamps, so the frames were not kept.` : `No frames could be decoded between ${fmtTime(window[0])} and ${fmtTime(window[1])}.`);
    }
    const frames = decoded.map((src, k) => ({ src, t: Math.round(times[k] * 10000) / 10000 }));
    const kept = pickFrames(frames, issue, { max });
    const keep = keepImages ? ['annotated.png', 'trace.png'] : [];
    const old = await readdir(dir).catch(() => []);
    await mkdir(dir, { recursive: true });
    for (const f of old) if (!keep.includes(f)) await rm(join(dir, f), { force: true });
    const out = [];
    for (const [k, f] of kept.entries()) { const file = frameName(k, f.t, f.role); await rename(join(tmp, f.src), join(dir, file)); out.push({ file, t: f.t, role: f.role }); }
    await rm(tmp, { recursive: true, force: true });
    const marked = out.find((f) => f.role === 'marked');
    const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t), fps = r.probe.fps || 30;
    return {
      window, widen, max, at, decoded: frames.length, frames: out,
      markedOffset: marked ? Math.round((marked.t - issue.t) * 10000) / 10000 : null,
      maxGap: gaps.length ? Math.round(Math.max(...gaps) * 10000) / 10000 : null,
      note: gaps.some((g) => g > 2.5 / fps) ? 'There are gaps between decoded frames longer than two frame intervals (variable frame rate or dropped frames). Frames are shown at their real times.' : null,
      source: `ffmpeg, presentation times from showinfo, minus the stream start time (${st} s)`,
    };
  }

  /** The developer's marks on the marked frame, or the analysis trace drawn by the page (PNG). */
  async function saveImage(id, issueId, kind, dataUrl, shapes = null) {
    const r = await read(id), issue = r.issues.find((i) => i.id === issueId);
    if (!issue) throw httpError(404, 'No such issue.');
    if (!['annotated', 'trace'].includes(kind)) throw httpError(400, 'Unknown image.');
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw httpError(400, 'Expected a PNG.');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 6 * 1024 ** 2 || buf.readUInt32BE(0) !== 0x89504e47) throw httpError(400, 'Not a PNG, or over 6 MB.');
    const dir = join(dirOf(id), 'frames', issueId); await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${kind}.png`), buf);
    if (kind === 'annotated') issue.annotation = { file: 'annotated.png', base: issue.evidence?.frames?.find((f) => f.role === 'marked')?.file || null, shapes: Array.isArray(shapes) ? shapes.slice(0, 20) : [], at: Date.now() };
    else issue.traceImage = { file: 'trace.png', analysis: +shapes?.analysis || null, at: Date.now(), note: 'Drawn by the reports page from the analysis snapshot’s saved trace.' };
    return save(r);
  }
  function framePath(id, issueId, file) {
    if (!ISSUE_ID_RE.test(String(issueId)) || !/^[\w.-]+\.(jpg|png)$/.test(String(file))) throw httpError(400, 'Bad frame.');
    return join(dirOf(id), 'frames', issueId, file);
  }

  async function slicesFor(r) {
    const snaps = [];
    for (const a of r.analyses || []) { const s = await loadAnalysis(r.id, a.n); if (s) snaps.push(s); }
    const out = {};
    for (const i of r.issues) out[i.id] = snaps.map((s) => analysisSlice(s, i.evidence?.window || evidenceWindow(i, { duration: r.probe?.duration }))).filter(Boolean);
    return { snaps, slices: out };
  }

  /** Writes the Claude Code bundle folder; returns its path, the prompt and what's in it. */
  async function exportBundle(id) {
    const r = await read(id);
    r.handoff = { state: 'exporting', at: Date.now() }; await save(r);
    try {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
      const out = join(dirOf(id), 'export', stamp);
      await rm(out, { recursive: true, force: true }); await mkdir(join(out, 'frames'), { recursive: true });
      const { snaps, slices } = await slicesFor(r);
      const files = { exportedAt: Date.now(), diagnostics: {} };
      for (const i of r.issues) {
        const src = join(dirOf(id), 'frames', i.id);
        if (await stat(src).catch(() => null)) { await mkdir(join(out, 'frames', i.id), { recursive: true }); for (const f of await readdir(src)) await copyFile(join(src, f), join(out, 'frames', i.id, f)); }
        if (snaps.length || i.evidence) {
          await mkdir(join(out, 'diagnostics'), { recursive: true });
          await writeFile(join(out, 'diagnostics', `${i.id}.json`), JSON.stringify({ issue: i, evidence: i.evidence || null, analyses: slices[i.id] || [], note: snaps.length ? 'Slices of the attached analyses around this moment, times in video seconds.' : 'No analysis attached: no reps, trace or velocities exist for this video.' }, null, 1));
          files.diagnostics[i.id] = true;
        }
      }
      if (snaps.length) { await mkdir(join(out, 'analyses'), { recursive: true }); for (const s of snaps) await writeFile(join(out, 'analyses', `analysis-${s.n}.json`), JSON.stringify(s, null, 1)); }
      const v = await videoPath(r);
      let video = null;
      if (v.file) {
        await mkdir(join(out, 'video'), { recursive: true });
        const dest = join(out, 'video', basename(v.file));
        const linked = await link(v.file, dest).then(() => true).catch(() => false);
        video = linked ? { file: `video/${basename(v.file)}`, included: true, sha256: r.video.sha256, bytes: r.video.size, changedSinceReport: !!v.changed } : { ref: v.file, included: false, sha256: r.video.sha256, bytes: r.video.size };
        if (!linked) await writeFile(join(out, 'video', 'WHERE.txt'), `The original video is at:\n${v.file}\n`);
      }
      const manifest = bundleManifest(r, { files, video });
      manifest.video = video; manifest.videoProblem = v.file ? null : v.why; manifest.probe = r.probe;
      await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
      const { handoff, ...data } = r;
      await writeFile(join(out, 'report.json'), JSON.stringify(data, null, 1));
      await writeFile(join(out, 'REPORT.md'), reportMarkdown({ ...r, analyses: snaps }, { manifest, video, probe: r.probe, slices }));
      const prompt = claudePrompt(r, out);
      await writeFile(join(out, 'PROMPT.txt'), prompt + '\n');
      const missing = await missingLinks(out, manifest);
      if (missing.length) throw new Error(`Bundle is missing ${missing.join(', ')}`);
      await pruneExports(join(dirOf(id), 'export'), 5);
      const fresh = await read(id);
      fresh.handoff = { state: 'exported', at: Date.now(), path: out, prompt, files: await countFiles(out), note: 'Exported is not the same as read: Claude Code has the report only once it opens this folder or fetches it over MCP.' };
      fresh.history.push({ at: Date.now(), what: `exported for Claude Code (${stamp})` });
      await save(fresh);
      return fresh.handoff;
    } catch (e) {
      const fresh = await read(id); fresh.handoff = { state: 'failed', at: Date.now(), error: e.message }; await save(fresh);
      throw httpError(500, `Export failed: ${e.message}`);
    }
  }
  /** A zip of the latest bundle for another computer; the video goes in when asked and small enough. */
  async function zipBundle(id, { withVideo = false } = {}) {
    const r = await read(id);
    if (r.handoff?.state !== 'exported' || !(await stat(r.handoff.path).catch(() => null))) throw httpError(409, 'Export the report first.');
    const zip = join(dirOf(id), 'export', `${basename(r.handoff.path)}${withVideo ? '-with-video' : ''}.zip`);
    if (await stat(zip).catch(() => null)) return zip;
    const v = await videoPath(r), tooBig = withVideo && r.video?.size > BUNDLE_VIDEO_MAX;
    if (withVideo && tooBig) throw httpError(413, `The video is ${(r.video.size / 1024 ** 2).toFixed(0)} MB, over the ${BUNDLE_VIDEO_MAX / 1024 ** 2} MB zip limit. Download without it; the bundle names where it is on this computer.`);
    const items = (await readdir(r.handoff.path)).filter((f) => withVideo || f !== 'video');
    if (!withVideo && v.file) await writeFile(join(r.handoff.path, 'VIDEO-NOT-INCLUDED.txt'), `The original video was left out of this zip. On the computer that made the report it is at:\n${v.file}\nsha256 ${r.video.sha256}\n`);
    if (!withVideo && v.file) items.push('VIDEO-NOT-INCLUDED.txt');
    await run(TAR, ['-a', '-c', '-f', zip, '-C', r.handoff.path, ...[...new Set(items)]]).catch((e) => { throw httpError(500, `Couldn’t make the zip: ${e.message}`); });
    return zip;
  }

  async function logRetrieval(id, what) {
    const f = join(dirOf(id), 'retrievals.json'), list = (await readJson(f)) || [];
    list.push({ at: Date.now(), ...what }); await writeFile(f, JSON.stringify(list.slice(-200)));
  }
  const retrievals = async (id) => (await readJson(join(dirOf(id), 'retrievals.json'))) || [];

  return { base, dirOf, read, save, list, create, sessions, attachAnalysis, loadAnalysis, updateMeta, remove, receiveVideo, videoPath, saveIssue, deleteIssue, refreshEvidence, saveImage, framePath, slicesFor, exportBundle, zipBundle, logRetrieval, retrievals };
}

// ── helpers ──
export function httpError(status, message) { const e = new Error(message); e.status = status; return e; }
async function readJson(f) { try { return JSON.parse(await readFile(f, 'utf8')); } catch { return null; } }
function run(cmd, args, { timeout = 180000 } = {}) {
  return new Promise((resolveP, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let err = '', out = '';
    const timer = setTimeout(() => { p.kill(); reject(new Error(`${basename(cmd)} took too long`)); }, timeout);
    p.stdout.on('data', (b) => { out += b; if (out.length > 4e6) out = out.slice(-2e6); });
    p.stderr.on('data', (b) => { err += b; if (err.length > 4e6) err = err.slice(-2e6); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', (code) => { clearTimeout(timer); code === 0 ? resolveP(err + out) : reject(new Error(err.slice(-600) || `${basename(cmd)} exited ${code}`)); });
  });
}
async function ffprobe(file) {
  const out = await new Promise((res, rej) => execFile(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,nb_frames,duration,start_time:stream_tags=rotate:stream_side_data=rotation:format=duration,format_name', '-of', 'json', file], { windowsHide: true, maxBuffer: 4e6 }, (e, so, se) => (e ? rej(new Error(e.code === 'ENOENT' ? 'ffprobe isn’t installed' : (se || e.message).trim().split('\n').pop())) : res(so))));
  return JSON.parse(out);
}
function sha256(file) {
  return new Promise((res, rej) => { const h = createHash('sha256'); createReadStream(file).on('data', (c) => h.update(c)).on('end', () => res(h.digest('hex'))).on('error', rej); });
}
async function pipeTo(req, file, max) {
  const { createWriteStream } = await import('node:fs');
  let bytes = 0;
  await new Promise((done, fail) => {
    const out = createWriteStream(file);
    req.on('data', (c) => { bytes += c.length; if (bytes > max) { req.unpipe(out); out.destroy(); req.resume(); fail(httpError(413, 'Over 4 GB.')); } });
    req.on('aborted', () => { out.destroy(); fail(httpError(400, 'Upload stopped before the end. Try again.')); });
    out.on('error', fail); out.on('finish', done);
    req.pipe(out);
  });
  if (!bytes) throw httpError(400, 'The upload was empty.');
}
async function gitHead(root) {
  return new Promise((res) => execFile('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, windowsHide: true }, (e, so) => res(e ? null : so.trim())));
}
async function missingLinks(dir, manifest) {
  const need = [manifest.readme, manifest.data, ...manifest.analyses.map((a) => a.file), ...manifest.issues.flatMap((i) => [...i.frames.map((f) => f.file), i.annotated, i.traceImage, i.diagnostics].filter(Boolean)), manifest.video?.included ? manifest.video.file : null].filter(Boolean);
  const miss = [];
  for (const f of need) if (!(await stat(join(dir, f)).catch(() => null))) miss.push(f);
  return miss;
}
async function countFiles(dir) { let n = 0; for (const e of await readdir(dir, { withFileTypes: true })) n += e.isDirectory() ? await countFiles(join(dir, e.name)) : 1; return n; }
async function pruneExports(dir, keep) {
  const folders = (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  for (const f of folders.slice(0, Math.max(0, folders.length - keep))) { await rm(join(dir, f), { recursive: true, force: true }); await rm(join(dir, `${f}.zip`), { force: true }); await rm(join(dir, `${f}-with-video.zip`), { force: true }); }
}
