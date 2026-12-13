// Follows a tapped patch of a machine (the top plate of a weight stack, a sled, a plate horn, a belt
// buckle) from frame to frame by its look: normalised cross-correlation of a template cut from the first
// frame. No sticker needed; the plate's edge, selector holes and printed numbers give it texture.
//
// Images are grey { w, h, data, ox?, oy? } (features/velocity/services/vision/image.js); a crop says where
// it sits in the whole frame (ox, oy). Positions are always the whole frame's, in pixels.
//
//   const t = createPatchTracker({ size: 41 });
//   t.init(frameOrCrop, x, y);                 // the tapped point
//   const r = t.plan();                         // { sx, sy, sw, sh }: the crop to grab next
//   const p = t.track(crop, tSeconds);          // { t, x, y, score, ok }
//
// A match below minScore counts as lost (ok: false): the search widens and the gap stays a gap, never a
// guess. The first frame's template is always the reference (no drift); a slowly refreshed copy only
// helps through lighting changes.

const DEFAULTS = { size: 41, minScore: 0.6, radius: 10, lostRadius: 40, refresh: 0.08, refreshAbove: 0.85 };

const px = (img, x, y) => img.data[(y - (img.oy || 0)) * img.w + (x - (img.ox || 0))];

/** The square of side `size` centred on (cx, cy) as a zero-mean, unit-norm vector, or null if it leaves the image or is flat. */
function cut(img, cx, cy, size) {
  const h = size >> 1, x0 = Math.round(cx) - h, y0 = Math.round(cy) - h, ox = img.ox || 0, oy = img.oy || 0;
  if (x0 < ox || y0 < oy || x0 + size > ox + img.w || y0 + size > oy + img.h) return null;
  const v = new Float32Array(size * size);
  let m = 0;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { const a = px(img, x0 + i, y0 + j); v[j * size + i] = a; m += a; }
  m /= v.length;
  let n = 0;
  for (let k = 0; k < v.length; k++) { v[k] -= m; n += v[k] * v[k]; }
  n = Math.sqrt(n);
  if (!(n > 1e-3 * v.length)) return null;   // flat: nothing to follow
  for (let k = 0; k < v.length; k++) v[k] /= n;
  return v;
}

/** NCC score of template tpl against the image patch with top-left (x0, y0). */
function ncc(img, tpl, size, x0, y0) {
  const n = size * size, ox = img.ox || 0, oy = img.oy || 0, w = img.w, d = img.data;
  let s = 0, s2 = 0, st = 0;
  for (let j = 0; j < size; j++) {
    const row = (y0 + j - oy) * w + (x0 - ox), tr = j * size;
    for (let i = 0; i < size; i++) { const a = d[row + i]; s += a; s2 += a * a; st += a * tpl[tr + i]; }
  }
  const varA = s2 - (s * s) / n;
  return varA > 1e-6 ? st / Math.sqrt(varA) : 0;   // tpl is zero-mean, unit-norm
}

/** Sub-pixel offset of a peak from three scores either side (parabola), within ±0.5. */
const subpixel = (a, b, c) => { const d = a - 2 * b + c; return d < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (a - c) / d)) : 0; };

