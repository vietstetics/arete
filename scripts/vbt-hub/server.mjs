// VBT hub (vbt-hub.html): the dev server's /__vbt/* routes. Upload gym videos from the phone into
// "VBT speeds/<muscle>/<exercise>/videos/" and show progress from each exercise's Vitruve sheet.
// Behind a password (kept in test-videos/VBT DASHBOARD.txt) and the home network. Videos are written
// byte for byte as the phone sends them, never re-encoded, and checked against the size the phone declared.
import { createWriteStream } from 'node:fs';
import { readFile, readdir, stat, mkdir, rename, rm, writeFile, utimes } from 'node:fs/promises';
import { join, extname, basename } from 'node:path';
import { randomBytes, randomInt, createHmac, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readSheet, dateKey } from './xlsx.mjs';

const VIDEO = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const MAX_UPLOAD = 8 * 1024 ** 3;
const TARGET_REPS = 100, TARGET_DAYS = 3;
const WORDS = ['plate', 'squat', 'barbell', 'chalk', 'rack', 'press', 'cable', 'tempo', 'spotter', 'deadlift', 'bench', 'pulley', 'sled', 'kettle', 'dumbbell', 'iron', 'grip', 'stack', 'lever', 'hinge'];
const safeName = (n) => typeof n === 'string' && n.length > 0 && n.length <= 160 && !n.startsWith('.') && !/[\\/:*?"<>|\x00-\x1f]/.test(n) && n.trim() === n;

export async function vbtHubRoutes({ sheetsDir, videosDir, host, send, readJson, onHomeNetwork }) {
  await mkdir(videosDir, { recursive: true });
  const passFile = join(videosDir, 'VBT DASHBOARD.txt'), secretFile = join(videosDir, '.vbt-secret');
  let password = /^Password: (.+)$/m.exec(await readFile(passFile, 'utf8').catch(() => ''))?.[1]?.trim();
  if (!password) password = `${WORDS[randomInt(WORDS.length)]}-${WORDS[randomInt(WORDS.length)]}-${randomInt(100, 1000)}`;
  await writeFile(passFile, [
    'VBT hub: upload gym videos and track progress.',
    '',
    `Link (phone and computer, home Wi-Fi): ${host}/vbt-hub.html`,
    `Password: ${password}`,
    '',
    'To change the password, edit the line above and restart the dev server (npm run dev:autostart).',
    '',
  ].join('\r\n'));
  let secret = (await readFile(secretFile, 'utf8').catch(() => '')).trim();
  if (!/^[a-f0-9]{64}$/.test(secret)) { secret = randomBytes(32).toString('hex'); await writeFile(secretFile, secret); }
  const token = createHmac('sha256', secret).update('vbt-hub:' + password).digest('hex');
  const eq = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const cookieOf = (req) => /(?:^|;\s*)vbt=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  const fails = new Map();

  async function exerciseDir(muscle, exercise) {
    if (!safeName(muscle) || !safeName(exercise)) return null;
    const p = join(sheetsDir, muscle, exercise);
    return (await stat(p).catch(() => null))?.isDirectory() ? p : null;
  }

  const probes = new Map();
  function probe(file, st) {
    const key = `${file}|${st.size}|${st.mtimeMs}`;
    if (probes.has(key)) return probes.get(key);
    const p = new Promise((done) => execFile(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,avg_frame_rate,bit_rate:stream_tags=rotate:stream_side_data=rotation:format=duration,bit_rate', '-of', 'json', file], { timeout: 20000 }, (err, out) => {
      if (err) return done(null);
      try {
        const j = JSON.parse(out), s = j.streams?.[0] || {};
        const [a, b] = String(s.avg_frame_rate || '0/1').split('/').map(Number);
        const rot = Math.abs(+(s.tags?.rotate ?? s.side_data_list?.find((d) => d.rotation != null)?.rotation ?? 0));
        const portrait = rot % 180 === 90;
        done({ codec: s.codec_name || null, width: portrait ? s.height : s.width, height: portrait ? s.width : s.height, fps: b ? Math.round((a / b) * 100) / 100 : null,
          duration: +j.format?.duration || null, mbps: Math.round((+(s.bit_rate || j.format?.bit_rate) || 0) / 1e4) / 100 || null });
      } catch { done(null); }
    }));
    probes.set(key, p);
    return p;
  }

  const sheets = new Map();
  async function sheetStats(file) {
    const st = await stat(file).catch(() => null);
    if (!st) return { error: 'No sheet' };
    const hit = sheets.get(file);
    if (hit && hit.mtime === st.mtimeMs) return hit.stats;
    let stats;
    try {
      const rows = readSheet(await readFile(file), 'Reps').slice(1).filter(Boolean);
      const reps = rows.filter((r) => typeof r[7] === 'number' && r[7] > 0);
      const days = new Set(reps.map((r) => dateKey(r[1])).filter(Boolean));
      const sets = new Set(reps.map((r) => `${r[0] ?? '?'}|${dateKey(r[1]) ?? '?'}|${r[5] ?? '?'}`));
      const codes = new Set(reps.map((r) => r[0]).filter((c) => typeof c === 'string' && c.trim()).map((c) => c.trim()));
      const checks = rows.map((r) => typeof r[10] === 'string' ? r[10].trim() : '').filter(Boolean);
      const speeds = reps.map((r) => r[7]);
      stats = { reps: reps.length, sets: sets.size, days: days.size, codes: [...codes], lastDate: [...days].sort().pop() || null,
        checked: checks.length, missed: checks.filter((c) => /missed/i.test(c)).length, extra: checks.filter((c) => /extra/i.test(c)).length, unclear: checks.filter((c) => /unclear/i.test(c)).length,
        fast: speeds.filter((v) => v > 0.8).length, medium: speeds.filter((v) => v >= 0.5 && v <= 0.8).length, slow: speeds.filter((v) => v < 0.5).length };
    } catch (e) {
      stats = { error: /zip/.test(e.message) ? 'Sheet is open or not saved as .xlsx' : 'Could not read the sheet' };
    }
    sheets.set(file, { mtime: st.mtimeMs, stats });
    return stats;
  }

  async function status() {
    const muscles = [];
    for (const m of (await readdir(sheetsDir, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && safeName(d.name)).sort((a, b) => a.name.localeCompare(b.name))) {
      const exercises = [];
      for (const e of (await readdir(join(sheetsDir, m.name), { withFileTypes: true })).filter((d) => d.isDirectory() && safeName(d.name)).sort((a, b) => a.name.localeCompare(b.name))) {
        const dir = join(sheetsDir, m.name, e.name);
        const files = await readdir(dir).catch(() => []);
        const sheet = files.find((f) => f.toLowerCase().endsWith('.xlsx') && !f.startsWith('~$'));
        const vids = [];
        for (const f of await readdir(join(dir, 'videos')).catch(() => [])) {
          if (!VIDEO.has(extname(f).toLowerCase()) || f.startsWith('.')) continue;
          const st = await stat(join(dir, 'videos', f)).catch(() => null);
          if (st) vids.push({ name: f, size: st.size, at: st.mtimeMs, info: await probe(join(dir, 'videos', f), st) });
        }
        vids.sort((a, b) => b.at - a.at);
        const s = sheet ? await sheetStats(join(dir, sheet)) : { error: 'No sheet' };
        // A FINISHED.txt in the exercise's folder marks it finished by hand (calibrated early, fewer reps or days).
        const finished = files.includes('FINISHED.txt');
        const done = finished || (!s.error && s.reps >= TARGET_REPS && s.days >= TARGET_DAYS);
        exercises.push({ name: e.name, sheet: sheet || null, stats: s, videos: vids, done, finished });
      }
      muscles.push({ name: m.name, exercises });
    }
    return { muscles, target: { reps: TARGET_REPS, days: TARGET_DAYS }, at: Date.now() };
  }

  /** Returns true when it answered. */
  return async function handle(req, res, url) {
    if (!url.pathname.startsWith('/__vbt/')) return false;
    const route = url.pathname.slice('/__vbt/'.length);
    const ip = String(req.socket.remoteAddress || '');
    if (!onHomeNetwork(ip)) return send(res, 403, { error: 'Only on the home Wi-Fi.' }), true;

    if (route === 'login' && req.method === 'POST') {
      const f = fails.get(ip) || { n: 0, at: 0 };
      if (Date.now() - f.at > 10 * 60_000) { f.n = 0; f.at = Date.now(); }
      if (f.n >= 10) return send(res, 429, { error: 'Too many tries. Wait 10 minutes.' }), true;
      const { password: tried } = await readJson(req, 2000);
      if (!eq(String(tried || '').trim().toLowerCase(), password.toLowerCase())) { f.n++; fails.set(ip, f); return send(res, 401, { error: 'Wrong password.' }), true; }
      fails.delete(ip);
      res.setHeader('Set-Cookie', `vbt=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`);
      return send(res, 200, { ok: true }), true;
    }
    if (route === 'logout' && req.method === 'POST') {
      res.setHeader('Set-Cookie', 'vbt=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
      return send(res, 200, { ok: true }), true;
    }
    if (!eq(cookieOf(req), token)) return send(res, 401, { error: 'Password needed.' }), true;

    if (route === 'status' && req.method === 'GET') return send(res, 200, await status()), true;

    if (route === 'upload' && req.method === 'POST') {
      // Watch for a dropped connection from the start: it can close while the checks below are awaited.
      let cut = false;
      req.on('close', () => { if (!req.complete) cut = true; });
      const dir = await exerciseDir(url.searchParams.get('muscle'), url.searchParams.get('exercise'));
      if (!dir) return send(res, 400, { error: 'Pick a muscle and exercise.' }), true;
      const orig = basename(url.searchParams.get('name') || '');
      const code = (url.searchParams.get('code') || '').trim().toUpperCase();
      if (code && !/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(code)) return send(res, 400, { error: 'Video code: letters, numbers and dashes only.' }), true;
      let name = code ? `${code} - ${orig}` : orig;
      if (!safeName(name) || !VIDEO.has(extname(name).toLowerCase())) return send(res, 400, { error: 'Only .mp4, .mov, .m4v or .webm videos.' }), true;
      const declared = +req.headers['content-length'];
      if (!(declared > 0)) return send(res, 411, { error: 'The phone did not say the file size.' }), true;
      if (declared > MAX_UPLOAD) return send(res, 413, { error: 'Over 8 GB.' }), true;
      const vdir = join(dir, 'videos');
      await mkdir(vdir, { recursive: true });
      const same = await stat(join(vdir, name)).catch(() => null);
      if (same && same.size === declared) { req.resume(); if (!req.readableEnded && !cut) await new Promise((r) => { req.on('end', r); req.on('close', r); }); return send(res, 200, { ok: true, name, already: true, bytes: same.size }), true; }
      const stem = basename(name, extname(name)), ext = extname(name);
      for (let i = 2; await stat(join(vdir, name)).catch(() => null); i++) name = `${stem} (${i})${ext}`;
      const part = join(vdir, `.${name}.part`);
      console.log(`VBT hub: receiving ${basename(dir)}/${name} (${(declared / 1024 ** 2).toFixed(1)} MB)…`);
      let bytes = 0;
      await new Promise((done, fail) => {
        if (cut) return fail(new Error('Upload stopped before the end.'));
        const out = createWriteStream(part);
        req.on('data', (c) => { bytes += c.length; });
        req.on('close', () => { if (!req.complete) { out.destroy(); fail(new Error('Upload stopped before the end.')); } });
        req.on('error', (e) => { out.destroy(); fail(e); });
        out.on('error', fail); out.on('finish', done);
        req.pipe(out);
      }).catch(async (e) => { await rm(part, { force: true }); throw e; });
      if (bytes !== declared) { await rm(part, { force: true }); return send(res, 400, { error: `Only ${bytes} of ${declared} bytes arrived. Nothing was saved; try again.` }), true; }
      await rename(part, join(vdir, name));
      const at = +url.searchParams.get('mtime');
      if (at > 1e12 && at < Date.now() + 864e5) await utimes(join(vdir, name), new Date(), new Date(at)).catch(() => {});
      console.log(`VBT hub: added ${basename(dir)}/videos/${name} (${(bytes / 1024 ** 2).toFixed(1)} MB, exact size)`);
      const st = await stat(join(vdir, name));
      return send(res, 200, { ok: true, name, bytes, info: await probe(join(vdir, name), st) }), true;
    }
    return send(res, 404, { error: 'Unknown' }), true;
  };
}
