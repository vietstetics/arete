// Composes App Store slides (1290x2796) from captured screens.
// Each slide renders on its own page; the ribbon is one path across the whole set, and each slide
// shows its own window of it (viewBox offset), so it lines up across slide edges.
// usage: node render.mjs <repoRoot> <shotsDir> <outDir> <after|before>
//
// Rebuilding the set (from the repo root, PowerShell):
//   $env:VH=793; node scripts/app-store/capture.mjs . <shotsDir> scripts/app-store/pages.json
//   node scripts/app-store/render.mjs . <shotsDir> <outDir> after
// capture.mjs seeds a demo lifter (seed.js: a Push/Pull/Legs plan, six weeks of sessions, today's food)
// in a throwaway browser profile and saves each screen at 393x793 pt, the iPhone screen under its status bar.
// The hero uses one frame of the camera page's demo squat ("sq-9"): the demo runs on timers, so check
// that the frame still shows "Short — missed the depth" with the point above the depth line.
import { readFile, mkdir, writeFile, access } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const [root, shotsDir, outDir] = process.argv.slice(2, 5).map((p) => resolve(p));
const variant = process.argv[5] || 'after';
const req = createRequire(join(root, 'package.json'));
const { default: puppeteer } = await import(pathToFileURL(req.resolve('puppeteer-core')).href);
await mkdir(outDir, { recursive: true });

const SW = 1290, SH = 2796, N = 6;
const INK = '#111116', GREEN = '#38E57B';
const img = async (name) => 'data:image/png;base64,' + (await readFile(join(shotsDir, name + '.png'))).toString('base64');

// Status bar + app capture (393 x 793 pt) = a 393 x 852 pt iPhone screen, in a phone body.
async function phone({ shot, dark, w, x, y, ry = 0, rx = 0, rz = 0, tz = 0, z = 0, flat = false }) {
  const b = Math.round(w * 0.034), sw = w - 2 * b, sh = Math.round(sw * 852 / 393), h = sh + 2 * b;
  const rs = Math.round(sw * 0.14), ro = rs + b, sb = Math.round(sw * 59 / 393), u = sw / 393;
  const ink = dark ? '#fff' : '#000', bar = dark ? '#121212' : '#F2F2F7';
  // Body thickness: stacked slabs behind the face (titanium band, then the dark back).
  const slabs = flat ? '' : Array.from({ length: 14 }, (_, i) => `<div class="slab" style="border-radius:${ro}px;transform:translateZ(${-(i + 1) * 2.4}px);background:${i < 3 ? '#6d6d75' : i < 12 ? '#3a3a41' : '#26262b'}"></div>`).join('');
  const status = `<div class="sb" style="height:${sb}px;background:${bar};color:${ink};font-size:${17 * u}px;padding:0 ${30 * u}px 0 ${46 * u}px">
    <span style="padding-top:${8 * u}px">9:41</span>
    <span class="ic" style="gap:${6 * u}px;padding-top:${8 * u}px">
      <svg width="${18 * u}" height="${12 * u}" viewBox="0 0 18 12"><g fill="${ink}"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></g></svg>
      <svg width="${16 * u}" height="${12 * u}" viewBox="0 0 16 12"><path fill="${ink}" d="M8 2.6c2.3 0 4.4.9 6 2.4l1.2-1.2A10.3 10.3 0 0 0 8 .9C5.2.9 2.7 2 .8 3.8L2 5c1.6-1.5 3.7-2.4 6-2.4zm0 3.3c1.4 0 2.7.5 3.7 1.4l1.2-1.2A7 7 0 0 0 8 4.2 7 7 0 0 0 3.1 6.1l1.2 1.2C5.3 6.4 6.6 5.9 8 5.9zm0 3.3c.5 0 1 .2 1.4.5L8 11.1 6.6 9.7c.4-.3.9-.5 1.4-.5z"/></svg>
      <svg width="${27 * u}" height="${13 * u}" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="${ink}" stroke-opacity=".4"/><rect x="2" y="2" width="20" height="9" rx="2" fill="${ink}"/><rect x="25" y="4.5" width="1.6" height="4" rx=".8" fill="${ink}" fill-opacity=".45"/></svg>
    </span></div>`;
  return `<div class="stage" style="z-index:${10 + z}"><div class="phone" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform:translateZ(${tz}px) rotateY(${ry}deg) rotateX(${rx}deg) rotateZ(${rz}deg)">
    ${slabs}
    <div class="face" style="border-radius:${ro}px;box-shadow:inset 0 0 0 ${Math.max(3, b * 0.16)}px ${flat ? '#2c2c30' : '#7a7a82'}, inset 0 0 0 ${Math.max(5, b * 0.3)}px #0a0a0c">
      <div class="screen" style="left:${b}px;top:${b}px;width:${sw}px;height:${sh}px;border-radius:${rs}px">
        ${status}<img src="${await img(shot)}" style="width:${sw}px;height:${sh - sb}px">
        <div class="island" style="width:${125 * u}px;height:${37 * u}px;top:${11 * u}px;border-radius:${19 * u}px"></div>
      </div>
    </div></div></div>`;
}

