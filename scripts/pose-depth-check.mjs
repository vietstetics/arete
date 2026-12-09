// How squeezed is the pose model's depth on real clips? A bone doesn't change length, and side to side and
// up and down the model places joints well, so a bone whose across-the-picture extent is short must point
// towards or away from the phone by sqrt(length² − across²). This compares the depth the model gives with
// that, on every cached clip (test-videos/.poses), per bone.
//   node scripts/pose-depth-check.mjs
// 9 December 2026, medians over the clips: upper arm 69%, forearm 83%, thigh 63%, shin 60%. Worst: curls
// about 30% (a bone pointing at the phone measured 55–80% of its length), squats' thighs 20–65%, dips'
// forearms 15–20%; flyes and presses 80–110%. This is why a lift filmed from
// in front can read a different speed from the same lift filmed side-on (scripts/velocity-angles.mjs
// --depth shows how much). Fixing it from bone lengths (scripts/experiments/bone-depth.mjs) helped on
// made-up sets but made counting worse on these clips; filming one set with two phones at once is the way
// to test a fix for speed.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve('test-videos/.poses');
const BONES = { upperArm: [[11, 13], [12, 14]], forearm: [[13, 15], [14, 16]], thigh: [[23, 25], [24, 26]], shin: [[25, 27], [26, 28]] };
const files = [];
for (const d of readdirSync(dir)) { const p = join(dir, d); if (statSync(p).isDirectory()) for (const f of readdirSync(p)) if (f.endsWith('.json')) files.push(join(p, f)); }
const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const all = {};
for (const file of files.sort()) {
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
  const name = file.slice(dir.length + 1).split(/[\\/]/).join('/').replace(/\.json$/, '');
  const out = [];
  for (const [bone, pairs] of Object.entries(BONES)) for (const [a, b] of pairs) {
    const rows = [];
    for (const fr of data.frames || []) {
      const p = fr.poses && fr.poses[0];
      if (!p || !p.w || Math.min(p.lm[a][3], p.lm[b][3]) < 0.7) continue;
      const A = p.w[a], B = p.w[b], inp = Math.hypot(A[0] - B[0], A[1] - B[1]), dz = Math.abs(A[2] - B[2]);
      rows.push({ inp, dz, len: Math.hypot(inp, dz) });
    }
    // The bone's length: from frames where it lies across the picture (depth under 30% of it).
    const flat = rows.filter((r) => r.dz < 0.3 * r.len);
    if (rows.length < 60 || flat.length < 20) continue;
    const L = med(flat.map((r) => r.len));
    // Frames where the bone must point well towards or away from the phone.
    const deep = rows.filter((r) => r.inp < 0.8 * L);
    if (deep.length < 15) continue;
    const seen = med(deep.map((r) => r.dz / Math.sqrt(Math.max(1e-9, L * L - Math.min(r.inp, L) ** 2))));
    const len = med(deep.map((r) => r.len)) / L;
    out.push(`${bone} ${a % 2 ? 'L' : 'R'}: depth ${(seen * 100).toFixed(0)}%, length ${(len * 100).toFixed(0)}% (${deep.length} frames)`);
    (all[bone] ||= []).push(seen);
  }
  if (out.length) console.log(`${name}\n    ${out.join(' · ')}`);
}
console.log('\nDepth the model gives, as a share of what the bone\'s length needs (median over clips): ' + Object.entries(all).map(([k, v]) => `${k} ${(med(v) * 100).toFixed(0)}% (${v.length} bones)`).join(' · '));
