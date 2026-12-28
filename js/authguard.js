/* ============================================================================
 *  Auth guard — included on every app page (not on login.html).
 *  An account is REQUIRED to use the app.
 *  - Without Supabase configured: device accounts. The session check is
 *    synchronous, so there's no flash — no session, straight to login.html.
 *  - With Supabase configured: requires a signed-in cloud session; hides the
 *    page until the async check resolves, then pulls the user's cloud data
 *    and mirrors changes back up.
 * ==========================================================================*/

// Dev tools (js/devtools.js): only when the app is served from the computer on the home Wi-Fi
// (npm run dev), never on the live site. The pairing key from the printed link is kept before any
// redirect to login, then taken out of the address bar.
(function () {
  if (window.ARETE_DEMO) return;
  var h = location.hostname;
  if (!/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(h) && !/\.local$/.test(h)) return;
  try {
    var m = location.search.match(/[?&]devkey=([a-f0-9]{24})/);
    if (m) {
      localStorage.setItem('arete.devkey', m[1]);
      history.replaceState(null, '', location.pathname + location.search.replace(/([?&])devkey=[a-f0-9]{24}&?/, '$1').replace(/[?&]$/, '') + location.hash);
    }
  } catch (_) {}
  var s = document.createElement('script'); s.src = 'js/devtools.js'; s.defer = true;
  (document.head || document.documentElement).appendChild(s);
})();