const headline = (text) => `<h1>${text.replace(/\.$/, `<span style="color:${GREEN}">.</span>`)}</h1>`;

// The ribbon: the logo's rising green line, one path through every slide, ending in the logo's dot.
const PTS = [[-200, 2470], [1290, 1720], [2580, 2330], [3870, 1580], [5160, 2200], [6450, 1560], [6450 + 1120, 540]];
function ribbon(i) {
  let d = `M${PTS[0][0]},${PTS[0][1]}`;
  for (let k = 1; k < PTS.length; k++) {
    const [x0, y0] = PTS[k - 1], [x1, y1] = PTS[k];
    const last = k === PTS.length - 1, dx = (x1 - x0) * 0.5;
    d += last ? ` C${x0 + 420},${y0} ${x1 - 330},${y1 + 300} ${x1},${y1}` : ` C${x0 + dx},${y0} ${x1 - dx},${y1} ${x1},${y1}`;
  }
  const [ex, ey] = PTS.at(-1);
  return `<svg class="ribbon" width="${SW}" height="${SH}" viewBox="${i * SW} 0 ${SW} ${SH}">
    <path d="${d}" fill="none" stroke="${GREEN}" stroke-width="118" stroke-linecap="round"/>
    <circle cx="${ex}" cy="${ey}" r="112" fill="${GREEN}"/></svg>`;
}

async function afterSlides() {
  const slides = [
    { h: 'Your camera<br>counts only<br>full reps.', phones: [{ shot: 'sq-9', dark: true, w: 900, x: 205, y: 870, ry: 17, rx: 4, rz: -1.2 }] },
    { h: 'Know what<br>to lift next.', phones: [{ shot: 'logger', w: 900, x: 190, y: 700, ry: -17, rx: 4, rz: 1.2 }] },
    { h: 'Today’s<br>workout,<br>ready.', phones: [
      { shot: 'week', w: 720, x: 545, y: 1010, ry: -24, rx: 4, rz: 1.5, tz: -120, z: 0 },
      { shot: 'today', w: 810, x: 60, y: 900, ry: 20, rx: 4, rz: -1.2, z: 1 }] },
    { h: 'Watch your<br>lifts climb.', phones: [{ shot: 'progress', w: 900, x: 205, y: 700, ry: 17, rx: 4, rz: -1.2 }] },
    { h: 'See what’s<br>recovered.', phones: [{ shot: 'recovery', w: 900, x: 190, y: 700, ry: -17, rx: 4, rz: 1.2 }] },
    { h: 'Hit your<br>macros.', phones: [
      { shot: 'diary', w: 720, x: 30, y: 1010, ry: 24, rx: 4, rz: -1.5, tz: -120, z: 0 },
      { shot: 'nutrition', w: 810, x: 420, y: 900, ry: -20, rx: 4, rz: 1.2, z: 1 }] },
  ];
  const out = [];
  for (const [i, s] of slides.entries()) {
    let ph = '';
    for (const p of s.phones) ph += await phone(p);
    out.push(`<body style="background:${INK}">${ribbon(i)}${ph}${headline(s.h)}</body>`);
  }
  return out;
}

