/* ============================================================================
 *  Dev tools: a Dev button (top right) that opens the computer's test-videos
 *  folders, so clips filmed on the phone go straight onto the computer, where
 *  the heavy pose analysis runs. Only loaded when the app comes from the dev
 *  server on the home Wi-Fi (scripts/dev-server.mjs); the live site never
 *  shows it. Self-contained: injects its own CSS.
 * ==========================================================================*/
(function () {
  if (window.__devtools) return; window.__devtools = true;
  var KEY_STORE = 'arete.devkey';
  function key() { try { return localStorage.getItem(KEY_STORE) || ''; } catch (_) { return ''; } }

  function api(path, opts) {
    opts = opts || {};
    var h = opts.headers || {}; h['X-Dev-Key'] = key();
    if (opts.json) { h['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    return fetch('/__dev/' + path, { method: opts.method || 'GET', headers: h, body: opts.body, cache: 'no-store' })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || 'Failed'); return d; }); });
  }

  fetch('/__dev/ping', { headers: { 'X-Dev-Key': key() }, cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (d) {
      if (!d || !d.dev) return;
      // On the home Wi-Fi the computer lets the phone in and hands over its key: nothing to type.
      if (d.key) { try { localStorage.setItem(KEY_STORE, d.key); } catch (_) {} }
      state.link = d.link || '';
      if (document.body) mount(d.paired); else document.addEventListener('DOMContentLoaded', function () { mount(d.paired); });
    })
    .catch(function () {});

  var css = '' +
    '.dv-btn{position:fixed;top:calc(env(safe-area-inset-top,0px) + 8px);right:8px;z-index:2147483000;height:30px;padding:0 11px;border-radius:15px;border:0;background:rgba(28,28,30,.82);color:#fff;font:600 12px/30px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;letter-spacing:.02em;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);box-shadow:0 2px 8px rgba(0,0,0,.18);cursor:pointer;display:flex;align-items:center;gap:6px}' +
    '.dv-btn svg{width:14px;height:14px}' +
    '.dv-btn i{width:7px;height:7px;border-radius:50%;background:#34C759;display:none}.dv-btn.busy i{display:block;animation:dvp 1.2s ease-in-out infinite}' +
    '@keyframes dvp{50%{opacity:.3}}' +
    '.dv-wrap{position:fixed;inset:0;z-index:2147483001;background:rgba(0,0,0,.35);display:none}.dv-wrap.on{display:block}' +
    '.dv-sheet{position:absolute;top:0;right:0;bottom:0;width:min(440px,100%);background:#F2F2F7;color:#1C1C1E;display:flex;flex-direction:column;font:15px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:-8px 0 30px rgba(0,0,0,.15)}' +
    '.dv-head{display:flex;align-items:center;gap:8px;padding:calc(env(safe-area-inset-top,0px) + 12px) 16px 10px;border-bottom:1px solid rgba(60,60,67,.12);background:#fff}' +
    '.dv-head b{font-size:17px;flex:1}.dv-x{border:0;background:#E5E5EA;width:30px;height:30px;border-radius:50%;font-size:18px;line-height:30px;color:#3A3A3C;cursor:pointer}' +
    '.dv-body{flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:12px 16px calc(env(safe-area-inset-bottom,0px) + 24px)}' +
    '.dv-msg{background:#fff;border-radius:12px;padding:14px;margin-bottom:12px;color:#3A3A3C}' +
    '.dv-msg.err{color:#C4271D}' +
    '.dv-crumb{display:flex;align-items:center;gap:6px;margin:0 0 10px;font-size:13px;color:#6E6E73}.dv-crumb button{border:0;background:none;color:#248A3D;font:inherit;font-weight:600;padding:0;cursor:pointer}' +
    '.dv-list{background:#fff;border-radius:12px;overflow:hidden;margin-bottom:14px}' +
    '.dv-row{display:flex;align-items:center;gap:10px;padding:12px 14px;border-top:1px solid rgba(60,60,67,.1);cursor:pointer;min-height:48px;box-sizing:border-box}.dv-row:first-child{border-top:0}' +
    '.dv-row:active{background:#F2F2F7}' +
    '.dv-row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dv-row .c{color:#8E8E93;font-size:13px}' +
    '.dv-row svg{width:18px;height:18px;flex:none;color:#8E8E93}' +
    '.dv-clip{padding:12px 14px;border-top:1px solid rgba(60,60,67,.1);display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}.dv-clip:first-child{border-top:0}.dv-cm{flex:1;min-width:0}.dv-clip .dv-img{flex-basis:100%}' +
    '.dv-thumb{position:relative;width:64px;height:86px;flex:none;border-radius:8px;overflow:hidden;background:#D1D1D6;display:block}' +
    '.dv-thumb img,.dv-thumb .sheet{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}' +
    '.dv-thumb .sheet{background-size:400% auto;background-position:0 0;background-repeat:no-repeat}' +
    '.dv-thumb .play{position:absolute;left:50%;top:50%;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;background:rgba(0,0,0,.45)}' +
    '.dv-thumb .play::after{content:"";position:absolute;left:9px;top:7px;border-style:solid;border-width:5px 0 5px 8px;border-color:transparent transparent transparent #fff}' +
    '.dv-clip .t{display:flex;gap:8px;align-items:baseline}.dv-clip .t .n{flex:1;min-width:0;word-break:break-all;font-weight:600;font-size:14px}.dv-clip .t .s{color:#8E8E93;font-size:12px;white-space:nowrap}' +
    '.dv-clip .st{font-size:13px;color:#6E6E73;margin-top:3px}.dv-clip .st.ok{color:#248A3D}.dv-clip .st.bad{color:#C4271D}' +
    '.dv-clip .note{font-size:13px;color:#3A3A3C;margin-top:4px;white-space:pre-wrap}' +
    '.dv-clip .acts{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}' +
    '.dv-b{border:0;border-radius:9px;padding:8px 12px;font:600 13px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#E5E5EA;color:#1C1C1E;cursor:pointer}' +
    '.dv-b.p{background:#248A3D;color:#fff}.dv-b:disabled{opacity:.45}' +
    '.dv-add{display:flex;flex-direction:column;gap:8px;background:#fff;border-radius:12px;padding:14px;margin-bottom:14px}' +
    '.dv-add label{font-size:13px;color:#6E6E73;display:flex;align-items:center;gap:8px}' +
    '.dv-add textarea{width:100%;box-sizing:border-box;border:1px solid rgba(60,60,67,.18);border-radius:9px;padding:8px 10px;font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;resize:vertical;min-height:54px;background:#fff;color:#1C1C1E}' +
    '.dv-add .big{padding:12px;font-size:15px}' +
    '.dv-bar{height:6px;border-radius:3px;background:#E5E5EA;overflow:hidden}.dv-bar i{display:block;height:100%;width:0;background:#34C759;transition:width .2s}' +
    '.dv-guide{background:#fff;border-radius:12px;padding:12px 14px;margin-bottom:14px;font-size:13px;color:#3A3A3C;white-space:pre-wrap}' +
    '.dv-guide summary{font-weight:600;cursor:pointer;color:#1C1C1E}' +
    '.dv-sec{font-size:13px;color:#6E6E73;margin:4px 4px 6px}' +
    '.dv-img{width:100%;border-radius:8px;margin-top:8px;display:block}';

  var ICON = {
    folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
    chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
    tool: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/></svg>'
  };

  var state = { folders: [], jobs: [], open: null, paired: false, uploading: false, picking: false, sheet: {}, note: '', auto: true, prog: null, pending: null, vbt: null, vbtMsg: '', vbtBusy: false };

  // ---- Speed accuracy: the same sync as the dashboard (features/velocity/services/vbtSync.js) ----
  var sync = null;
  function vbtSync() { return sync || (sync = import('/features/velocity/services/vbtSync.js')); }
  function loadVbt() {
    if (!state.paired) return Promise.resolve();
    return vbtSync().then(function (m) { return m.vbtSnapshot({ key: key() || 'open' }); })
      .then(function (snap) { state.vbt = snap; if (wrap && wrap.classList.contains('on') && !state.open && !state.pending && !state.uploading) render(); })
      .catch(function () {});
  }
  function sendAll() {
    if (state.vbtBusy) return;
    state.vbtBusy = true; state.vbtMsg = 'Starting…'; render();
    vbtSync().then(function (m) {
      return m.syncAll(key() || 'open', { onProgress: function (t) { state.vbtMsg = t; var el = body.querySelector('.dv-vbtmsg'); if (el) el.textContent = t; } })
        .then(function (r) { state.vbtMsg = m.syncText(r); });
    }).catch(function () { state.vbtMsg = 'Couldn’t send. Check the computer is on and the dev server running.'; })
      .then(function () { state.vbtBusy = false; refresh(); });
  }
  var btn, wrap, body, timer, picker;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function mb(n) { return n >= 1024 * 1024 * 1024 ? (n / 1024 / 1024 / 1024).toFixed(1) + ' GB' : (n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0) + ' MB'; }

  function mount(paired) {
    state.paired = paired;
    var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement('button'); btn.className = 'dv-btn'; btn.type = 'button';
    btn.setAttribute('aria-label', 'Dev tools');
    btn.innerHTML = ICON.tool + 'Dev<i></i>';
    btn.onclick = openSheet;
    wrap = document.createElement('div'); wrap.className = 'dv-wrap';
    wrap.innerHTML = '<div class="dv-sheet" role="dialog" aria-label="Dev tools"><div class="dv-head"><b>Dev tools</b><button class="dv-x" type="button" aria-label="Close">×</button></div><div class="dv-body"></div></div>';
    wrap.onclick = function (e) { if (e.target === wrap) closeSheet(); };
    wrap.querySelector('.dv-x').onclick = closeSheet;
    body = wrap.querySelector('.dv-body');
    // One file input for the whole panel, outside the part that redraws: iPhone drops the chosen
    // videos if the input it opened is replaced while the library is open.
    picker = document.createElement('input'); picker.type = 'file'; picker.accept = 'video/*'; picker.multiple = true; picker.hidden = true;
    picker.onchange = function () {
      state.picking = false;
      var files = Array.prototype.slice.call(picker.files || []);
      var folder = picker.dataset.folder; picker.value = '';
      // Name each video before it's sent, so the clip says what's in it.
      if (files.length && folder) {
        var pend = state.pending = { folder: folder, files: files, names: files.map(function () { return ''; }), covers: [], urls: [] };
        state.open = folder;
        // Covers one at a time (a phone decodes one big video at a time comfortably).
        files.reduce(function (chain, file, i) {
          return chain.then(function () {
            if (state.pending !== pend) return;
            var src = URL.createObjectURL(file);
            return makeCover(src).then(function (blob) {
              URL.revokeObjectURL(src);
              if (!blob || state.pending !== pend) return;
              pend.covers[i] = blob; pend.urls[i] = URL.createObjectURL(blob);
              var img = body.querySelector('.dv-pcov[data-i="' + i + '"]'); if (img) { img.src = pend.urls[i]; img.style.visibility = 'visible'; }
            });
          });
        }, Promise.resolve());
      }
      render();
    };
    // Cancelled picker: no change event, so stop holding redraws once the page has focus again.
    window.addEventListener('focus', function () { setTimeout(function () { if (state.picking && !state.uploading) { state.picking = false; } }, 1500); });
    wrap.appendChild(picker);
    document.body.appendChild(btn); document.body.appendChild(wrap);
    if (paired) poll();
    // The dashboard (or another tab) sent something: show it here too.
    vbtSync().then(function (m) { m.onSync(function () { if (wrap.classList.contains('on')) refresh(); else poll(); }); }).catch(function () {});
  }
  // For the dashboard: open the sheet, straight to a folder if given.
  window.AreteDev = { open: function (folder) { if (!wrap) return; wrap.classList.add('on'); if (folder && state.paired) openFolder(folder); else refresh(); } };

  function openSheet() { wrap.classList.add('on'); refresh(); }
  function closeSheet() { wrap.classList.remove('on'); }

  function refresh() {
    if (!state.paired) { render(); return Promise.resolve(); }
    loadVbt();
    return api('files').then(function (d) { state.folders = d.folders; state.jobs = d.jobs; state.err = ''; render(); })
      .catch(function (e) { state.err = e.message; render(); });
  }
  // While anything is analysing, keep the list and the button's dot up to date.
  function poll() {
    clearTimeout(timer);
    api('files').then(function (d) {
      state.folders = d.folders; state.jobs = d.jobs;
      var busy = d.jobs.some(function (j) { return j.state === 'queued' || j.state === 'running'; });
      btn.classList.toggle('busy', busy || state.uploading);
      if (wrap.classList.contains('on') && !state.uploading && !state.picking && !state.pending && !(document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName))) render();
      if (busy) timer = setTimeout(poll, 2500);
    }).catch(function () {});
  }

  function jobFor(folder, clip) {
    for (var i = state.jobs.length - 1; i >= 0; i--) { var j = state.jobs[i]; if (j.folder === folder && j.clip === clip) return j; }
    return null;
  }

  // Speed accuracy, as on the dashboard: videos waiting on the phone, what the computer is missing, one send.
  function speedCard() {
    var v = state.vbt, h = '<div class="dv-sec">Speed accuracy · same as the dashboard</div><div class="dv-add">';
    if (!v) h += '<div style="font-size:14px;color:#6E6E73">Checking this phone against the computer…</div>';
    else {
      var mbs = v.clipsMB >= 1024 ? (v.clipsMB / 1024).toFixed(1) + ' GB' : v.clipsMB.toFixed(0) + ' MB';
      h += '<div style="font-size:14px"><b>' + (v.clips.length ? v.clips.length + (v.clips.length === 1 ? ' video' : ' videos') + ' on this phone</b> (' + mbs + ')' : 'No videos waiting on this phone</b>') + '</div>';
      var probs = v.seen.problems || [];
      h += '<div style="font-size:14px;color:' + (v.seen.allGood ? '#248A3D' : probs.length ? '#C4271D' : '#6E6E73') + '">' +
        (v.seen.allGood ? 'Claude can see everything: every set, clip and try matched by its code' : probs.length ? probs.length + (probs.length === 1 ? ' gap' : ' gaps') + ' before Claude can see everything' : 'Nothing recorded on this phone yet') + '</div>';
      if (probs.length) h += '<ul style="margin:0;padding-left:18px;font-size:13px;color:#3A3A3C">' + probs.slice(0, 4).map(function (p) { return '<li>' + esc(p.text) + '</li>'; }).join('') + (probs.length > 4 ? '<li>…and ' + (probs.length - 4) + ' more on the dashboard</li>' : '') + '</ul>';
      if (v.seen.computer) h += '<div style="font-size:12px;color:#8E8E93">On the computer: ' + v.seen.computer.setsExported + ' sets, ' + v.seen.computer.clipsRead + ' / ' + v.seen.computer.clips + ' clips read, ' + v.seen.computer.sandboxTries + ' sandbox tries</div>';
    }
    h += '<div style="display:flex;gap:8px"><button class="dv-b p big" type="button" data-sendall style="flex:2"' + (state.vbtBusy ? ' disabled' : '') + '>Send everything to the computer</button><a class="dv-b big" href="vbt-dashboard.html" style="flex:1;text-align:center;text-decoration:none">Dashboard</a></div>';
    h += '<div class="dv-vbtmsg" style="font-size:13px;color:#6E6E73"' + (state.vbtMsg ? '' : ' hidden') + '>' + esc(state.vbtMsg) + '</div></div>';
    h += '<a class="dv-b p big" href="calibrate.html" style="display:block;text-align:center;text-decoration:none;margin-top:8px">Calibrate with the Vitruve</a>';
    h += '<a class="dv-b big" href="reports.html" style="display:block;text-align:center;text-decoration:none;margin-top:8px">Video reports for Claude Code</a>';
    h += '<a class="dv-b big" href="validation-360.html" style="display:block;text-align:center;text-decoration:none;margin-top:8px">360° validation matrix</a>';
    h += '<div class="dv-list"><a class="dv-row" href="curl-lab.html" style="color:inherit;text-decoration:none"><span class="n">Barbell camera</span>' + ICON.chev + '</a>' +
      '<a class="dv-row" href="body-sandbox.html" style="color:inherit;text-decoration:none"><span class="n">Body sandbox</span>' + ICON.chev + '</a>' +
      '<div class="dv-row" data-vbtfolder>' + ICON.folder + '<span class="n">vbt folder on the computer</span><span class="c">' + vbtFolderCount() + '</span>' + ICON.chev + '</div></div>';
    return h;
  }
  function vbtFolderCount() {
    var f = state.folders.filter(function (x) { return x.name === 'vbt'; })[0];
    return f ? f.clips.length + (f.clips.length === 1 ? ' clip' : ' clips') : 'empty';
  }
  function openFolder(name) {
    var f = state.folders.filter(function (x) { return x.name === name; })[0];
    if (f) { state.open = name; render(); body.scrollTop = 0; return Promise.resolve(); }
    return api('folder', { method: 'POST', json: { name: name } }).catch(function () {}).then(refresh).then(function () { state.open = name; render(); });
  }

  function render() {
    if (!state.paired) {
      body.innerHTML = '<div class="dv-msg">This phone isn’t paired yet. Type the pairing code: the part after <b>devkey=</b> in the link the computer printed.</div>' +
        '<div class="dv-add"><input class="dv-code" type="text" inputmode="text" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Pairing code" style="border:1px solid rgba(60,60,67,.18);border-radius:9px;padding:10px 12px;font:16px ui-monospace,Menlo,monospace;color:#1C1C1E;background:#fff">' +
        '<button class="dv-b p big" type="button" data-pair>Pair this phone</button><div class="dv-pairmsg" style="font-size:13px;color:#C4271D"></div></div>';
      var inp = body.querySelector('.dv-code'), msg = body.querySelector('.dv-pairmsg');
      body.querySelector('[data-pair]').onclick = function () {
        var k = inp.value.replace(/.*devkey=/, '').replace(/[^a-fA-F0-9]/g, '').toLowerCase();
        if (k.length !== 24) { msg.textContent = 'The code is 24 letters and numbers (0–9, a–f). You typed ' + k.length + '.'; return; }
        try { localStorage.setItem(KEY_STORE, k); } catch (_) {}
        fetch('/__dev/ping', { headers: { 'X-Dev-Key': k }, cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
          if (!d.paired) { msg.textContent = 'That code doesn’t match. Check it against the link.'; return; }
          state.paired = true; state.link = d.link || ''; refresh(); poll();
        }).catch(function () { msg.textContent = 'Can’t reach the computer.'; });
      };
      return;
    }
    var html = state.err ? '<div class="dv-msg err">' + esc(state.err) + '</div>' : '';
    var f = state.open && state.folders.filter(function (x) { return x.name === state.open; })[0];
    if (!f) {
      state.open = null;
      // The link that never changes (the computer's name, not its Wi-Fi address): bookmark it once.
      html += '<div class="dv-sec">Your profile</div><div class="dv-list"><a class="dv-row" href="onboarding.html?edit=1&scan=1" style="color:inherit;text-decoration:none"><span class="n">Body scan · Scan and save</span>' + ICON.chev + '</a></div>';
      html += '<div class="dv-sec">New user preview · nothing is saved</div><div class="dv-list">' +
        [['start','Full onboarding'],['scan','Body scan and measurements'],['meals','Meal planner and daily targets']].map(function (item) {
          return '<a class="dv-row" style="color:inherit;text-decoration:none" href="onboarding.html?preview=' + item[0] + '"><span class="n">' + item[1] + '</span>' + ICON.chev + '</a>';
        }).join('') + '</div>';
      if (state.link) html += '<div class="dv-sec">Your dev link · bookmark it, it doesn’t change</div><div class="dv-add"><div style="font:13px ui-monospace,Menlo,monospace;word-break:break-all;color:#3A3A3C">' + esc(state.link) + '</div><button class="dv-b p" type="button" data-copylink>Copy link</button></div>';
      // Body map: draw around the muscles on the body diagram and name each area (body-map.html).
      html += speedCard();
      html += '<div class="dv-sec">Body map</div><div class="dv-list"><a class="dv-row" href="body-map.html" style="color:inherit;text-decoration:none"><span class="n">Draw and name muscle areas</span>' + ICON.chev + '</a></div>';
      html += '<div class="dv-sec">Folders on the computer · tap one to add videos</div><div class="dv-list">';
      state.folders.forEach(function (x, i) {
        var todo = x.clips.filter(function (c) { return !c.analysed; }).length;
        html += '<div class="dv-row" data-open="' + i + '">' + ICON.folder + '<span class="n">' + esc(x.name) + '</span><span class="c">' + x.clips.length + (x.clips.length === 1 ? ' clip' : ' clips') + (todo ? ' · ' + todo + ' to analyse' : '') + '</span>' + ICON.chev + '</div>';
      });
      html += '</div><button class="dv-b" type="button" data-new>New folder</button>';
      body.innerHTML = html;
      body.querySelectorAll('[data-open]').forEach(function (el) { el.onclick = function () { state.open = state.folders[+el.dataset.open].name; render(); body.scrollTop = 0; }; });
      body.querySelector('[data-new]').onclick = newFolder;
      body.querySelector('[data-sendall]').onclick = sendAll;
      body.querySelector('[data-vbtfolder]').onclick = function () { openFolder('vbt'); };
      var cl = body.querySelector('[data-copylink]');
      if (cl) cl.onclick = function () {
        var done = function () { cl.textContent = 'Copied'; setTimeout(function () { cl.textContent = 'Copy link'; }, 1500); };
        if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(state.link).then(done, function () { window.prompt('Copy this link', state.link); });
        else window.prompt('Copy this link', state.link);
      };
      return;
    }
    html += '<div class="dv-crumb"><button type="button" data-back>Folders</button><span>›</span><span>' + esc(f.name) + '</span></div>';
    var pend = state.pending && state.pending.folder === f.name ? state.pending : null;
    if (pend) {
      html += '<div class="dv-add"><b style="font-size:15px">Name ' + (pend.files.length === 1 ? 'this video' : 'these ' + pend.files.length + ' videos') + '</b>' +
        '<div style="font-size:13px;color:#6E6E73">Say what’s in it: exercise, camera angle, weight, reps. E.g. <i>curl side 12kg 8 reps</i>. Left blank, it keeps its phone name.</div>';
      pend.files.forEach(function (file, i) {
        html += '<div style="display:flex;gap:10px;align-items:center;padding-top:6px;border-top:1px solid rgba(60,60,67,.1)">' +
          '<div class="dv-thumb"><img class="dv-pcov" data-i="' + i + '" alt="" src="' + (pend.urls[i] || '') + '" style="visibility:' + (pend.urls[i] ? 'visible' : 'hidden') + '"></div>' +
          '<div style="flex:1;min-width:0"><div style="font-size:12px;color:#8E8E93;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(file.name || 'video') + ' · ' + mb(file.size) + '</div>' +
          '<input class="dv-name" data-i="' + i + '" type="text" autocomplete="off" autocorrect="off" spellcheck="false" maxlength="90" placeholder="e.g. curl side 12kg 8 reps" value="' + esc(pend.names[i]) + '" style="width:100%;box-sizing:border-box;margin-top:4px;border:1px solid rgba(60,60,67,.18);border-radius:9px;padding:9px 10px;font:16px -apple-system,BlinkMacSystemFont,sans-serif;color:#1C1C1E;background:#fff"></div></div>';
      });
      html += '<textarea placeholder="Note for these clips (optional): anything else, e.g. velocity device numbers">' + esc(state.note) + '</textarea>' +
        '<label><input type="checkbox"' + (state.auto ? ' checked' : '') + ' data-auto> Analyse on the computer after upload</label>' +
        '<div style="display:flex;gap:8px"><button class="dv-b" type="button" data-cancel style="flex:1">Cancel</button><button class="dv-b p big" type="button" data-send style="flex:2">Upload</button></div></div>';
    } else
    html += '<div class="dv-add"><button class="dv-b p big" type="button" data-pick' + (state.uploading ? ' disabled' : '') + '>Add videos to “' + esc(f.name) + '”</button>' +
      '<textarea placeholder="Note for these clips (optional): exercise, angle, weight, reps, velocity device numbers">' + esc(state.note) + '</textarea>' +
      '<label><input type="checkbox"' + (state.auto ? ' checked' : '') + ' data-auto> Analyse on the computer after upload</label>' +
      '<div class="dv-prog"' + (state.prog && state.prog.folder === f.name ? '' : ' hidden') + '><div class="dv-bar"><i style="width:' + (state.prog ? state.prog.pct : 0) + '%"></i></div><div class="st" style="font-size:13px;margin-top:6px;color:' + (state.prog && state.prog.bad ? '#C4271D' : '#6E6E73') + '">' + esc(state.prog ? state.prog.text : '') + '</div></div></div>';
    if (f.guide) html += '<details class="dv-guide"><summary>What to record</summary>' + esc(f.guide.replace(/^.*\n\n?/, '')) + '</details>';
    html += '<div class="dv-sec">' + (f.clips.length ? f.clips.length + (f.clips.length === 1 ? ' clip' : ' clips') : 'No clips yet') + '</div>';
    if (f.clips.length) {
      html += '<div class="dv-list">';
      f.clips.forEach(function (c, i) {
        var j = jobFor(f.name, c.name), st, cls = '';
        if (j && j.state === 'running') st = 'Analysing… ' + esc(j.last);
        else if (j && j.state === 'queued') st = 'Waiting to analyse';
        else if (j && j.state === 'failed') { st = 'Analysis failed: ' + esc(j.last); cls = 'bad'; }
        else if (c.analysed) { st = 'Analysed · landmarks saved'; cls = 'ok'; }
        else st = 'Not analysed yet';
        var busy = j && (j.state === 'running' || j.state === 'queued');
        if (j && j.renameTo && busy) st += ' · will be renamed to “' + esc(j.renameTo) + '” when it finishes';
        var q = 'folder=' + encodeURIComponent(f.name) + '&clip=' + encodeURIComponent(c.name) + '&key=' + encodeURIComponent(key());
        // Cover: the frame saved at upload; failing that, the first frame of the analysis sheet.
        var cover = c.cover ? '<img alt="" src="/__dev/cover?' + q + '&v=' + c.added + '">'
          : c.sheet ? '<span class="sheet" style="background-image:url(\'/__dev/sheet?' + q + '&v=' + c.added + '\')"></span>' : '';
        html += '<div class="dv-clip"><a class="dv-thumb" href="/__dev/video?' + q + '" target="_blank" rel="noopener" aria-label="Watch ' + esc(c.name) + '">' + cover + '<span class="play"></span></a><div class="dv-cm">' +
          '<div class="t"><span class="n">' + esc(c.name) + '</span><span class="s">' + mb(c.size) + '</span></div>' +
          '<div class="st ' + cls + '">' + st + '</div>' + (c.note ? '<div class="note">' + esc(c.note) + '</div>' : '') +
          '<div class="acts"><button class="dv-b" type="button" data-an="' + i + '"' + (busy ? ' disabled' : '') + '>' + (c.analysed ? 'Analyse again' : 'Analyse') + '</button>' +
          (c.sheet ? '<button class="dv-b" type="button" data-sh="' + i + '">' + (state.sheet[f.name + '/' + c.name] ? 'Hide frames' : 'Check frames') + '</button>' : '') +
          '<button class="dv-b" type="button" data-nt="' + i + '">' + (c.note ? 'Edit note' : 'Add note') + '</button>' +
          '<button class="dv-b" type="button" data-rn="' + i + '">Rename</button></div></div>' +
          (c.sheet && state.sheet[f.name + '/' + c.name] ? '<img class="dv-img" alt="Frames from ' + esc(c.name) + ' with the tracked skeleton drawn on" src="/__dev/sheet?folder=' + encodeURIComponent(f.name) + '&clip=' + encodeURIComponent(c.name) + '&key=' + encodeURIComponent(key()) + '&v=' + c.added + '">' : '') +
          '</div>';
      });
      html += '</div>';
    }
    body.innerHTML = html;
    body.querySelector('[data-back]').onclick = function () { state.open = null; render(); };
    if (pend) {
      body.querySelectorAll('.dv-name').forEach(function (el) { el.oninput = function () { pend.names[+el.dataset.i] = el.value; }; });
      body.querySelector('[data-cancel]').onclick = function () { clearPending(); render(); };
      body.querySelector('[data-send]').onclick = function () {
        var files = pend.files, covers = pend.covers.slice(), names = files.map(function (file, i) { return clipName(pend.names[i], file, i); });
        clearPending(); render(); upload(f.name, files, names, covers);
      };
    } else body.querySelector('[data-pick]').onclick = function () { state.picking = true; picker.dataset.folder = f.name; picker.click(); };
    body.querySelector('.dv-add textarea').oninput = function (e) { state.note = e.target.value; };
    body.querySelector('[data-auto]').onchange = function (e) { state.auto = e.target.checked; };
    body.querySelectorAll('[data-an]').forEach(function (el) { el.onclick = function () { analyse(f.name, f.clips[+el.dataset.an].name); }; });
    body.querySelectorAll('[data-sh]').forEach(function (el) { el.onclick = function () { var k = f.name + '/' + f.clips[+el.dataset.sh].name; state.sheet[k] = !state.sheet[k]; render(); }; });
    body.querySelectorAll('[data-nt]').forEach(function (el) { el.onclick = function () { editNote(f.name, f.clips[+el.dataset.nt]); }; });
    body.querySelectorAll('[data-rn]').forEach(function (el) { el.onclick = function () { renameClip(f.name, f.clips[+el.dataset.rn]); }; });
    backfillCovers(f);
  }

  // One frame from a video (a phone file or a clip on the computer) as a small JPEG.
  function makeCover(src) {
    return new Promise(function (done) {
      var v = document.createElement('video'), finished = false;
      function end(blob) { if (finished) return; finished = true; clearTimeout(t); v.removeAttribute('src'); try { v.load(); } catch (_) {} done(blob || null); }
      var t = setTimeout(function () { end(null); }, 15000);
      v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
      v.onerror = function () { end(null); };
      var tries = [0.5, 1.5, 3];
      function seekNext() {
        if (!tries.length) return end(null);
        var d = isFinite(v.duration) && v.duration > 0 ? v.duration : 1;
        try { v.currentTime = Math.min(tries.shift(), d * 0.5); } catch (_) { end(null); }
      }
      // Seek only once a frame has loaded, then wait for that frame to be painted before copying it.
      v.onloadeddata = function () { v.onloadeddata = null; seekNext(); };
      v.onseeked = function () {
        var shot = function () {
          var w = v.videoWidth, h = v.videoHeight; if (!w || !h) return end(null);
          var s = Math.min(1, 240 / Math.max(w, h)), c = document.createElement('canvas');
          c.width = Math.round(w * s); c.height = Math.round(h * s);
          try {
            var g = c.getContext('2d'); g.drawImage(v, 0, 0, c.width, c.height);
            // A black frame (not decoded yet, or a fade-in): try a later moment.
            var px = g.getImageData(0, 0, c.width, c.height).data, lit = 0;
            for (var k = 0; k < px.length; k += 4 * 37) if (px[k] + px[k + 1] + px[k + 2] > 40) lit++;
            if (lit < 3 && tries.length) return seekNext();
            c.toBlob(end, 'image/jpeg', 0.75);
          } catch (_) { end(null); }
        };
        if (v.requestVideoFrameCallback) { var done1 = false; v.requestVideoFrameCallback(function () { if (!done1) { done1 = true; shot(); } }); setTimeout(function () { if (!done1) { done1 = true; shot(); } }, 400); }
        else setTimeout(shot, 150);
      };
      v.src = src;
      // iPhone Safari only loads frames once playback has been asked for.
      var p = v.play && v.play(); if (p && p.then) p.then(function () { v.pause(); }).catch(function () {});
    });
  }
  function sendCover(folder, clip, blob) {
    return fetch('/__dev/cover?folder=' + encodeURIComponent(folder) + '&clip=' + encodeURIComponent(clip), { method: 'POST', headers: { 'X-Dev-Key': key(), 'Content-Type': 'image/jpeg' }, body: blob }).catch(function () {});
  }
  // Clips added before covers existed (or from a computer): make the cover here, once.
  var tried = {}, backfilling = false;
  function backfillCovers(f) {
    if (backfilling || state.uploading || state.pending) return;
    var c = f.clips.filter(function (x) { return !x.cover && !tried[f.name + '/' + x.name]; })[0];
    if (!c) return;
    backfilling = true; tried[f.name + '/' + c.name] = true;
    makeCover('/__dev/video?folder=' + encodeURIComponent(f.name) + '&clip=' + encodeURIComponent(c.name) + '&key=' + encodeURIComponent(key())).then(function (blob) {
      return blob ? sendCover(f.name, c.name, blob).then(function () { c.cover = true; }) : null;
    }).then(function () {
      backfilling = false;
      if (state.open === f.name && !state.pending && !state.uploading && !(document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName))) render();
    });
  }

  function clearPending() { if (state.pending) state.pending.urls.forEach(function (u) { try { URL.revokeObjectURL(u); } catch (_) {} }); state.pending = null; }
  // A typed name made safe for a file, keeping the video's own extension.
  function clipName(typed, file, i) {
    var orig = file.name || ('clip-' + (i + 1) + '.mov');
    var ext = (orig.match(/\.(mp4|mov|m4v|webm)$/i) || [''])[0].toLowerCase() || (/quicktime/.test(file.type) ? '.mov' : '.mp4');
    var t = String(typed || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 90);
    return t ? t + ext : orig.replace(/\.[^.]+$/, '') + ext;
  }
  function renameClip(folder, c) {
    var stem = c.name.replace(/\.[^.]+$/, '');
    var t = prompt('New name for ' + c.name + ' (exercise, angle, weight, reps)', stem);
    if (t == null || !t.trim() || t.trim() === stem) return;
    var to = clipName(t, { name: c.name }, 0);
    api('rename', { method: 'POST', json: { folder: folder, clip: c.name, to: to } }).then(refresh).catch(function (e) { alert(e.message); });
  }

  function newFolder() {
    var name = (prompt('New folder name (e.g. lat pulldown)') || '').trim();
    if (!name) return;
    api('folder', { method: 'POST', json: { name: name } }).then(function () { state.open = name; return refresh(); }).catch(function (e) { alert(e.message); });
  }
  function analyse(folder, clip) {
    api('analyse', { method: 'POST', json: { folder: folder, clip: clip } }).then(function () { poll(); refresh(); }).catch(function (e) { alert(e.message); });
  }
  function editNote(folder, c) {
    var t = prompt('Note for ' + c.name, c.note || '');
    if (t == null) return;
    api('note', { method: 'POST', json: { folder: folder, clip: c.name, text: t } }).then(refresh).catch(function (e) { alert(e.message); });
  }

  // One file at a time, straight to disk on the computer (XHR for upload progress).
  function upload(folder, files, names, covers) {
    var note = state.note.trim(), auto = state.auto;
    var total = files.reduce(function (s, f) { return s + f.size; }, 0), doneBytes = 0, i = 0, failed = [];
    state.uploading = true; btn.classList.add('busy');
    function show(pct, text, bad) {
      state.prog = { folder: folder, pct: pct, text: text, bad: !!bad };
      var prog = body.querySelector('.dv-prog');
      if (!prog || state.open !== folder) return;
      prog.hidden = false; prog.querySelector('i').style.width = pct.toFixed(1) + '%';
      var t = prog.querySelector('.st'); t.textContent = text; t.style.color = bad ? '#C4271D' : '#6E6E73';
      var pick = body.querySelector('[data-pick]'); if (pick) pick.disabled = state.uploading;
    }
    show(0, 'Starting upload of ' + files.length + (files.length === 1 ? ' video' : ' videos') + ' (' + mb(total) + ')…');
    function next() {
      if (i >= files.length) {
        state.uploading = false;
        if (!failed.length) state.note = '';
        show(100, failed.length ? (files.length - failed.length) + ' of ' + files.length + ' saved. Failed: ' + failed.join('; ') : 'Saved ' + files.length + (files.length === 1 ? ' video' : ' videos') + ' on the computer' + (auto ? ' · analysing there now' : ''), failed.length);
        refresh().then(poll);
        return;
      }
      var file = files[i];
      var name = (names && names[i]) || clipName('', file, i);
      var xhr = new XMLHttpRequest();
      xhr.open('POST', '/__dev/upload?folder=' + encodeURIComponent(folder) + '&name=' + encodeURIComponent(name) + '&analyse=' + (auto ? '1' : '0') + (note ? '&note=' + encodeURIComponent(note) : ''));
      xhr.setRequestHeader('X-Dev-Key', key());
      xhr.upload.onprogress = function (e) {
        show(total ? (100 * (doneBytes + e.loaded)) / total : 0, 'Uploading ' + (i + 1) + ' of ' + files.length + ' · ' + mb(doneBytes + e.loaded) + ' of ' + mb(total) + ' · keep this screen open');
      };
      xhr.onload = function () {
        var after = Promise.resolve();
        if (xhr.status !== 200) { var m = 'Failed'; try { m = JSON.parse(xhr.responseText).error; } catch (_) {} failed.push(name + ': ' + m); }
        else if (covers && covers[i]) { var saved = name; try { saved = JSON.parse(xhr.responseText).name || name; } catch (_) {} after = sendCover(folder, saved, covers[i]); }
        doneBytes += file.size; i++; after.then(next);
      };
      xhr.onerror = function () { failed.push(name + ': connection to the computer lost'); doneBytes += file.size; i++; next(); };
      xhr.send(file);
    }
    next();
  }
})();
