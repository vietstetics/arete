import test from 'node:test';
import assert from 'node:assert/strict';
import { syncText, recordsPayload } from '../services/vbtSync.js';

const store = (o = {}) => ({ getItem: (k) => o[k] ?? null, setItem: (k, v) => { o[k] = v; } });

test('a sync says what reached the computer and what didn’t', () => {
  assert.equal(syncText({ records: 12, sandboxTries: 3, sent: 4, failed: 0, left: 0, problems: [] }),
    'On the computer: 12 set records, 3 sandbox tries, 4 videos. Nothing left on the phone.');
  assert.equal(syncText({ records: null, sandboxTries: null, sent: 1, failed: 2, left: 2, problems: [] }),
    'On the computer: 1 video. 2 videos failed: send again.');
  assert.match(syncText({ records: null, sandboxTries: null, sent: 0, failed: 0, left: 0, problems: ['Set records didn’t reach the computer'] }), /Set records didn’t reach the computer\.$/);
});

test('the records file is the same one the dashboard exports', () => {
  const p = recordsPayload(store({ arete_velocity_sets: JSON.stringify([{ id: 'a', code: 'LPU-1207-1' }]) }));
  assert.ok(Array.isArray(p.records) && Array.isArray(p.sessions) && p.sandbox && Array.isArray(p.sandbox.tries));
  assert.ok(Date.parse(p.exportedAt));
});
