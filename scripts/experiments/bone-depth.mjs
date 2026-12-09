// TRIED, NOT USED (9 December 2026). Rebuilding the pose model's depth from bone lengths, so a lift reads the
// same speed from any camera spot. Wired into liftTrackers.js (per person, before liftFeatures), it cut the
// spread of speeds between camera spots in scripts/velocity-angles.mjs --depth (made-up sets, the model's
// depth squeezed to 40%) from up to 155% to about 35%. But on the cached real clips it made counting
// worse (scripts/evaluate-trackers.mjs: 148 → 137 of 172 reps counted, extra reps 5 → 10, a part-rep
// counted as full): rebuilt depths jitter on real video. Kept to test for speed only (counting left as it
// is), once the same set has been filmed with two phones at once, so the two speeds can be compared.
// To try it: import { createBoneDepth } and, in chooseLifter after unswap,
//   who.bones ||= createBoneDepth(); const fw = who.bones.fix(q.lm, q.w, t); f = liftFeatures(q.lm, fw, fopts)
//
// The pose model's 3D joints (world landmarks) are squeezed along the line of sight. Side to side and
// up and down it places joints well, but how far a joint is towards or away from the phone comes out
// far too small: on the cached real clips (test-videos/.poses), a bone pointing at the phone measured
// 55–80% of its own length (curls: the forearm's depth about 30% of what its length needs). So a curl
// filmed from in front read a smaller, slower lift than the same curl filmed side-on.
//
// Bones don't change length. Each bone's length is learnt over the set (the longest it looks: when it lies
// across the picture, the model measures it well), and every frame its depth is rebuilt from that
// length and its side-to-side and up-and-down extent: depth² = length² − across². The model's own depth
// still says which way (towards or away from the phone). The skeleton is rebuilt from the hips out:
// the torso, then the shoulder and hip lines, then each arm and leg joint from the one before it.
// Pure logic: no camera, no DOM. One per person followed (createBoneDepth()), fed every frame.

// [from, to] joints. The torso runs from the middle of the hips (H) to the middle of the shoulders (S).
const LIMB_BONES = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [27, 31], [28, 30], [28, 32]];
const HAND = { 15: [17, 19, 21], 16: [18, 20, 22] };
const MIN_SEEN = 0.7;   // both ends seen at least this clearly to learn from it
const KEEP = 240;       // lengths kept per bone (8 s at 30 fps): enough to ride out noise, and it follows a new lifter
const NEED = 10;        // lengths needed before a bone is rebuilt
const SIGN_HOLD = 0.015; // m: a model depth this small can't say which way the bone points (the last way is kept)
// m: how far a bone's side-to-side and up-and-down extent wobbles from frame to frame (real clips: about
// 0.9 cm per joint). A bone lying across the picture would otherwise be given depth by the wobble alone
// (depth² = length² − across² is very sensitive there), and tip towards or away from the phone.
const ACROSS_WOBBLE = 0.015;

const sub = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const pctl = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

// s: each joint's depth is the median of this long (the model's depth flickers by about 2 cm from frame to
// frame, twice as much as across: unsmoothed, that flicker alone made a curl filmed from in front read up
// to 20% fast). Side to side and up and down are left as they are.
const DEPTH_MEDIAN = 0.15;

