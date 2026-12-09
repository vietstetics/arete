// Laptop side of the Validation Lab's videos, mounted by the dev server (scripts/dev-server.mjs) behind its
// home-network/pairing check. The phone sends each lab recording's original video here; the bytes are
// hashed as they arrive and kept only if the SHA-256 matches what the phone computed. Videos never go to
// the cloud and validation-data/ is gitignored.
//
//   POST /__dev/lab-video?session=S-…&sha=<hex>&ext=mp4   the video (body = bytes) → { ok, path, sha256, bytes }
//   GET  /__dev/lab-video?session=S-…                     the video, with byte ranges (for the review page)
//   GET  /__dev/lab-info                                  { commit, videos: [session ids on this laptop] }
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const SID = /^S-\d{8}-[a-z0-9]{4,12}$/, SHA = /^[0-9a-f]{64}$/, EXT = /^(mp4|mov|webm|m4v)$/;
const TYPES = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' };
const MAX = 2 * 1024 ** 3;

export function labVideoRoutes({ dir, root = process.cwd() }) {
  const videos = join(dir, 'videos');
  const find = async (session) => { const names = await readdir(videos).catch(() => []); return names.find((n) => n.startsWith(`${session}.`) && !n.endsWith('.sha256') && !n.endsWith('.part')) || null; };
  return async function handle(route, req, res, url, send) {
    if (route === 'lab-info' && req.method === 'GET') {
      let commit = null; try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim(); } catch {}
      const names = await readdir(videos).catch(() => []);
      return send(res, 200, { commit, videos: names.filter((n) => SID.test(n.split('.')[0]) && !/\.(part|sha256)$/.test(n)).map((n) => n.split('.')[0]) }), true;
    }
    if (route !== 'lab-video') return false;
    const session = url.searchParams.get('session') || '';
    if (!SID.test(session)) return send(res, 400, { error: 'Bad session id' }), true;
    if (req.method === 'GET') {
      const name = await find(session); if (!name) return send(res, 404, { error: 'Not on this laptop' }), true;
      const file = join(videos, name), st = await stat(file), type = TYPES[name.split('.').pop()] || 'application/octet-stream';
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (m) {
        const start = m[1] ? +m[1] : 0, end = m[2] ? Math.min(+m[2], st.size - 1) : st.size - 1;
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
        createReadStream(file, { start, end }).pipe(res); return true;
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes' }); createReadStream(file).pipe(res); return true;
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'POST or GET' }), true;
    const sha = url.searchParams.get('sha') || '', ext = (url.searchParams.get('ext') || 'mp4').toLowerCase();
    if (!SHA.test(sha) || !EXT.test(ext)) return send(res, 400, { error: 'Bad checksum or file type' }), true;
    await mkdir(videos, { recursive: true });
    const final = join(videos, `${session}.${ext}`), mark = `${final}.sha256`;
    if ((await readFile(mark, 'utf8').catch(() => '')).trim() === sha && (await stat(final).catch(() => null))) {
      req.resume(); await new Promise((ok) => req.on('end', ok));
      return send(res, 200, { ok: true, path: `videos/${session}.${ext}`, sha256: sha, existed: true }), true;
    }
    const part = `${final}.part`, h = createHash('sha256'); let bytes = 0;
    await new Promise((ok, bad) => {
      const out = createWriteStream(part);
      req.on('data', (d) => { bytes += d.length; if (bytes > MAX) { req.destroy(); bad(new Error('too big')); return; } h.update(d); });
      req.pipe(out); out.on('finish', ok); out.on('error', bad); req.on('error', bad);
    }).catch(async (e) => { await rm(part, { force: true }); throw e; });
    const got = h.digest('hex');
    if (got !== sha) { await rm(part, { force: true }); return send(res, 422, { error: 'The video arrived damaged (checksum mismatch): send it again', sha256: got }), true; }
    await rename(part, final); await writeFile(mark, sha);
    console.log(`  lab video saved: ${session}.${ext} (${(bytes / 1e6).toFixed(1)} MB, checksum ok)`);
    return send(res, 200, { ok: true, path: `videos/${session}.${ext}`, sha256: got, bytes }), true;
  };
}
