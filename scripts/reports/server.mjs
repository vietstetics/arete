// The dev server's report routes (/__dev/report*), for reports.html. Mounted by scripts/dev-server.mjs after
// its own pairing check, so only a paired device (or one on the home network, unless DEV_REQUIRE_KEY=1)
// reaches any of them. Storage and evidence: scripts/reports/store.mjs.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, basename } from 'node:path';
import { reportStore } from './store.mjs';
import { analysisContext } from '../../features/reports/model.js';

const TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };

export function reportRoutes({ videosDir, root, readJson, send }) {
  const store = reportStore({ videosDir, root });

  async function streamFile(req, res, file, type, { download = null } = {}) {
    const s = await stat(file).catch(() => null);
    if (!s) return send(res, 404, { error: 'Not found' });
    const extra = download ? { 'Content-Disposition': `attachment; filename="${download.replace(/[^\w.-]/g, '_')}"` } : {};
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) {
      const start = m[1] ? +m[1] : Math.max(0, s.size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], s.size - 1) : s.size - 1;
      if (start > end || start >= s.size) { res.writeHead(416, { 'Content-Range': `bytes */${s.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': end - start + 1, 'Content-Range': `bytes ${start}-${end}/${s.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...extra });
      return createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': s.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store', ...extra });
    createReadStream(file).pipe(res);
  }
  const withState = async (r) => {
    const v = await store.videoPath(r);
    return { ...r, videoOk: !!v.file, videoProblem: v.why, videoChanged: !!v.changed, retrievals: await store.retrievals(r.id) };
  };

  /** Returns true when it answered. */
  return async function handle(route, req, res, url) {
    if (!route.startsWith('report')) return false;
    const id = url.searchParams.get('id'), m = req.method;
    try {
      if (route === 'reports' && m === 'GET') return send(res, 200, { reports: await store.list() }), true;
      if (route === 'report-sessions' && m === 'GET') return send(res, 200, { sessions: await store.sessions() }), true;
      if (route === 'report' && m === 'POST') return send(res, 200, await withState(await store.create(await readJson(req)))), true;
      if (route === 'report' && m === 'GET') return send(res, 200, await withState(await store.read(id))), true;
      if (route === 'report-meta' && m === 'POST') return send(res, 200, await withState(await store.updateMeta(id, await readJson(req)))), true;
      if (route === 'report-delete' && m === 'POST') { await store.remove(id); return send(res, 200, { ok: true }), true; }
      if (route === 'report-video' && m === 'POST') return send(res, 200, await withState(await store.receiveVideo(id, url.searchParams.get('name'), req))), true;
      if (route === 'report-video' && m === 'GET') {
        const r = await store.read(id), v = await store.videoPath(r);
        if (!v.file) return send(res, 410, { error: v.why }), true;
        return await streamFile(req, res, v.file, TYPES[extname(v.file).toLowerCase()] || 'application/octet-stream'), true;
      }
      if (route === 'report-thumb' && m === 'GET') return await streamFile(req, res, `${store.dirOf(id)}/thumb.jpg`, 'image/jpeg'), true;
      if (route === 'report-issue' && m === 'POST') { const { report, issue } = await store.saveIssue(id, await readJson(req)); return send(res, 200, { report: await withState(report), issue }), true; }
      if (route === 'report-issue-delete' && m === 'POST') return send(res, 200, await withState(await store.deleteIssue(id, url.searchParams.get('issue')))), true;
      if (route === 'report-evidence' && m === 'POST') { const { report, issue } = await store.refreshEvidence(id, url.searchParams.get('issue'), await readJson(req)); return send(res, 200, { report: await withState(report), issue }), true; }
      if (route === 'report-image' && m === 'POST') { const b = await readJson(req, 9_000_000); return send(res, 200, await withState(await store.saveImage(id, url.searchParams.get('issue'), url.searchParams.get('kind'), b.png, b.shapes ?? b.meta))), true; }
      if (route === 'report-frame' && m === 'GET') { const f = store.framePath(id, url.searchParams.get('issue'), url.searchParams.get('file')); return await streamFile(req, res, f, f.endsWith('.png') ? 'image/png' : 'image/jpeg'), true; }
      if (route === 'report-analysis' && m === 'POST') return send(res, 200, await withState(await store.attachAnalysis(id, (await readJson(req)).code))), true;
      if (route === 'report-analysis' && m === 'GET') {
        const a = await store.loadAnalysis(id, url.searchParams.get('n'));
        if (!a) return send(res, 404, { error: 'No such analysis.' }), true;
        const clipT0 = a.set?.clipT0 ?? a.raw?.clipT0 ?? 0, vt = (t) => (Number.isFinite(t) ? Math.round((t - clipT0) * 1000) / 1000 : null);
        return send(res, 200, {
          n: a.n, kind: a.kind, context: analysisContext(a), rows: a.set?.rows || [],
          reps: (a.raw?.record?.reps || []).map((r) => ({ n: r.n, result: r.result, why: r.why || '', start: vt(r.tStart), end: vt(r.tEnd), T: r.T ?? null, mcv: r.mcv ?? null, peak: r.peak ?? null, view: r.cameraView?.score ?? null })),
          points: (a.raw?.record?.observations?.points || []).map(([t, y]) => [vt(t), y]), positionUnits: a.raw?.record?.observations?.positionUnits || null,
        }), true;
      }
      if (route === 'report-export' && m === 'POST') return send(res, 200, await store.exportBundle(id)), true;
      if (route === 'report-zip' && m === 'GET') { const z = await store.zipBundle(id, { withVideo: url.searchParams.get('video') === '1' }); return await streamFile(req, res, z, 'application/zip', { download: basename(z) }), true; }
    } catch (e) {
      send(res, e.status || 500, { error: e.message || 'Failed' });
      return true;
    }
    send(res, 404, { error: 'Unknown report route' });
    return true;
  };
}
