// Which ARETE rep each reference reading belongs to. The reference's rep numbers need not line up with
// ARETE's: ARETE may have missed a rep, or counted one that wasn't there. Pure; shared by the lab page,
// the CLI and tests. Manual matches from the lab always win over these suggestions.

const fin = Number.isFinite;

/** Splits typed readings: one rep per line or separated by commas/spaces; "x", "missed", "-" = a rep with no reading. */
export function parseBulk(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.trim(); if (!t) continue;
    // "0.52, 48" (speed, ROM cm) on one line, or several speeds on one line.
    const parts = t.split(/[,;\t ]+/).filter(Boolean);
    if (parts.length === 2 && /^\d+(\.\d+)?$/.test(parts[1]) && +parts[1] > 3) { out.push({ mcv: num(parts[0]), romCm: +parts[1] }); continue; }
    for (const p of parts) out.push({ mcv: num(p), romCm: null });
  }
  return out;
}
const num = (s) => (/^(x|missed|miss|-|n\/?a)$/i.test(s) ? null : fin(+s) && +s >= 0 && +s < 20 ? +s : null);

/**
 * Reads a device CSV export. Finds a header row with a velocity column (mean/avg velocity, MCV, MPV) and
 * optional peak velocity, ROM/displacement and rep columns. ROM in cm or mm is converted to metres.
 * Returns { rows: [{ index, mcv, pcv, romM }], columns } or { error }.
 */
export function parseCsv(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const split = (l) => { const out = []; let cur = '', q = false; for (const ch of l) { if (ch === '"') q = !q; else if ((ch === ',' || ch === ';') && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };
  for (let h = 0; h < Math.min(lines.length, 10); h++) {
    const head = split(lines[h]).map((c) => c.toLowerCase());
    const find = (re) => head.findIndex((c) => re.test(c));
    const iv = find(/(mean|avg|average).*(velocity|speed)|^mcv|^mpv|mean propulsive/);
    if (iv < 0) continue;
    const ip = find(/peak.*(velocity|speed)|^pcv|^pv$/), ir = find(/rom|range|displacement|distance/), irep = find(/^rep|rep ?(#|no|number)/);
    const romUnit = ir >= 0 ? (/mm/.test(head[ir]) ? 0.001 : /\bm\b|\(m\)/.test(head[ir]) ? 1 : 0.01) : 0;
    const rows = [];
    for (const l of lines.slice(h + 1)) {
      const c = split(l); const v = parseFloat(c[iv]);
      if (!fin(v)) continue;
      rows.push({ index: irep >= 0 && fin(parseInt(c[irep], 10)) ? parseInt(c[irep], 10) - 1 : rows.length, mcv: v, pcv: ip >= 0 && fin(parseFloat(c[ip])) ? parseFloat(c[ip]) : null, romM: ir >= 0 && fin(parseFloat(c[ir])) ? parseFloat(c[ir]) * romUnit : null });
    }
    return { rows, columns: { velocity: head[iv], peak: ip >= 0 ? head[ip] : null, rom: ir >= 0 ? head[ir] : null } };
  }
  return { error: 'No velocity column found (looked for mean/average velocity, MCV or MPV).' };
}

/**
 * Suggested matches between ARETE's reps (in time order) and reference readings (in the device's order).
 * Both lists are in the order the reps happened, so this is a sequence alignment: a pair costs the speed
 * difference (scaled to the set's speed), skipping an ARETE rep = it counted a rep that wasn't there,
 * skipping a reading = ARETE missed that rep. With timing on both sides (a reference video), the time
 * overlap decides instead.
 * Returns [{ refIndex, repIndex | null }] for every reading, and falseReps: ARETE rep indexes left over.
 */
export function suggestMatches(reps, refs, { gap = 0.35 } = {}) {
  const A = reps.map((r, i) => ({ ...r, i })), B = refs.map((r, j) => ({ ...r, j }));
  const timed = A.every((r) => fin(r.con_start) && fin(r.con_end)) && B.length && B.every((r) => fin(r.con_start) && fin(r.con_end));
  const speeds = [...A.map((r) => r.mcv), ...B.map((r) => r.mcv)].filter(fin);
  const scale = speeds.length ? Math.max(0.1, speeds.reduce((a, b) => a + b, 0) / speeds.length) : 0.5;
  const cost = (a, b) => {
    if (timed) { const ov = Math.min(a.con_end, b.con_end) - Math.max(a.con_start, b.con_start); const len = Math.max(1e-3, Math.min(a.con_end - a.con_start, b.con_end - b.con_start)); return ov > 0 ? 1 - Math.min(1, ov / len) : 5; }
    if (!fin(a.mcv) || !fin(b.mcv)) return gap * 0.9;   // a rep with no reading still pairs before it is skipped
    return Math.abs(a.mcv - b.mcv) / scale;
  };
  const n = A.length, m = B.length;
  const D = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), P = Array.from({ length: n + 1 }, () => new Int8Array(m + 1));
  for (let i = 1; i <= n; i++) { D[i][0] = i * gap; P[i][0] = 1; }
  for (let j = 1; j <= m; j++) { D[0][j] = j * gap; P[0][j] = 2; }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const pair = D[i - 1][j - 1] + cost(A[i - 1], B[j - 1]), skipA = D[i - 1][j] + gap, skipB = D[i][j - 1] + gap;
    if (pair <= skipA && pair <= skipB) { D[i][j] = pair; P[i][j] = 0; } else if (skipA <= skipB) { D[i][j] = skipA; P[i][j] = 1; } else { D[i][j] = skipB; P[i][j] = 2; }
  }
  const pairs = [], falseReps = [];
  let i = n, j = m;
  while (i > 0 || j > 0) {
    const p = i > 0 && j > 0 ? P[i][j] : i > 0 ? 1 : 2;
    if (p === 0) { pairs.push({ refIndex: j - 1, repIndex: i - 1 }); i--; j--; }
    else if (p === 1) { falseReps.push(i - 1); i--; }
    else { pairs.push({ refIndex: j - 1, repIndex: null }); j--; }
  }
  return { pairs: pairs.reverse(), falseReps: falseReps.reverse(), timed };
}

/** Applies manual choices over suggestions: manual[refIndex] = repIndex | null. A rep is used at most once. */
export function resolveMatches(suggested, manual = {}) {
  const used = new Set(Object.values(manual).filter((v) => v != null));
  const out = suggested.pairs.map((p) => {
    if (Object.prototype.hasOwnProperty.call(manual, p.refIndex)) return { refIndex: p.refIndex, repIndex: manual[p.refIndex], method: 'manual' };
    if (p.repIndex != null && used.has(p.repIndex)) return { refIndex: p.refIndex, repIndex: null, method: 'auto' };
    if (p.repIndex != null) used.add(p.repIndex);
    return { ...p, method: 'auto' };
  });
  return out;
}