(function () {
  if (!window.Auth) return;
  // Signed out: to the login page, which brings you back to this page afterwards (only app pages).
  function toLogin() {
    var here = location.pathname.split('/').pop() + location.search;
    location.replace(/^[a-z0-9-]+\.html/.test(here) && !/^index\.html$/.test(here) ? 'login.html?next=' + encodeURIComponent(here) : 'login.html');
  }

  if (!window.Auth.isConfigured()) {
    var session = window.Auth.localSession();
    window.__areteAuthReady = Promise.resolve(!!session);
    if (!session) toLogin();
    return;
  }

  var hide = document.createElement('style');
  hide.id = '__authhide';
  // The page waits hidden; the bottom bar stays, so moving between screens never loses it.
  hide.textContent = 'body{visibility:hidden !important}.mnav,.mnav-fab{visibility:visible !important}';
  (document.head || document.documentElement).appendChild(hide);
  function reveal() { var s = document.getElementById('__authhide'); if (s) s.remove(); }

  window.__areteAuthReady = window.Auth.getSession().then(function (session) {
    if (!session) { toLogin(); return false; }
    // A different account used this phone last (its sign-out never reached the cloud): this page was
    // drawn from that person's data. Clear it before anything is shown, then draw again.
    var owner = null; try { owner = localStorage.getItem(window.Auth.OWNER_KEY); } catch (_) {}
    if (owner && session.user && owner !== session.user.id) { window.Auth.resetDevice(); location.reload(); return false; }
    reveal();
    window.Auth.watch();
    window.__areteProfileReady = window.Auth.pull().then(function (ok) {
      if (ok && window.SetSync) window.SetSync.start();
      return ok;
    }).catch(function () { return false; });
    return true;
  }).catch(function () { reveal(); return false; });

  // Storage full (js/auth.js): a change didn't save. Never fail silently.
  window.addEventListener('arete:storage-full', function () {
    if (document.getElementById('__storagefull') || !document.body) return;
    var b = document.createElement('div');
    b.id = '__storagefull'; b.setAttribute('role', 'alert');
    b.style.cssText = 'position:fixed;left:16px;right:16px;top:calc(env(safe-area-inset-top,0px) + 12px);z-index:9999;background:#1C1C1E;color:#fff;border-radius:12px;padding:12px 16px;font:500 14px/1.4 Inter,system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.18)';
    b.textContent = 'Your last change wasn’t saved: this phone’s storage for Arete is full. Delete old videos or history in the app, then try again. Tap to close.';
    b.onclick = function () { b.remove(); };
    document.body.appendChild(b);
  });

  // Text fields without their own limit get a sensible one, so a pasted essay can't fill storage.
  document.addEventListener('focusin', function (e) {
    var el = e.target;
    if (!el || el.maxLength > 0 || el.readOnly) return;
    if (el.tagName === 'TEXTAREA') el.maxLength = 5000;
    else if (el.tagName === 'INPUT' && /^(text|search|)$/.test(el.getAttribute('type') || '')) el.maxLength = 500;
  });

  // Changes from another device: the page was drawn from older data, so draw it again: straight away
  // while the page has only just opened, otherwise the next time the app comes back to the front, and
  // never while something is being typed.
  var loadedAt = Date.now(), stale = false, lastSync = Date.now();
  function typing() { var a = document.activeElement; return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
  // Camera and lab pages hold work that isn't saved yet (a recording, an analysis): never reload those.
  var keep = /(curl-lab|velocity-lab|drop-test|isometric|machine-cam|body-sandbox|onboarding)\.html$/.test(location.pathname);
  function redraw() { if (stale && !keep && !typing()) { stale = false; location.reload(); } }
  window.addEventListener('arete:remote-change', function () { stale = true; if (Date.now() - loadedAt < 8000) redraw(); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') return;
    redraw();
    if (Date.now() - lastSync > 30000 && window.Auth.isPulled()) { lastSync = Date.now(); loadedAt = Date.now(); window.Auth.pull().catch(function () {}); }
  });

  setTimeout(reveal, 4000); // never leave the page hidden if something stalls
})();

// Skeleton while a page loads: grey blocks in the shape of a screen, so opening a page never shows a
// blank or half-drawn screen. It sits under the bottom bar (which stays), fades in only if loading takes
// longer than a blink, and fades out once you're signed in, the page has drawn and its fonts are ready.
// Camera pages (dark) get a dark stage with the white sheet. Home's launch screen replaces it there.
(function () {
  var root = document.documentElement;
  var meta = document.querySelector('meta[name="theme-color"]');
  var dark = !!meta && /^#0/i.test(meta.getAttribute('content') || '');
  var css = '#arete-skel{position:fixed;inset:0;z-index:110;visibility:visible!important;pointer-events:none;overflow:hidden;'
    + 'background:' + (dark ? '#0E110C' : '#F2F2F7') + ';animation:sk-in .18s ease-out .12s both}'
    + '#arete-skel.out{opacity:0;transition:opacity .22s ease-out}'
    + '@keyframes sk-in{from{opacity:0}to{opacity:1}}'
    + '#arete-skel .sk-w{max-width:640px;margin:0 auto;padding:calc(20px + env(safe-area-inset-top,0px)) 16px 0}'
    + '#arete-skel i{display:block;border-radius:8px;background:rgba(60,60,67,.08) linear-gradient(90deg,rgba(255,255,255,0) 0,rgba(255,255,255,.65) 50%,rgba(255,255,255,0) 100%) no-repeat;'
    + 'background-size:50% 100%;background-position:-150% 0;animation:sk-sh 1.3s ease-in-out infinite}'
    + '@keyframes sk-sh{to{background-position:250% 0}}'
    + '#arete-skel .t{height:30px;width:46%}#arete-skel .p{height:36px;margin-top:16px;border-radius:12px}'
    + '#arete-skel .c{background:#fff;border-radius:20px;padding:16px;margin-top:12px;box-shadow:0 1px 3px rgba(0,0,0,.04)}'
    + '#arete-skel .c i+i{margin-top:10px}#arete-skel .l{height:12px}#arete-skel .b{height:72px;border-radius:12px}'
    + '#arete-skel .top{position:absolute;left:12px;right:12px;top:calc(10px + env(safe-area-inset-top,0px));display:flex;gap:8px;align-items:center}'
    + '#arete-skel .dk{background-color:rgba(255,255,255,.10);background-image:linear-gradient(90deg,rgba(255,255,255,0) 0,rgba(255,255,255,.08) 50%,rgba(255,255,255,0) 100%)}'
    + '#arete-skel .sh{position:absolute;left:0;right:0;bottom:0;height:44vh;background:#fff;border-radius:24px 24px 0 0;padding:20px 16px}'
    + '@media(prefers-reduced-motion:reduce){#arete-skel,#arete-skel i{animation:none}#arete-skel.out{transition:none}}';
  var lines = function (ws) { return ws.map(function (w) { return '<i class="l" style="width:' + w + '%"></i>'; }).join(''); };
  var html = dark
    ? '<div class="top"><i class="dk" style="width:40px;height:40px;border-radius:12px"></i><i class="dk" style="width:150px;height:16px"></i></div>'
      + '<div class="sh"><i style="height:24px;width:50%"></i><i class="l" style="width:85%;margin-top:14px"></i><i class="l" style="width:70%;margin-top:10px"></i>'
      + '<i class="b" style="margin-top:16px"></i><div style="display:flex;gap:8px;margin-top:16px"><i style="flex:1;height:50px;border-radius:15px"></i><i style="flex:1;height:50px;border-radius:15px"></i></div></div>'
    : '<div class="sk-w"><i class="t"></i><i class="p"></i>'
      + '<div class="c">' + lines([55, 90, 38]) + '</div>'
      + '<div class="c"><i class="b"></i>' + lines([80]) + '</div>'
      + '<div class="c">' + lines([70, 48, 84]) + '</div></div>';

  var el = null, done = false;
  function mount() {
    if (el || done || !document.body) return !!document.body;
    if (root.classList.contains('splash-on')) { done = true; return true; }   // Home's launch screen is up
    var st = document.createElement('style'); st.id = 'arete-skel-css'; st.textContent = css;
    (document.head || root).appendChild(st);
    el = document.createElement('div'); el.id = 'arete-skel'; el.setAttribute('aria-hidden', 'true'); el.innerHTML = html;
    document.body.insertBefore(el, document.body.firstChild);
    return true;
  }
  // Mount the moment <body> exists, before the first paint (the observer runs ahead of it).
  if (!mount()) {
    var mo = new MutationObserver(function () { if (mount()) mo.disconnect(); });
    mo.observe(root, { childList: true });
  }
  function hide() {
    if (done) return; done = true;
    if (!el) return;
    var gone = el; el = null;
    gone.classList.add('out');
    setTimeout(function () { if (gone.parentNode) gone.parentNode.removeChild(gone); var s = document.getElementById('arete-skel-css'); if (s) s.remove(); }, 260);
  }
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var frames = function () { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(r); }); }); };
  var domReady = new Promise(function (r) { if (document.readyState !== 'loading') r(); else document.addEventListener('DOMContentLoaded', r, { once: true }); });
  Promise.all([window.__areteAuthReady || Promise.resolve(true), domReady]).then(function (res) {
    // Not signed in, or another account's data was cleared: this page is being left. Keep the skeleton,
    // and only take it away if the page somehow stays.
    if (res[0] === false) return wait(1500);
    return Promise.race([document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(), wait(600)]);
  }).then(frames).then(hide, hide);
  setTimeout(hide, 5000);   // never leave it up if something stalls
  window.addEventListener('pageshow', function (e) { if (e.persisted) hide(); });
})();