async function beforeSlides() {
  // A stand-in first draft in the usual style: stock gradient, title + paragraph, one straight phone.
  const slides = [
    ['today', 'Your training plan', 'Arete builds a weekly plan from proven splits like Push / Pull / Legs, so you always know which workout is next and exactly which exercises and sets it includes.'],
    ['logger', 'Smart workout logging', 'Log every set with weight, reps and RIR. Arete remembers what you did last time and suggests a target, so you can keep making progress session after session.'],
    ['progress', 'Track your progress', 'See an estimated one-rep max for every lift, your weekly training volume, personal records and muscle balance, all worked out automatically from your workouts.'],
    ['recovery', 'Recovery insights', 'A colour-coded muscle map shows which muscles are ready, recovering or fatigued based on your recent training, so you can plan smarter sessions.'],
    ['nutrition', 'Nutrition tracking', 'Log meals, scan barcodes and track calories, protein, carbs and fat against your goals. Weigh in to follow your bodyweight trend over time.'],
    ['sq-0', 'Camera rep tracking', 'Use your phone’s camera to count your reps and check each one against the standard set by your first rep. Short reps are flagged automatically.'],
  ];
  const out = [];
  for (const [shot, t, p] of slides) {
    out.push(`<body style="background:linear-gradient(160deg,#6a82fb 0%,#8e6de8 45%,#fc5c7d 100%)">
      <div class="plain"><h2>${t}</h2><p>${p}</p></div>
      ${await phone({ shot, dark: shot.startsWith('sq'), w: 860, x: 215, y: 1000, flat: true })}</body>`);
  }
  return out;
}

const bodies = variant === 'before' ? await beforeSlides() : await afterSlides();
const head = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
*{margin:0;box-sizing:border-box}
html,body{width:${SW}px;height:${SH}px;overflow:hidden;-webkit-font-smoothing:antialiased;position:relative}
.ribbon{position:absolute;left:0;top:0;z-index:1}
.stage{position:absolute;inset:0;perspective:4600px;perspective-origin:50% 42%}
.phone{position:absolute;transform-style:preserve-3d;transform-origin:50% 40%}
.slab{position:absolute;inset:0}
.face{position:absolute;inset:0;background:#0b0b0d;transform:translateZ(1px)}
.screen{position:absolute;overflow:hidden;background:#fff}
.screen img{display:block}
.sb{display:flex;align-items:center;justify-content:space-between;font-family:Inter,system-ui,sans-serif;font-weight:600;letter-spacing:-.01em}
.ic{display:flex;align-items:center}
.island{position:absolute;left:50%;transform:translateX(-50%);background:#000}
h1{position:absolute;z-index:30;top:210px;left:108px;width:1100px;margin:0;color:#fff;font:800 196px/0.9 'Barlow Condensed',sans-serif;text-transform:uppercase;letter-spacing:-0.005em}
.plain{position:absolute;left:110px;top:200px;width:1070px;color:#fff;font-family:Inter,sans-serif;text-align:center}
.plain h2{font-size:104px;font-weight:700;letter-spacing:-.02em;line-height:1.08}
.plain p{margin-top:40px;font-size:46px;line-height:1.38;opacity:.92}
</style></head>`;

const candidates = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
let executablePath;
for (const p of candidates) { try { await access(p); executablePath = p; break; } catch {} }
const browser = await puppeteer.launch({ executablePath, headless: true });
try {
  for (const [i, body] of bodies.entries()) {
    const html = head + body + '</html>';
    const name = `${variant}-${String(i + 1).padStart(2, '0')}`;
    await writeFile(join(outDir, name + '.html'), html);
    const tab = await browser.newPage();
    await tab.setViewport({ width: SW, height: SH, deviceScaleFactor: 1 });
    await tab.setContent(html, { waitUntil: 'networkidle0', timeout: 120000 });
    await tab.evaluate(() => document.fonts.ready);
    await tab.evaluate(async () => {
      for (const sc of document.querySelectorAll('.screen')) {
        const im = sc.querySelector('img'); await im.decode();
        const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = 4;
        const g = c.getContext('2d'); g.drawImage(im, 0, 0);
        const [r, gr, b] = g.getImageData(Math.round(im.naturalWidth / 2), 1, 1, 1).data;
        sc.querySelector('.sb').style.background = `rgb(${r},${gr},${b})`;
      }
    });
    const ok = await tab.evaluate(() => document.fonts.check("800 100px 'Barlow Condensed'") && document.fonts.check('600 40px Inter'));
    await tab.screenshot({ path: join(outDir, name + '.png') });
    console.log(name, ok ? 'fonts ok' : 'FONTS MISSING');
    await tab.close();
  }
} finally { await browser.close(); }
