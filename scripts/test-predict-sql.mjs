// Runs supabase/predict.sql and the generated predict-registry.sql on a real Postgres (PGlite, in memory) with small
// stand-ins for Supabase's auth schema, then checks the rules they promise: own rows only, read-only registries,
// append-only history, explicit uncertainty, exact RIR labels only from confirmed failure sets, immutable personal
// models, spent final tests, data-derived readiness noise, and account deletion removing everything.
//
//   node --test scripts/test-predict-sql.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { registrySql } from './predict/cli.mjs';

const A = '00000000-0000-0000-0000-00000000000a', B = '00000000-0000-0000-0000-00000000000b';
const STUBS = `
  create role authenticated nologin;
  create role anon nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  insert into auth.users values ('${A}', 'a@example.test'), ('${B}', 'b@example.test');
`;

async function setup() {
  const db = new PGlite();
  await db.exec(STUBS);
  const sql = await readFile(new URL('../supabase/predict.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql); // safe to re-run
  const registry = await readFile(new URL('../supabase/predict-registry.sql', import.meta.url), 'utf8');
  assert.equal(registry, registrySql(), 'predict-registry.sql is current: run npm run predict:registry-sql');
  await db.exec(registry);
  await db.exec(registry); // idempotent
  return db;
}
const as = async (db, uid, q, params) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await db.query(q, params); } finally { await db.exec('reset role;'); }
};
const KEY = '["a","squat","barbell","rack-1","vertical-bar-velocity","plate","plate","mean-concentric-velocity","m/s","own-concentric-v2","plate-diameter-v1",0.45]';
const result = (over = {}) => {
  const r = { exercise_id: 'squat', prediction_type: 'e1rm', value: 150, lower_bound: 140, upper_bound: 160, units: 'kg', model_id: 'e1rm-individual-lv', model_version: '1.0.0',
    eligibility: 'available', validation_status: 'personal-calibration-required', category: 'EXPERIMENTAL', generated_at: '2026-12-10T10:00:00Z', unavailable_reasons: '[]', uncertainty: null, ...over };
  const cols = Object.keys(r);
  return { q: `insert into public.predict_results (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, params: Object.values(r) };
};
const insertResult = (db, uid, over) => { const { q, params } = result(over); return as(db, uid, q, params); };

test('registries are readable by signed-in people and writable by nobody through the API', async () => {
  const db = await setup();
  const n = await as(db, A, 'select count(*)::int as n from public.predict_models');
  assert.ok(n.rows[0].n >= 20);
  const research = await as(db, A, `select count(*)::int as n from public.predict_models where kind = 'research-derived' and consumer`);
  assert.equal(research.rows[0].n, 0, 'published models never reach users');
  await assert.rejects(as(db, A, `insert into public.predict_models (id, version, registry_version, type, kind, status, category, consumer, record) values ('x', '1', '1', 'rir', 'engineering', 'release-eligible', 'PREDICTED', true, '{}')`), /permission denied/);
  await assert.rejects(as(db, A, `update public.predict_evidence set title = 'x'`), /permission denied/);
  await db.exec('set role anon;');
  await assert.rejects(db.query('select * from public.predict_evidence'), /permission denied/);
  await db.exec('reset role;');
  await assert.rejects(db.query(`insert into public.predict_models (id, version, registry_version, type, kind, status, category, consumer, record) values ('y', '1', '1', 'rir', 'research-derived', 'release-eligible', 'PREDICTED', true, '{}')`), /check/, 'even the owner cannot release a published model');
  await assert.rejects(db.query(`insert into public.predict_exercise_support (registry_id, support_version, type, quantity, state) values ('curl', '1', 'e1rm', 'path-speed', 'personal-calibration-required')`), /check/, 'body-point speeds never reach strength models');
});

test('people see and write only their own rows; anonymous visitors get nothing', async () => {
  const db = await setup();
  await insertResult(db, A);
  assert.equal((await as(db, A, 'select count(*)::int as n from public.predict_results')).rows[0].n, 1);
  assert.equal((await as(db, B, 'select count(*)::int as n from public.predict_results')).rows[0].n, 0);
  await assert.rejects(insertResult(db, B, { user_id: A }), /row-level security/);
  await db.exec('set role anon;');
  await assert.rejects(db.query('select * from public.predict_results'), /permission denied/);
  await db.exec('reset role;');
});

test('prediction results are append-only and keep their model version', async () => {
  const db = await setup();
  await insertResult(db, A);
  await assert.rejects(as(db, A, `update public.predict_results set model_version = '2.0.0'`), /permission denied/);
  await assert.rejects(as(db, A, 'delete from public.predict_results'), /permission denied/);
  assert.equal((await as(db, A, 'select model_version from public.predict_results')).rows[0].model_version, '1.0.0');
  await assert.rejects(insertResult(db, A, { model_id: 'invented-model' }), /foreign key/);
});

test('every available prediction states its uncertainty; unavailable ones keep a reason and no value', async () => {
  const db = await setup();
  await assert.rejects(insertResult(db, A, { lower_bound: null, upper_bound: null }), /check/, 'no bounds and no explicit state');
  await insertResult(db, A, { lower_bound: null, upper_bound: null, uncertainty: JSON.stringify({ state: 'not-estimable', reason: 'Two weights give no uncertainty range.' }) });
  await assert.rejects(insertResult(db, A, { lower_bound: 155 }), /check/, 'bounds must contain the value');
  await assert.rejects(insertResult(db, A, { value: 'NaN' }), /check/);
  await assert.rejects(insertResult(db, A, { value: 'Infinity', upper_bound: 'Infinity' }), /check/);
  await assert.rejects(insertResult(db, A, { eligibility: 'unavailable', category: 'UNAVAILABLE' }), /check/, 'an unavailable result cannot carry a value');
  await assert.rejects(insertResult(db, A, { eligibility: 'unavailable', value: null, lower_bound: null, upper_bound: null, category: 'UNAVAILABLE' }), /check/, 'needs a reason');
  await insertResult(db, A, { eligibility: 'unavailable', value: null, lower_bound: null, upper_bound: null, category: 'UNAVAILABLE', unavailable_reasons: JSON.stringify([{ code: 'personal-calibration-required' }]) });
  await insertResult(db, A, { prediction_type: 'rpe-equivalent', model_id: 'rpe-equivalent', units: 'rpe', value: null, lower_bound: 5, upper_bound: 6 });
  await assert.rejects(insertResult(db, A, { eligibility: 'unavailable', value: null, lower_bound: 5, upper_bound: 6, category: 'UNAVAILABLE', unavailable_reasons: '[{"code":"x"}]' }), /check/, 'an unavailable result has no range either');
  await assert.rejects(insertResult(db, A, { prediction_type: 'hypertrophy' }), /check/, 'prohibited predictions are not a type');
  await assert.rejects(insertResult(db, A, { units: 'lb' }), /check/);
});

test('an exact RIR label needs a confirmed failure set and equals N − i; reported RIR stays a separate, weaker label', async () => {
  const db = await setup();
  const label = (rec, i, rir, src = 'confirmed-failure') => as(db, A, `insert into public.predict_rir_observations (record_id, rep_index, label_source, rir) values ('${rec}', ${i}, '${src}', ${rir})`);
  await assert.rejects(label('r1', 1, 6), /confirmed failure set/);
  await as(db, A, `insert into public.predict_failure_sets (record_id, endpoint, successful_reps, load_kg, comparability_key, confirmed_at) values ('r1', 'technical', 7, 100, '${KEY}', now())`);
  await label('r1', 1, 6);
  await assert.rejects(label('r1', 2, 4), /successful repetitions minus/);
  await assert.rejects(label('r1', 8, 0), /successful repetitions minus/, 'no label past the last successful repetition');
  await label('r9', 3, 2, 'reported');
  await assert.rejects(as(db, A, `insert into public.predict_failure_sets (record_id, endpoint, successful_reps, load_kg, comparability_key, assisted, confirmed_at) values ('r2', 'technical', 5, 100, '${KEY}', true, now())`), /check/, 'an assisted set is not a confirmed failure');
  await assert.rejects(as(db, A, `insert into public.predict_failure_sets (record_id, endpoint, successful_reps, load_kg, comparability_key, confirmed_at) values ('r3', 'voluntary', 5, 100, '${KEY}', now())`), /check/);
});

test('calibration observations are rested, in kilograms and metres per second, and tied to a session', async () => {
  const db = await setup();
  await as(db, A, `insert into public.predict_calibration_sessions (id, workflow, comparability_key, registry_id, protocol_version, started_at) values ('c1', 'load-velocity', '${KEY}', 'squat', 1, now())`);
  const obs = (rec, load, v, rested = true, session = 'c1') => as(db, A, `insert into public.predict_lv_observations (record_id, calibration_session_id, load_kg, velocity_mps, rep_index, definition, measurement_version, comparability_key, rested, observed_at) values ('${rec}', '${session}', ${load}, ${v}, 1, 'fastest of first three', 'own-concentric-v2', '${KEY}', ${rested}, now())`);
  await obs('o1', 60, 0.95);
  await assert.rejects(obs('o2', -20, 0.9), /check/, 'negative load');
  await assert.rejects(obs('o3', 60, 0), /check/, 'zero velocity');
  await assert.rejects(obs('o4', 60, 0.9, false), /check/, 'unrested set');
  await assert.rejects(obs('o5', 60, 0.9, true, 'missing'), /foreign key/);
  await assert.rejects(as(db, A, `update public.predict_lv_observations set velocity_mps = 1.2`), /permission denied/);
  await as(db, A, `update public.predict_calibration_sessions set completed_at = now() where id = 'c1'`);
  await assert.rejects(as(db, A, `update public.predict_calibration_sessions set workflow = 'readiness'`), /permission denied/);
});

test('personal models: coefficients and training data never change; superseded models never return', async () => {
  const db = await setup();
  const model = (id) => as(db, A, `insert into public.predict_personal_models (id, model_id, model_version, comparability_key, training_data) values ('${id}', 'lv-profile-ols', '1.0.0', '${KEY}', '[{"setId":"s1"}]')`);
  await model('lv-profile-ols@aaaa');
  await as(db, A, `insert into public.predict_model_coefficients (model_record_id, name, value) values ('lv-profile-ols@aaaa', 'a', 1.6), ('lv-profile-ols@aaaa', 'b', -0.01)`);
  await assert.rejects(as(db, A, `update public.predict_model_coefficients set value = 2`), /permission denied/);
  await assert.rejects(as(db, A, `update public.predict_personal_models set training_data = '[]'`), /permission denied/);
  await assert.rejects(as(db, A, `insert into public.predict_model_coefficients (model_record_id, name, value) values ('lv-profile-ols@aaaa', 'c', 'NaN')`), /check/);
  await model('lv-profile-ols@bbbb');
  await as(db, A, `update public.predict_personal_models set status = 'superseded', superseded_at = now(), superseded_by = 'lv-profile-ols@bbbb' where id = 'lv-profile-ols@aaaa'`);
  await assert.rejects(as(db, A, `update public.predict_personal_models set status = 'active', superseded_at = null where id = 'lv-profile-ols@aaaa'`), /never becomes active again/);
  const history = await as(db, A, `select id, version_number, status from public.predict_model_history order by version_number`);
  assert.deepEqual(history.rows.map((r) => [r.id, Number(r.version_number), r.status]), [['lv-profile-ols@aaaa', 1, 'superseded'], ['lv-profile-ols@bbbb', 2, 'active']]);
  assert.equal((await as(db, B, `select count(*)::int as n from public.predict_model_history`)).rows[0].n, 0, 'the history view keeps row security');
  await assert.rejects(as(db, A, `insert into public.predict_personal_models (id, model_id, model_version, comparability_key, training_data) values ('x@1', 'not-a-model', '1.0.0', '${KEY}', '[]')`), /foreign key/);
});

test('a final test is spent once a second model fingerprint is evaluated on the same sessions', async () => {
  const db = await setup();
  const look = async (fp, sessions = `array['w-9','w-8']`, family = 'rir') => {
    await as(db, A, `insert into public.predict_validation_results (run_id, family, model_id, model_version, comparability_key, partition, final_sessions, fingerprint, n, metrics) values ('run', '${family}', 'rir-individual-linear', '1.0.0', 'k', 'final', ${sessions}, '${fp}', 12, '{}')`);
    return (await as(db, A, `select independent from public.predict_validation_results order by created_at desc, id limit 1`)).rows[0].independent;
  };
  assert.equal(await look('aaaa'), true);
  assert.equal(await look('aaaa', `array['w-8','w-9']`), true, 'the same model again; session order does not matter');
  assert.equal(await look('bbbb'), false, 'another model on the same final sessions');
  assert.equal(await look('aaaa'), false, 'once spent, it stays spent');
  assert.equal(await look('cccc', `array['w-10']`), true, 'a new final session is a new test');
  await assert.rejects(as(db, A, `update public.predict_validation_results set independent = true`), /permission denied/);
});

test('readiness noise comes only from the person’s own repeated sessions', async () => {
  const db = await setup();
  const base = (sessions, te, sdc) => as(db, A, `insert into public.predict_readiness_baselines (comparability_key, load_kg, computed_at, sessions, baseline_mps, typical_error_mps, sdc95_mps) values ('${KEY}', 60, now() + (random() * interval '1 day'), ${sessions}, 0.8, ${te}, ${sdc})`);
  await base(2, 'null', 'null');
  await assert.rejects(base(2, 0.01, 0.0277), /check/, 'no SDC95 from fewer than three sessions');
  await assert.rejects(base(5, 'null', 0.03), /check/, 'no SDC95 without a typical error');
  await base(5, 0.01, 0.0277);
});

test('deleting the account removes every Predict row', async () => {
  const db = await setup();
  await insertResult(db, A);
  await as(db, A, `insert into public.predict_failure_sets (record_id, endpoint, successful_reps, load_kg, comparability_key, confirmed_at) values ('r1', 'technical', 7, 100, '${KEY}', now())`);
  await db.exec(`delete from auth.users where id = '${A}'`);
  for (const t of ['predict_results', 'predict_failure_sets']) assert.equal((await db.query(`select count(*)::int as n from public.${t}`)).rows[0].n, 0, t);
});
