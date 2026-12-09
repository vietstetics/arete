// Is the pose model's depth one scale too small, per clip? A bone keeps its length, so if the depth the
// model gives (z) is the true depth × k, every frame of every bone fits  across² = L² − K·z²  with K = 1/k²
// (one K per clip, one L per bone). This fits K on each cached clip (test-videos/.poses) and shows whether
// scaling depth by √K makes the bones keep their length (spread of each bone's length over the clip,
// before → after), and whether each bone on its own wants the same K (if not, one scale isn't the model).
//   node scripts/experiments/depth-scale-fit.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve('test-videos/.poses');
const BONES = [[11, 13], [12, 14], [13, 15], [14, 16], [23, 25], [24, 26], [25, 27], [26, 28]];
const NAMES = ['upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'thighL', 'thighR', 'shinL', 'shinR'];
const files = [];
for (const d of readdirSync(dir)) { const p = join(dir, d); if (statSync(p).isDirectory()) for (const f of readdirSync(p)) if (f.endsWith('.json')) files.push(join(p, f)); }
const cv = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length) / m; };
// Least squares for  y_i = a_b − K x_i  (a_b per bone): K from the within-bone covariance.
function fitK(groups) {
  let sxy = 0, sxx = 0;
  for (const g of groups) {
    const mx = g.reduce((a, r) => a + r.z2, 0) / g.length, my = g.reduce((a, r) => a + r.xy2, 0) / g.length;
    for (const r of g) { sxy += (r.z2 - mx) * (r.xy2 - my); sxx += (r.z2 - mx) ** 2; }
  }
  return sxx > 0 ? -sxy / sxx : NaN;
}
const rowsOut = [];
for (const file of files.sort()) {
  let data; try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
  const name = file.slice(dir.length + 1).split(/[\/]/).join('/').replace(/\.json$/, '');
  const groups = [];
  BONES.forEach(([a, b], bi) => {
    const g = [];
    for (const fr of data.frames || []) {
      const p = fr.poses && fr.poses[0];
      if (!p || !p.w || Math.min(p.lm[a][3], p.lm[b][3]) < 0.7) continue;
      const A = p.w[a], B = p.w[b];
      g.push({ xy2: (A[0] - B[0]) ** 2 + (A[1] - B[1]) ** 2, z2: (A[2] - B[2]) ** 2 });
    }
    // Only bones that turn towards the phone at times (else depth says nothing about K).
    const zs = g.map((r) => Math.sqrt(r.z2)).sort((x, y) => x - y);
    if (g.length >= 60 && zs[Math.floor(0.9 * (zs.length - 1))] > 0.08) groups.push(Object.assign(g, { name: NAMES[bi] }));
  });
  if (!groups.length) { rowsOut.push(`${name.padEnd(46)} no bone turns towards the phone enough to fit`); continue; }
  const K = fitK(groups);
  const per = groups.map((g) => `${g.name} ${fitK([g]).toFixed(1)}`).join(', ');
  const spread = (k) => groups.map((g) => cv(g.map((r) => Math.sqrt(r.xy2 + k * r.z2))));
  const before = spread(1), after = spread(Math.max(1, K));
  const m = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  rowsOut.push(`${name.padEnd(46)} K ${K.toFixed(2)} (depth × ${Math.sqrt(Math.max(0, K)).toFixed(2)}) · bone length spread ${(100 * m(before)).toFixed(1)}% → ${(100 * m(after)).toFixed(1)}% · each bone's K: ${per}`);
}
console.log(rowsOut.join('\n'));
