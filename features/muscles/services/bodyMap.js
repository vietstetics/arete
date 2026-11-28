// The body map: named areas drawn over body-diagram.png (1254 px square, shown in a 1000 × 1000 viewBox),
// each linked to one muscle id the recovery model tracks (js/fitness.js MUSCLE_GROUPS). The areas live in
// features/muscles/data/bodyMap.js, drawn and named in body-map.html (dev tools); saving there rewrites the
// shapes in recovery.html (which Training reuses) and index.html between their MUSCLE-START/END markers.
//
// Left and right are the person's own. The front view (left half of the picture) faces you, so the
// person's right is on the picture's left; the back view (right half) faces away, so their right is on
// the picture's right.

/** The muscles the recovery model tracks, and the Home dashboard group each one paints. */
export const MUSCLES = [
  { id: 'chest-l', name: 'Left pec', home: 'chest' },
  { id: 'chest-r', name: 'Right pec', home: 'chest' },
  { id: 'delt-front-l', name: 'Left front delt', home: 'shoulders' },
  { id: 'delt-front-r', name: 'Right front delt', home: 'shoulders' },
  { id: 'delt-rear-l', name: 'Left rear delt', home: 'shoulders' },
  { id: 'delt-rear-r', name: 'Right rear delt', home: 'shoulders' },
  { id: 'biceps-l', name: 'Left biceps', home: 'biceps' },
  { id: 'biceps-r', name: 'Right biceps', home: 'biceps' },
  { id: 'triceps-l', name: 'Left triceps', home: 'triceps' },
  { id: 'triceps-r', name: 'Right triceps', home: 'triceps' },
  { id: 'forearm-l', name: 'Left forearm', home: 'forearms' },
  { id: 'forearm-r', name: 'Right forearm', home: 'forearms' },
  { id: 'abs', name: 'Abs', home: 'abs' },
  { id: 'obliques-l', name: 'Left obliques', home: null },
  { id: 'obliques-r', name: 'Right obliques', home: null },
  { id: 'traps', name: 'Traps', home: 'upper-back' },
  { id: 'upper-back', name: 'Upper back', home: 'upper-back' },
  { id: 'lats-l', name: 'Left lat', home: 'upper-back' },
  { id: 'lats-r', name: 'Right lat', home: 'upper-back' },
  { id: 'lower-back', name: 'Lower back', home: 'upper-back' },
  { id: 'glutes-l', name: 'Left glute', home: 'glutes' },
  { id: 'glutes-r', name: 'Right glute', home: 'glutes' },
  { id: 'quads-l', name: 'Left quads', home: 'quadriceps' },
  { id: 'quads-r', name: 'Right quads', home: 'quadriceps' },
  { id: 'hamstrings-l', name: 'Left hamstrings', home: 'hamstrings' },
  { id: 'hamstrings-r', name: 'Right hamstrings', home: 'hamstrings' },
  { id: 'adductors-l', name: 'Left adductors', home: null },
  { id: 'adductors-r', name: 'Right adductors', home: null },
  { id: 'calves-l', name: 'Left calf', home: 'calves' },
  { id: 'calves-r', name: 'Right calf', home: 'calves' },
];
const BY_ID = new Map(MUSCLES.map((m) => [m.id, m]));
export const muscleById = (id) => BY_ID.get(id) || null;

/** The middle of each figure in viewBox units (front ≈ 275, back ≈ 706), measured on body-diagram.png. */
export const FIGURE_MID = { front: 276, back: 706 };

/** Every point of a path's d ("M x,y L x,y … Z", one or more pieces). */
export function pathPoints(d) {
  const out = [];
  const re = /(-?\d+(?:\.\d+)?)[ ,]+(-?\d+(?:\.\d+)?)/g;
  let m;
  while ((m = re.exec(String(d || '')))) out.push([+m[1], +m[2]]);
  return out;
}

