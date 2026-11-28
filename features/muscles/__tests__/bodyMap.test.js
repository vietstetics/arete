import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BODY_AREAS } from '../data/bodyMap.js';
import { MUSCLES, placeOf, sideOf, checkArea, validateAreas, recoveryBlock, homeBlock, replaceBlock, bodyMapModule } from '../services/bodyMap.js';

test('the body map links every area to a tracked muscle, on the right side of the body', () => {
  const ok = validateAreas(BODY_AREAS);
  assert.equal(ok.length, BODY_AREAS.length);
  for (const a of BODY_AREAS) assert.deepEqual(checkArea(a), [], a.name);
  const drawn = new Set(BODY_AREAS.map((a) => a.muscle));
  for (const m of MUSCLES) assert.ok(drawn.has(m.id), `${m.id} has an area`);
});

test('the muscle list matches the recovery model in js/fitness.js', () => {
  const src = readFileSync(new URL('../../../js/fitness.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('const MUSCLE_GROUPS'), src.indexOf('];', src.indexOf('const MUSCLE_GROUPS')));
  const ids = [...block.matchAll(/id: '([^']+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(MUSCLES.map((m) => m.id).sort(), ids);
});

test('sides: front view mirrors (their right on the picture’s left), back view doesn’t', () => {
  assert.deepEqual(placeOf('M 200,300 L 210,300 L 205,310 Z').side, 'right');
  assert.deepEqual(placeOf('M 350,300 L 360,300 L 355,310 Z').side, 'left');
  assert.deepEqual(placeOf('M 620,300 L 630,300 L 625,310 Z'), { view: 'back', side: 'left', cx: 625 });
  assert.equal(placeOf('M 800,300 L 810,300 L 805,310 Z').side, 'right');
  assert.equal(placeOf('M 270,300 L 280,300 L 276,310 Z').side, 'middle');
  assert.equal(sideOf('calves-l'), 'left'); assert.equal(sideOf('abs'), 'middle');
  assert.deepEqual(checkArea({ muscle: 'calves-r', d: 'M 620,700 L 630,700 L 625,720 Z' }), ['Drawn on the left side, linked to the right']);
});

test('only safe, known areas are written into the app', () => {
  assert.throws(() => validateAreas([{ muscle: 'nope', d: 'M 1,1 L 2,2 Z' }]), /unknown muscle/);
  assert.throws(() => validateAreas([{ muscle: 'abs', d: 'M 1,1 L 2,2 Z"/><script>' }]), /bad shape/);
  assert.throws(() => validateAreas([{ muscle: 'abs', d: 'M 1,1 L 2000,2 Z' }]), /outside/);
  const [a] = validateAreas([{ name: '<b>Abs</b>', muscle: 'abs', d: 'M 1,1 L 2,2 Z' }]);
  assert.ok(!recoveryBlock([a]).includes('<b>'));
  assert.ok(recoveryBlock([a]).includes('data-muscle="abs"'));
});

test('Home gets coarse groups, and the blocks replace only what’s between the markers', () => {
  const areas = validateAreas([{ name: 'Left lat', muscle: 'lats-l', d: 'M 1,1 L 2,2 Z' }, { name: 'Left obliques', muscle: 'obliques-l', d: 'M 1,1 L 2,2 Z' }]);
  const home = homeBlock(areas);
  assert.ok(home.includes('data-m="upper-back"') && !home.includes('obliques'));
  assert.equal(replaceBlock('a<!--MUSCLE-START-->old<!--MUSCLE-END-->b', 'new'), 'a<!--MUSCLE-START-->new<!--MUSCLE-END-->b');
  assert.throws(() => replaceBlock('no markers', 'x'));
});

test('the pages draw what the data file holds, and the module round-trips', () => {
  const rec = readFileSync(new URL('../../../recovery.html', import.meta.url), 'utf8');
  const home = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
  const between = (h) => h.slice(h.indexOf('<!--MUSCLE-START-->') + 19, h.indexOf('<!--MUSCLE-END-->'));
  assert.equal(between(rec).replace(/\r/g, ''), recoveryBlock(validateAreas(BODY_AREAS)));
  assert.equal(between(home).replace(/\r/g, ''), homeBlock(validateAreas(BODY_AREAS)));
  assert.match(bodyMapModule(BODY_AREAS), /^\/\/ Drawn and named/);
});