export function createPatchTracker(options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (!(o.size % 2)) o.size += 1;
  const half = o.size >> 1;
  let tpl0 = null, tplU = null, x = NaN, y = NaN, vx = 0, vy = 0, lastT = NaN, lost = 0, ok = false;

  // The crop and the search must predict the same position, including after dropped frames.
  const interval = (t) => Number.isFinite(lastT) && t > lastT ? t - lastT : 1 / 60;
  function search(img, tpl, cx, cy, r) {
    const ox = img.ox || 0, oy = img.oy || 0;
    const xMin = Math.max(ox, Math.round(cx - r) - half), xMax = Math.min(ox + img.w - o.size, Math.round(cx + r) - half);
    const yMin = Math.max(oy, Math.round(cy - r) - half), yMax = Math.min(oy + img.h - o.size, Math.round(cy + r) - half);
    if (xMax < xMin || yMax < yMin) return null;
    const W = xMax - xMin + 1, H = yMax - yMin + 1, sc = new Float32Array(W * H);
    let best = -2, bi = 0, bj = 0;
    // Coarse first when the window is wide (every 2nd position), then every position round the best.
    const step = r > 16 ? 2 : 1;
    for (let j = 0; j < H; j += step) for (let i = 0; i < W; i += step) {
      const s = ncc(img, tpl, o.size, xMin + i, yMin + j); sc[j * W + i] = s;
      if (s > best) { best = s; bi = i; bj = j; }
    }
    if (step > 1) {
      const ci = bi, cj = bj;
      for (let j = Math.max(0, cj - 2); j <= Math.min(H - 1, cj + 2); j++) for (let i = Math.max(0, ci - 2); i <= Math.min(W - 1, ci + 2); i++) {
        const s = ncc(img, tpl, o.size, xMin + i, yMin + j); sc[j * W + i] = s;
        if (s > best) { best = s; bi = i; bj = j; }
      }
    }
    const at = (i, j) => { if (i < 0 || j < 0 || i >= W || j >= H) return NaN; let s = sc[j * W + i]; if (!s) s = sc[j * W + i] = ncc(img, tpl, o.size, xMin + i, yMin + j); return s; };
    const l = at(bi - 1, bj), rr = at(bi + 1, bj), u = at(bi, bj - 1), dn = at(bi, bj + 1);
    const dx = Number.isFinite(l) && Number.isFinite(rr) ? subpixel(l, best, rr) : 0;
    const dy = Number.isFinite(u) && Number.isFinite(dn) ? subpixel(u, best, dn) : 0;
    return { x: xMin + bi + half + dx, y: yMin + bj + half + dy, score: best };
  }

  return {
    get size() { return o.size; },
    get ready() { return !!tpl0; },
    /** Start on the tapped point (x, y) of this frame. False when there's nothing there to follow. */
    init(img, x0, y0) {
      tpl0 = cut(img, x0, y0, o.size); tplU = tpl0 ? Float32Array.from(tpl0) : null;
      x = Math.round(x0); y = Math.round(y0); vx = 0; vy = 0; lastT = NaN; lost = 0; ok = !!tpl0;
      return !!tpl0;
    },
    /** The crop (whole-frame pixels) the next track() needs: the template plus the search window round the predicted spot. */
    plan(frameW = Infinity, frameH = Infinity, dt = 1 / 60) {
      const r = lost ? Math.min(o.lostRadius * (1 + lost / 10), 160) : o.radius + Math.hypot(vx, vy) * dt * 1.5;
      const cx = x + (ok ? vx * dt : 0), cy = y + (ok ? vy * dt : 0), m = Math.ceil(r) + half + 2;
      const sx = Math.max(0, Math.floor(cx - m)), sy = Math.max(0, Math.floor(cy - m));
      return { sx, sy, sw: Math.min(frameW - sx, 2 * m + 1), sh: Math.min(frameH - sy, 2 * m + 1), radius: r };
    },
    planAt(frameW, frameH, t) { return this.plan(frameW, frameH, interval(t)); },
    /** Find the patch in this frame or crop at time t (seconds). */
    track(img, t) {
      if (!tpl0) return { t, x: NaN, y: NaN, score: 0, ok: false };
      const dt = interval(t);
      const r = lost ? Math.min(o.lostRadius * (1 + lost / 10), 160) : o.radius + Math.hypot(vx, vy) * dt * 1.5;
      const cx = x + (ok ? vx * dt : 0), cy = y + (ok ? vy * dt : 0);
      let m = search(img, tpl0, cx, cy, r);
      if ((!m || m.score < o.minScore) && tplU) { const m2 = search(img, tplU, cx, cy, r); if (m2 && (!m || m2.score > m.score)) m = m2; }
      if (!m || m.score < o.minScore) { lost++; ok = false; return { t, x: NaN, y: NaN, score: m ? m.score : 0, ok: false }; }
      if (ok && Number.isFinite(lastT) && t > lastT) { vx = 0.6 * vx + 0.4 * (m.x - x) / dt; vy = 0.6 * vy + 0.4 * (m.y - y) / dt; } else { vx = 0; vy = 0; }
      x = m.x; y = m.y; lastT = t; lost = 0; ok = true;
      // Lighting drifts: let the second template follow it slowly, only on confident matches.
      if (m.score > o.refreshAbove) { const cur = cut(img, x, y, o.size); if (cur) { for (let k = 0; k < tplU.length; k++) tplU[k] = (1 - o.refresh) * tplU[k] + o.refresh * cur[k]; let n = 0; for (const v of tplU) n += v * v; n = Math.sqrt(n); for (let k = 0; k < tplU.length; k++) tplU[k] /= n; } }
      return { t, x, y, score: m.score, ok: true };
    },
  };
}
