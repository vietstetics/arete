// Captures Arete screens at iPhone 16 size (393x852 @3x) from a local static server.
// usage: node capture.mjs <repoRoot> <outDir> <pagesJson>
// A page entry: { name, url, wait, script | scriptFile, reload, after, afterWait, shots:[ms...], noshot, scrollY }
// localStorage persists across entries (one browser profile, one origin); the first entry should seed it.
import { createServer } from 'node:http';
import { access, readFile, mkdtemp, mkdir } from 'node:fs/promises';
import { resolve, extname, sep, join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const [root, outDir] = process.argv.slice(2, 4).map((p) => resolve(p));
const pagesPath = resolve(process.argv[4]);
const req = createRequire(join(root, 'package.json'));
const { default: puppeteer } = await import(pathToFileURL(req.resolve('puppeteer-core')).href);
const pages = JSON.parse(await readFile(pagesPath, 'utf8'));
await mkdir(outDir, { recursive: true });

const candidates = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
let executablePath;
for (const p of candidates) { try { await access(p); executablePath = p; break; } catch {} }
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = createServer(async (rq, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(rq.url, 'http://localhost').pathname));
    if (path !== root && !path.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
    const data = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'arete-shots-'));
const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir: profile });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (const p of pages) {
    const page = await browser.newPage();
    await page.setViewport({ width: 393, height: Number(process.env.VH || 852), deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
    await page.setRequestInterception(true);
    page.on('request', (r) => (r.url().startsWith(origin) || r.url().startsWith('data:') || r.url().startsWith('blob:') || /fonts\.(googleapis|gstatic)\.com|jsdelivr|unpkg/.test(r.url()) ? r.continue() : r.abort()));
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.evaluateOnNewDocument(() => { let auth; Object.defineProperty(window, 'Auth', { configurable: true, get: () => auth, set: (v) => { auth = v; if (v?.CFG) { v.CFG.url = ''; v.CFG.anonKey = ''; } } }); });
    await page.evaluateOnNewDocument(() => { if (!localStorage.getItem('arete_session')) localStorage.setItem('arete_session', JSON.stringify({ email: 'demo@example.invalid', at: Date.now() })); });
    await page.goto(`${origin}/${p.url}`, { waitUntil: 'networkidle0', timeout: 60000 }).catch((e) => errs.push('goto: ' + e.message));
    await page.addStyleTag({ content: '#splash,.splash,#launch,.launch-overlay{display:none!important} *{caret-color:transparent!important}' }).catch(() => {});
    await sleep(p.wait ?? 1200);
    const script = p.scriptFile ? await readFile(resolve(dirname(pagesPath), p.scriptFile), 'utf8') : p.script;
    if (script) { try { const out = await page.evaluate(script); if (out !== undefined) console.log(p.name, 'script ->', JSON.stringify(out)); } catch (e) { errs.push('script: ' + e.message); } }
    if (p.reload) { await page.reload({ waitUntil: 'networkidle0' }); await page.addStyleTag({ content: '#splash,.splash{display:none!important}' }).catch(() => {}); await sleep(p.wait ?? 1200); }
    if (p.after) { try { await page.evaluate(p.after); } catch (e) { errs.push('after: ' + e.message); } await sleep(p.afterWait ?? 800); }
    if (p.scrollY != null) { await page.evaluate((y) => { const m = document.querySelector('.main'); if (m && m.scrollHeight > m.clientHeight + 5) m.scrollTo(0, y); window.scrollTo(0, y); }, p.scrollY); await sleep(400); }
    if (p.noshot) { /* seed only */ }
    else if (p.shots) { let k = 0; for (const ms of p.shots) { await sleep(ms); await page.screenshot({ path: join(outDir, `${p.name}-${k++}.png`) }); } }
    else await page.screenshot({ path: join(outDir, `${p.name}.png`) });
    console.log(p.name, errs.length ? 'ERRORS: ' + errs.slice(0, 3).join(' | ') : 'ok');
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