export function createBoneDepth() {
  const seen = new Map(), sign = new Map(), zs = [];
  function learn(key, d, vis) {
    if (!(vis >= MIN_SEEN)) return;
    const len = Math.hypot(d[0], d[1], d[2]);
    if (!(len > 1e-4)) return;
    let s = seen.get(key); if (!s) { s = { all: [] }; seen.set(key, s); }
    s.all.push(len); if (s.all.length > KEEP) s.all.shift();
  }
  // The bone's length: about the longest it has looked over the last few seconds (the squeeze only ever
  // shortens it; it looks its full length whenever it lies across the picture). Not the very longest:
  // the wobble makes some frames look longer than the bone is.
  function lengthOf(key) {
    const s = seen.get(key);
    return s && s.all.length >= NEED ? pctl(s.all, 0.8) : NaN;
  }
  // The bone's vector with its depth rebuilt (or as the model gave it, while its length isn't known).
  function rebuild(key, d) {
    const L = lengthOf(key);
    if (!Number.isFinite(L)) return d;
    const across = Math.hypot(d[0], d[1]), wide = across + ACROSS_WOBBLE;
    if (wide >= L) return d;
    let sg = sign.get(key) || (d[2] < 0 ? -1 : 1);
    if (Math.abs(d[2]) > SIGN_HOLD) sg = d[2] < 0 ? -1 : 1;
    sign.set(key, sg);
    // Never flatter than the model has it (its depth is only ever too small).
    return [d[0], d[1], sg * Math.max(Math.abs(d[2]), Math.sqrt(L * L - wide * wide))];
  }
  return {
    /**
     * lm: 33 picture landmarks (for how clearly each joint is seen); w: 33 world landmarks {x, y, z} (m).
     * Returns new world landmarks with the depths rebuilt (w itself until there's anything to rebuild).
     */
    fix(lm, w, t = NaN) {
      if (!w || w.length < 33 || !lm || lm.length < 33) return w;
      // Depth relative to the hips, smoothed in time (needs the frame's time).
      if (Number.isFinite(t)) {
        const hz = (w[23].z + w[24].z) / 2;
        zs.push({ t, z: w.map((q) => q.z - hz) }); while (zs.length > 1 && t - zs[0].t > DEPTH_MEDIAN - 1e-6) zs.shift();
        if (zs.length > 2) w = w.map((q, i) => { const v = zs.map((f) => f.z[i]).sort((a, b) => a - b); return { ...q, z: hz + v[(v.length - 1) >> 1] }; });
      }
      const vis = (i) => (lm[i] && Number.isFinite(lm[i].visibility) ? lm[i].visibility : 1);
      const mid = (a, b) => ({ x: (w[a].x + w[b].x) / 2, y: (w[a].y + w[b].y) / 2, z: (w[a].z + w[b].z) / 2 });
      const H = mid(23, 24), S = mid(11, 12);
      const bones = [['torso', S, H, Math.min(vis(11), vis(12), vis(23), vis(24))],
        ['shoulders', w[12], w[11], Math.min(vis(11), vis(12))], ['hips', w[24], w[23], Math.min(vis(23), vis(24))],
        ...LIMB_BONES.map(([a, b]) => [`${a}-${b}`, w[b], w[a], Math.min(vis(a), vis(b))])];
      for (const [key, to, from, v] of bones) learn(key, sub(to, from), v);
      const out = w.map((q) => ({ ...q }));
      const put = (i, p) => { out[i] = { ...out[i], x: p[0], y: p[1], z: p[2] }; };
      const plus = (p, d) => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];
      // Torso: the shoulders' middle from the hips' middle. Then each line through its middle.
      const h = [H.x, H.y, H.z], s = plus(h, rebuild('torso', sub(S, H)));
      const half = (key, a, b, m) => { const d = rebuild(key, sub(w[a], w[b])).map((x) => x / 2); put(a, plus(m, d)); put(b, plus(m, d.map((x) => -x))); };
      half('shoulders', 12, 11, s); half('hips', 24, 23, h);
      // Head and face move with the shoulders.
      const ds = [s[0] - S.x, s[1] - S.y, s[2] - S.z];
      for (let i = 0; i <= 10; i++) put(i, plus([w[i].x, w[i].y, w[i].z], ds));
      // Limbs, each joint from the one before it (already rebuilt).
      for (const [a, b] of LIMB_BONES) {
        const base = [out[a].x, out[a].y, out[a].z];
        put(b, plus(base, rebuild(`${a}-${b}`, sub(w[b], w[a]))));
        // The hand's points keep their place around the wrist.
        if (HAND[b]) for (const i of HAND[b]) put(i, plus([out[b].x, out[b].y, out[b].z], sub(w[i], w[b])));
      }
      return out;
    },
    /** A bone's learnt length (m), NaN while it isn't known. For tests. */
    lengthOf,
  };
}