/** Which view and which of the person's sides an area sits on, from where it's drawn. */
export function placeOf(d) {
  const pts = pathPoints(d);
  if (!pts.length) return null;
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const view = cx < 500 ? 'front' : 'back';
  const off = cx - FIGURE_MID[view];
  const side = Math.abs(off) < 12 ? 'middle' : view === 'front' ? (off < 0 ? 'right' : 'left') : (off < 0 ? 'left' : 'right');
  return { view, side, cx };
}

/** The side a muscle id is for: 'left', 'right' or 'middle'. */
export const sideOf = (id) => /-l$/.test(id) ? 'left' : /-r$/.test(id) ? 'right' : 'middle';

/**
 * Problems with an area's link, in plain words (empty when fine): an unknown muscle, or a left/right
 * muscle drawn on the other side of the body.
 */
export function checkArea(a) {
  const out = [];
  if (!muscleById(a.muscle)) out.push('Not linked to a muscle');
  const place = placeOf(a.d);
  if (!place) out.push('No shape');
  else if (muscleById(a.muscle)) {
    const want = sideOf(a.muscle);
    if (want !== 'middle' && place.side !== 'middle' && want !== place.side) out.push(`Drawn on the ${place.side} side, linked to the ${want}`);
  }
  return out;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const D_OK = /^[MLZ0-9 ,.\-]+$/;

/** Throws unless the areas are safe to write into the app (known muscles, plain path data, sane sizes). */
export function validateAreas(areas) {
  if (!Array.isArray(areas) || areas.length > 300) throw new Error('Expected up to 300 areas');
  return areas.map((a, i) => {
    const name = String(a?.name ?? '').trim().slice(0, 60);
    const d = String(a?.d ?? '').trim();
    if (!muscleById(a?.muscle)) throw new Error(`Area ${i + 1}: unknown muscle ${a?.muscle}`);
    if (!d || d.length > 20000 || !D_OK.test(d)) throw new Error(`Area ${i + 1}: bad shape`);
    if (pathPoints(d).some(([x, y]) => x < -5 || x > 1005 || y < -5 || y > 1005)) throw new Error(`Area ${i + 1}: outside the picture`);
    return { name: name || muscleById(a.muscle).name, muscle: a.muscle, d };
  });
}

/** The shapes for recovery.html's #svg-body (Training reads them from there too). */
export function recoveryBlock(areas) {
  return '\n' + areas.map((a) => `          <path class="muscle-patch" data-muscle="${a.muscle}" fill="#D1D1D6" tabindex="0" aria-label="${esc(a.name)}"\n            d="${a.d}"/>`).join('\n') + '\n\n        ';
}

/** The shapes for Home's muscle recovery card (coarse groups; obliques and adductors have none). */
export function homeBlock(areas) {
  return '\n' + areas.filter((a) => muscleById(a.muscle).home)
    .map((a) => `            <path class="mr" data-m="${muscleById(a.muscle).home}" fill="#D1D1D6" aria-label="${esc(a.name)}" d="${a.d}"/>`).join('\n') + '\n            ';
}

/** html with what's between <!--MUSCLE-START--> and <!--MUSCLE-END--> replaced. */
export function replaceBlock(html, block) {
  const a = html.indexOf('<!--MUSCLE-START-->'), b = html.indexOf('<!--MUSCLE-END-->');
  if (a < 0 || b < a) throw new Error('No MUSCLE-START/END markers');
  return html.slice(0, a + '<!--MUSCLE-START-->'.length) + block + html.slice(b);
}

/** The data file's source. */
export function bodyMapModule(areas) {
  return '// Drawn and named in body-map.html (dev tools), saved by scripts/dev-server.mjs. Coordinates are in the\n'
    + '// 1000 × 1000 viewBox over body-diagram.png; left and right are the person\'s own.\n'
    + '// See features/muscles/services/bodyMap.js.\n\n'
    + 'export const BODY_AREAS = [\n'
    + areas.map((a) => `  { name: ${JSON.stringify(a.name)}, muscle: ${JSON.stringify(a.muscle)}, d: ${JSON.stringify(a.d)} },`).join('\n')
    + '\n];\n';
}
