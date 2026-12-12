/* ============================================================================
 *  Feel: physical motion for the whole app (loaded on every page).
 *
 *  Press: every button shrinks to 96% while it's held and springs back when
 *  it's let go, with a touch of overshoot. Wide rows and list items shrink
 *  less (98.5%), so a full-width row doesn't jump.
 *  Numbers: when a number on screen changes, each digit that changed rolls
 *  to its new value (up when the number grows, down when it shrinks) instead
 *  of swapping. Works for numbers whose text is updated in place, and for
 *  numbers in sections that are redrawn: give those a stable name with
 *  data-roll="…" and they roll from the value they last showed.
 *
 *  Motion comes from a real spring (stiffness, damping, mass), simulated and
 *  played with the Web Animations API, so things speed up and settle like
 *  objects do. Skipped entirely when the device asks for reduced motion.
 * ==========================================================================*/
(function () {
  if (window.Feel) return;
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const can = typeof Element !== 'undefined' && Element.prototype.animate;

  // ── Spring ────────────────────────────────────────────────────────────────
  /** Positions of a damped spring from `from` to `to`, one per 60 fps frame, until it settles. */
  function spring(from, to, { stiffness = 400, damping = 26, mass = 1, velocity = 0 } = {}) {
    const out = [from], sub = 8, dt = 1 / 60 / sub;
    let x = from, v = velocity;
    const span = Math.abs(to - from) || 1;
    for (let f = 0; f < 120; f++) { // at most 2 s
      for (let i = 0; i < sub; i++) { const a = (-stiffness * (x - to) - damping * v) / mass; v += a * dt; x += v * dt; }
      out.push(x);
      if (Math.abs(x - to) < span * 0.002 && Math.abs(v) < span * 0.05) break;
    }
    out[out.length - 1] = to;
    return { values: out, duration: (out.length - 1) * (1000 / 60) };
  }
  const SPRINGS = {
    press: { stiffness: 900, damping: 44 },   // in fast, no wobble
    release: { stiffness: 380, damping: 15 }, // back out with a little overshoot
    roll: { stiffness: 320, damping: 26 },    // digits: quick, settles cleanly
  };

  // ── Press ─────────────────────────────────────────────────────────────────
  const PRESS = ['button', '.btn', '[role="button"]', 'input[type="button"]', 'input[type="submit"]', 'summary',
    '.ni', '.mob-item', '.tab', '.chip', '.ei-ct', '.ei-obs-btn', '.meal-add', '.water-btn', '.jstep-btn', '.icon-btn',
    '.mood-btn', '.pill', '.seg', '.seg-btn', '.wtab', '.td-go', '.ag', '.rcc-list a', '.li', '.th', '.ib', '.streak', 'a[href]', 'label[for]'].join(',');
  const ROWS = '.ni, .mob-item, .td-go, .rcc-list a, .li, summary';
  function scaleOf(el) { const s = parseFloat(getComputedStyle(el).scale); return Number.isFinite(s) ? s : 1; }
  function toScale(el, to, cfg) {
    const { values, duration } = spring(scaleOf(el), to, cfg);
    if (el.__feel) el.__feel.cancel();
    const a = el.animate(values.map((s) => ({ scale: String(s) })), { duration: Math.max(16, duration), fill: 'forwards', easing: 'linear' });
    el.__feel = a;
    if (to === 1) a.onfinish = () => { if (el.__feel === a) { a.cancel(); el.__feel = null; } };
  }
  let held = null;
  // Anything wide (a full-width card or row) shrinks less, so it doesn't jump.
  function press(el) { held = el; toScale(el, el.matches(ROWS) || el.getBoundingClientRect().width > 0.6 * innerWidth ? 0.985 : 0.96, SPRINGS.press); }
  function release() { if (held) { toScale(held, 1, SPRINGS.release); held = null; } }
  function target(e) {
    const el = e.target && e.target.closest ? e.target.closest(PRESS) : null;
    if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[data-no-press]')) return null;
    // A link inside a sentence stays still; links shaped like buttons and cards press.
    if ((el.tagName === 'A' || el.tagName === 'LABEL') && getComputedStyle(el).display === 'inline') return null;
    return el;
  }
  if (can) {
    document.addEventListener('pointerdown', (e) => { if (reduce.matches || e.button > 0) return; const el = target(e); if (el) press(el); }, { capture: true, passive: true });
    ['pointerup', 'pointercancel', 'dragstart'].forEach((t) => window.addEventListener(t, release, { capture: true, passive: true }));
    document.addEventListener('pointerout', (e) => { if (held && e.target === held && !held.contains(e.relatedTarget)) release(); }, { capture: true, passive: true });
    document.addEventListener('keydown', (e) => { if (reduce.matches || e.repeat || (e.key !== ' ' && e.key !== 'Enter')) return; const el = target(e); if (el && el === document.activeElement) press(el); }, true);
    document.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') release(); }, true);
    document.documentElement.classList.add('spring');
  }

  // ── Rolling numbers ───────────────────────────────────────────────────────
  const NUMERIC = /^[^\d\n]{0,4}\d[\d.,:\s  /×x+\-−]*[^\d\n]{0,8}$/;
  const isNum = (t) => typeof t === 'string' && t.length <= 24 && /\d/.test(t) && NUMERIC.test(t.trim());
  const valueOf = (t) => parseFloat(String(t).replace(/[^\d.\-−]/g, '').replace('−', '-'));
  const memory = new Map();       // data-roll name → text it last showed
  const lastAt = new WeakMap();   // element → time of its last change

  // The element keeps its real text the whole time (code that reads it back always gets the true value);
  // the roll is drawn in a layer placed exactly over that text, which is hidden until the roll lands.
  function finish(el) {
    const r = el.__roll; if (!r) return;
    r.layer.remove(); el.style.color = r.color; el.__roll = null;
  }
  function roll(el, from, to) {
    if (reduce.matches || !can || !el.isConnected) return;
    finish(el);
    const now = performance.now(), prev = lastAt.get(el) || 0;
    lastAt.set(el, now);
    if (now - prev < 140) return; // ticking faster than a roll (a count-up, a live readout): let it tick
    const tn = el.firstChild;
    if (!tn || tn.nodeType !== 3 || el.childNodes.length !== 1) return;
    const range = document.createRange(); range.selectNodeContents(tn);
    const box = range.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const up = !(valueOf(to) < valueOf(from));
    const n = Math.max(from.length, to.length), a = from.padStart(n, ' '), b = to.padStart(n, ' ');
    const layer = document.createElement('span');
    layer.className = 'feel-roll';
    layer.setAttribute('aria-hidden', 'true');
    let longest = 0, k = 0;
    for (let i = 0; i < n; i++) {
      if (a[i] === b[i]) { if (b[i] !== ' ' || i >= n - to.length) layer.append(b[i]); continue; }
      const cell = document.createElement('span'), o = document.createElement('span'), w = document.createElement('span');
      cell.className = 'feel-roll-c'; o.textContent = a[i] === ' ' ? '' : a[i]; w.textContent = b[i] === ' ' ? '' : b[i];
      cell.append(o, w); layer.append(cell);
      const { values, duration } = spring(0, 1, SPRINGS.roll), dir = up ? -1 : 1, delay = (k++) * 28;
      o.animate(values.map((p) => ({ transform: `translateY(${p * dir * 100}%)`, opacity: String(1 - Math.min(1, p * 1.2)) })), { duration, delay, fill: 'both', easing: 'linear' });
      w.animate(values.map((p) => ({ transform: `translateY(${(1 - p) * -dir * 100}%)`, opacity: String(Math.min(1, p * 1.3)) })), { duration, delay, fill: 'both', easing: 'linear' });
      longest = Math.max(longest, duration + delay);
    }
    if (!k) return;
    const cs = getComputedStyle(el);
    Object.assign(layer.style, { position: 'absolute', top: `${box.top + scrollY}px`, left: `${box.left + scrollX}px`, height: `${box.height}px`, lineHeight: `${box.height}px`,
      fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, fontStretch: cs.fontStretch,
      fontVariantNumeric: cs.fontVariantNumeric, fontFeatureSettings: cs.fontFeatureSettings, letterSpacing: cs.letterSpacing,
      color: cs.color, pointerEvents: 'none', zIndex: '60' });
    document.body.appendChild(layer);
    layer.style.left = `${box.right + scrollX - layer.getBoundingClientRect().width}px`; // right-aligned, like the digits
    el.__roll = { layer, color: el.style.color };
    el.style.color = 'transparent';
    setTimeout(() => { if (el.__roll && el.__roll.layer === layer) finish(el); }, longest + 30);
  }

  function seenNamed(el) {
    const key = el.dataset.roll, t = el.textContent;
    const before = memory.get(key);
    memory.set(key, t);
    if (before != null && before !== t && isNum(before) && isNum(t)) roll(el, before, t);
  }
  const skip = (el) => !el || !el.closest || el.closest('input, textarea, select, [contenteditable], svg, [data-no-roll], .feel-roll');

  function onMutations(list) {
    for (const m of list) {
      let el = null, from = null, to = null;
      if (m.type === 'characterData') { el = m.target.parentElement; from = m.oldValue; to = m.target.data; }
      else if (m.type === 'childList') {
        // textContent = "…" on an element that held only text
        if (m.removedNodes.length === 1 && m.addedNodes.length === 1 && m.removedNodes[0].nodeType === 3 && m.addedNodes[0].nodeType === 3 && m.target.nodeType === 1) {
          el = m.target; from = m.removedNodes[0].data; to = m.addedNodes[0].data;
        } else {
          // Redrawn sections: named numbers roll from the value they last showed.
          m.addedNodes.forEach((nd) => {
            if (nd.nodeType !== 1) return;
            if (nd.matches('[data-roll]')) seenNamed(nd);
            nd.querySelectorAll('[data-roll]').forEach(seenNamed);
          });
          continue;
        }
      }
      if (!el || skip(el)) continue;
      if (el.__roll && el.textContent !== to) finish(el); // rewritten mid-roll: drop the old roll
      if (el.childNodes.length !== 1) continue;
      if (el.dataset && el.dataset.roll) memory.set(el.dataset.roll, to);
      if (from === to || !isNum(from) || !isNum(to)) continue;
      roll(el, from, to);
    }
  }

  function start() {
    document.querySelectorAll('[data-roll]').forEach((el) => memory.set(el.dataset.roll, el.textContent));
    new MutationObserver(onMutations).observe(document.documentElement, { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
  }

  // ── Styles ────────────────────────────────────────────────────────────────
  const css = `
html.spring :is(${PRESS}):active { transform: none !important; }
.feel-roll { display: inline-block; white-space: pre; }
.feel-roll-c { display: inline-grid; overflow: hidden; vertical-align: top; height: 100%; }
.feel-roll-c > span { grid-area: 1 / 1; text-align: center; }
.feel-done { position: fixed; inset: 0; z-index: 9000; display: grid; place-items: end center; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); background: rgba(17,17,20,.42); }
@media (min-width: 600px) { .feel-done { place-items: center; } }
.feel-done-card { width: 100%; max-width: 400px; background: #fff; color: #1C1C1E; border-radius: 28px; padding: 28px 24px 20px; text-align: center; box-shadow: 0 24px 60px rgba(17,17,20,.22); }
.feel-done-ic { width: 72px; height: 72px; margin: 0 auto 16px; }
.feel-done svg { width: 100%; height: 100%; display: block; }
.feel-done-c { fill: rgba(52,199,89,.12); stroke: #1E7F36; stroke-width: 3; }
.feel-done-k { fill: none; stroke: #1E7F36; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; }
.feel-done h2 { font-size: 24px; font-weight: 700; letter-spacing: -.01em; margin: 0; }
.feel-done p { font-size: 15px; line-height: 1.45; color: #6E6E73; margin: 8px 0 0; }
.feel-done-s { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; margin-top: 20px; }
.feel-done-s div { background: #F2F2F7; border-radius: 16px; padding: 12px 6px; display: grid; gap: 2px; }
.feel-done-s b { font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; }
.feel-done-s span { font-size: 12px; color: #6E6E73; }
.feel-done-p { margin-top: 16px; text-align: left; }
.feel-done-pl { display: flex; justify-content: space-between; font-size: 13px; color: #6E6E73; margin-bottom: 8px; }
.feel-done-pl b { color: #1C1C1E; font-weight: 600; font-variant-numeric: tabular-nums; }
.feel-done-bar { height: 8px; border-radius: 4px; background: rgba(17,17,20,.07); overflow: hidden; }
.feel-done-bar i { display: block; height: 100%; border-radius: 4px; background: #1C1C1E; }
.feel-done-b { display: block; width: 100%; min-height: 52px; margin-top: 20px; border: 0; border-radius: 15px; background: #1E7F36; color: #fff; font: inherit; font-size: 16px; font-weight: 600; cursor: pointer; }
.feel-done-b:focus-visible { outline: 3px solid rgba(30,127,54,.35); outline-offset: 2px; }
.feel-tick { position: fixed; left: 50%; bottom: calc(104px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 9000; display: flex; align-items: center; gap: 10px; padding: 10px 16px 10px 10px; border-radius: 999px; background: #1C1C1E; color: #fff; font-size: 14px; font-weight: 600; box-shadow: 0 10px 30px rgba(17,17,20,.25); white-space: nowrap; max-width: calc(100vw - 32px); }
.feel-tick-ic { width: 26px; height: 26px; flex-shrink: 0; }
.feel-tick svg { width: 100%; height: 100%; display: block; }
.feel-tick .feel-done-c { fill: #34C759; stroke: #34C759; stroke-width: 3; }
.feel-tick .feel-done-k { fill: none; stroke: #fff; stroke-width: 5; stroke-linecap: round; stroke-linejoin: round; }
`;
  function addStyle() { const s = document.createElement('style'); s.id = 'feel-css'; s.textContent = css; document.head.appendChild(s); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { addStyle(); start(); });
  else { addStyle(); start(); }

  // ── Finishing ─────────────────────────────────────────────────────────────
  // The end of a main task gets a moment of its own: a green check that draws
  // itself, the card springing in, the figures rolling up and the week's
  // progress bar filling. With reduced motion it all simply appears.
  const CHECK = '<svg viewBox="0 0 52 52" aria-hidden="true"><circle class="feel-done-c" cx="26" cy="26" r="24"/><path class="feel-done-k" d="M15 27l7 7 15-16"/></svg>';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p); } catch (_) {} }
  function draw(path, delay, ms) {
    const len = path.getTotalLength ? path.getTotalLength() : 60;
    path.style.strokeDasharray = len; path.style.strokeDashoffset = len;
    path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: ms, delay, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' });
  }
  function pop(el, delay) {
    const s = spring(0.6, 1, { stiffness: 340, damping: 14 });
    el.animate(s.values.map((v) => ({ transform: 'scale(' + v + ')' })), { duration: s.duration, delay, fill: 'backwards' });
  }
  /** Full card for finishing a workout. Resolves when it's closed. */
  function done({ title, line, stats = [], progress, button = 'Done' } = {}) {
    return new Promise((resolve) => {
      const wrap = document.createElement('div');
      wrap.className = 'feel-done'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-labelledby', 'feel-done-t');
      const pct = progress && progress.total ? Math.min(100, Math.round((100 * progress.done) / progress.total)) : 0;
      wrap.innerHTML = '<div class="feel-done-card"><div class="feel-done-ic">' + CHECK + '</div>'
        + '<h2 id="feel-done-t">' + esc(title) + '</h2>' + (line ? '<p>' + esc(line) + '</p>' : '')
        + (stats.length ? '<div class="feel-done-s">' + stats.map(([v, l]) => '<div><b>' + esc(v) + '</b><span>' + esc(l) + '</span></div>').join('') + '</div>' : '')
        + (progress && progress.total ? '<div class="feel-done-p"><div class="feel-done-pl"><span>' + esc(progress.label || 'This week') + '</span><b>' + esc(progress.done) + ' of ' + esc(progress.total) + '</b></div><div class="feel-done-bar" role="progressbar" aria-valuemin="0" aria-valuemax="' + esc(progress.total) + '" aria-valuenow="' + esc(progress.done) + '"><i style="width:' + pct + '%"></i></div></div>' : '')
        + '<button type="button" class="feel-done-b">' + esc(button) + '</button></div>';
      document.body.appendChild(wrap);
      const card = wrap.firstChild, btn = wrap.querySelector('.feel-done-b');
      const close = () => {
        document.removeEventListener('keydown', key);
        const end = () => { wrap.remove(); resolve(); };
        if (reduce.matches || !can) return end();
        wrap.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = end;
      };
      const key = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); close(); } };
      btn.addEventListener('click', close);
      document.addEventListener('keydown', key);
      // Keyboard and mouse users land on Done; on touch screens a focus ring would only look like a bug.
      if (!(window.matchMedia && matchMedia('(pointer: coarse)').matches)) setTimeout(() => btn.focus({ preventScroll: true }), 30);
      buzz([14, 60, 22]);
      if (reduce.matches || !can) return;
      wrap.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'backwards' });
      const s = spring(40, 0, { stiffness: 300, damping: 22 });
      card.animate(s.values.map((v) => ({ transform: 'translateY(' + v + 'px)' })), { duration: s.duration });
      pop(wrap.querySelector('.feel-done-ic'), 120);
      draw(wrap.querySelector('.feel-done-c'), 120, 420);
      draw(wrap.querySelector('.feel-done-k'), 420, 320);
      wrap.querySelectorAll('.feel-done-s > div').forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 520 + i * 70, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }));
      const bar = wrap.querySelector('.feel-done-bar i');
      if (bar) bar.animate([{ width: '0%' }, { width: pct + '%' }], { duration: 700, delay: 700, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
  }
  /** Small confirmation for quick tasks (food added, habit ticked): a check that draws itself. */
  function tick(msg) {
    document.querySelectorAll('.feel-tick').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'feel-tick'; el.setAttribute('role', 'status');
    el.innerHTML = '<span class="feel-tick-ic">' + CHECK + '</span><span>' + esc(msg) + '</span>';
    document.body.appendChild(el);
    buzz(12);
    if (!reduce.matches && can) {
      const s = spring(24, 0, { stiffness: 420, damping: 20 });
      el.animate(s.values.map((v) => ({ transform: 'translate(-50%,' + v + 'px)' })), { duration: s.duration });
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
      pop(el.querySelector('.feel-tick-ic'), 60);
      draw(el.querySelector('.feel-done-c'), 60, 300);
      draw(el.querySelector('.feel-done-k'), 260, 240);
    }
    setTimeout(() => {
      if (reduce.matches || !can) return el.remove();
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).onfinish = () => el.remove();
    }, 1900);
  }

  window.Feel = { spring, roll, SPRINGS, done, tick };
})();
