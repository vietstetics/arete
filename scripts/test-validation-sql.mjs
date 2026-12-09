// Runs supabase/validation.sql on a real Postgres (PGlite, in memory) with small stand-ins for Supabase's
// auth and storage schemas, then checks the rules it promises: developers only, live results can't be
// changed, final-test readings are sealed, the final evaluation returns totals only and needs a frozen
// version, and a final-test participant can't be moved out.
//
//   node --test scripts/test-validation-sql.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const DEV = '00000000-0000-0000-0000-00000000000d', OTHER = '00000000-0000-0000-0000-00000000000e';
const STUBS = `
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, delete on storage.objects to authenticated;
  grant usage on schema public to authenticated;
  alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
  insert into auth.users values ('${DEV}', 'dev@example.test'), ('${OTHER}', 'someone@example.test');
`;

async function setup() {
  const db = new PGlite();
  await db.exec(STUBS);
  const sql = await readFile(new URL('../supabase/validation.sql', import.meta.url), 'utf8');
  await db.exec(sql);
  await db.exec(sql); // safe to re-run
  await db.exec(`insert into public.val_developers (user_id) values ('${DEV}')`);
  return db;
}
const as = async (db, uid, q, params) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await db.query(q, params); } finally { await db.exec('reset role;'); }
};
const seed = `
  insert into public.val_projects (id, name) values ('arete-30', 'Test');
  insert into public.val_exercises (project_id, key, name, camera_page, camera_ex, method, quantity) values ('arete-30', 'bench', 'Bench', 'curl-lab', 'bench', 'plate', 'vertical-resistance-velocity');
  insert into public.val_participants (project_id, code, partition, consent_at, consent_version) values
    ('arete-30', 'P01', 'development', now(), 'v1'), ('arete-30', 'P05', 'final', now(), 'v1');
  insert into public.val_sessions (id, project_id, participant_code, exercise_key, quantity) values
    ('S-20261210-dev1', 'arete-30', 'P01', 'bench', 'vertical-resistance-velocity'),
    ('S-20261210-fin1', 'arete-30', 'P05', 'bench', 'vertical-resistance-velocity');
`;

test('only developers see or write lab data', async () => {
  const db = await setup();
  for (const q of seed.split(';').map((s) => s.trim()).filter(Boolean)) await as(db, DEV, q);
  const mine = await as(db, DEV, 'select count(*)::int as n from public.val_sessions');
  assert.equal(mine.rows[0].n, 2);
  const theirs = await as(db, OTHER, 'select count(*)::int as n from public.val_sessions');
  assert.equal(theirs.rows[0].n, 0);
  await assert.rejects(as(db, OTHER, `insert into public.val_projects (id, name) values ('x', 'x')`));
  const isDev = await as(db, OTHER, 'select public.val_is_developer() as d');
  assert.equal(isDev.rows[0].d, false);
});

test('live results are kept; replays are separate rows', async () => {
  const db = await setup();
  for (const q of seed.split(';').map((s) => s.trim()).filter(Boolean)) await as(db, DEV, q);
  await as(db, DEV, `insert into public.val_reps (session_id, source, rep_index, classification, mcv) values ('S-20261210-dev1', 'live', 0, 'counted', 0.50)`);
  await as(db, DEV, `update public.val_reps set mcv = 0.9 where source = 'live'`);       // silently matches no row
  await as(db, DEV, `delete from public.val_reps where source = 'live'`);
  const live = await as(db, DEV, `select mcv from public.val_reps where source = 'live'`);
  assert.deepEqual(live.rows.map((r) => r.mcv), [0.5]);
  await assert.rejects(as(db, DEV, `insert into public.val_reps (session_id, source, run_key, rep_index, classification) values ('S-20261210-dev1', 'replay', 'live', 0, 'counted')`), 'a replay may not pose as live');
  await as(db, DEV, `insert into public.val_reps (session_id, source, run_key, rep_index, classification, mcv) values ('S-20261210-dev1', 'replay', 'run-1', 0, 'counted', 0.52)`);
  const all = await as(db, DEV, `select count(*)::int as n from public.val_reps`);
  assert.equal(all.rows[0].n, 2);
});

test('final-test readings are sealed and only totals come out', async () => {
  const db = await setup();
  for (const q of seed.split(';').map((s) => s.trim()).filter(Boolean)) await as(db, DEV, q);
  const rep = 'aaaaaaaa-0000-0000-0000-000000000001', ref = 'bbbbbbbb-0000-0000-0000-000000000001', ref2 = 'bbbbbbbb-0000-0000-0000-000000000002';
  await as(db, DEV, `insert into public.val_reps (id, session_id, source, rep_index, classification, con_start, con_end, mcv) values ('${rep}', 'S-20261210-fin1', 'live', 0, 'counted', 1.0, 1.8, 0.48)`);
  await as(db, DEV, `insert into public.val_references (id, session_id, device, quantity, ref_index, mcv) values ('${ref}', 'S-20261210-fin1', 'vitruve', 'vertical-resistance-velocity', 0, 0.50)`);
  await as(db, DEV, `insert into public.val_references (id, session_id, device, quantity, ref_index, mcv) values ('${ref2}', 'S-20261210-dev1', 'vitruve', 'vertical-resistance-velocity', 0, 0.61)`);
  await as(db, DEV, `insert into public.val_matches (session_id, reference_id, rep_id) values ('S-20261210-fin1', '${ref}', '${rep}')`);
  const seen = await as(db, DEV, 'select mcv from public.val_references');
  assert.deepEqual(seen.rows.map((r) => r.mcv), [0.61], 'the final reading is hidden; the development one is not');
  const counts = await as(db, DEV, 'select * from public.val_sealed_counts()');
  assert.deepEqual(counts.rows, [{ session_id: 'S-20261210-fin1', sealed: 1 }]);
  await as(db, DEV, `update public.val_references set mcv = 0.1 where id = '${ref}'`);
  await assert.rejects(as(db, DEV, `update public.val_participants set partition = 'development' where code = 'P05'`), /sealed/);
  await assert.rejects(as(db, DEV, `update public.val_sessions set partition_override = 'development' where id = 'S-20261210-fin1'`), /sealed/);

  await as(db, DEV, `insert into public.val_algorithm_versions (version) values ('v1'), ('v2')`);
  await as(db, DEV, `insert into public.val_final_predictions (run_id, session_id, rep_index, con_start, con_end, mcv) values ('run-a', 'S-20261210-fin1', 0, 1.05, 1.75, 0.53)`);
  await assert.rejects(as(db, DEV, `select public.val_final_evaluate('run-a', 'v1')`), /freeze/);
  await as(db, DEV, `update public.val_algorithm_versions set frozen = true where version in ('v1', 'v2')`);
  const r = (await as(db, DEV, `select public.val_final_evaluate('run-a', 'v1') as r`)).rows[0].r;
  assert.equal(r.pairs, 1); assert.equal(r.references, 1);
  assert.ok(Math.abs(r.bias - 0.03) < 1e-9, 'uses the sealed 0.50, not the 0.1 an update tried to write');
  assert.ok(!JSON.stringify(r).includes('0.5,') && !('readings' in r), 'totals only');
  let p = (await as(db, DEV, `select final_independent from public.val_projects`)).rows[0];
  assert.equal(p.final_independent, true);
  await as(db, DEV, `insert into public.val_final_predictions (run_id, session_id, rep_index, con_start, con_end, mcv) values ('run-b', 'S-20261210-fin1', 0, 1.05, 1.75, 0.50)`);
  await as(db, DEV, `select public.val_final_evaluate('run-b', 'v2')`);
  p = (await as(db, DEV, `select final_independent, final_note from public.val_projects`)).rows[0];
  assert.equal(p.final_independent, false, 'a second version evaluated on the final test spends it');
  await assert.rejects(as(db, OTHER, `select public.val_final_evaluate('run-a', 'v1')`), /developer/);
});

test('mixed participants split sessions by a fixed hash; storage is developer-only', async () => {
  const db = await setup();
  for (const q of seed.split(';').map((s) => s.trim()).filter(Boolean)) await as(db, DEV, q);
  await as(db, DEV, `update public.val_participants set partition = 'mixed' where code = 'P01'`);
  const parts = new Set();
  for (let i = 0; i < 12; i++) {
    const id = `S-20261211-mx${String(i).padStart(2, '0')}`;
    await as(db, DEV, `insert into public.val_sessions (id, project_id, participant_code, exercise_key, quantity) values ('${id}', 'arete-30', 'P01', 'bench', 'vertical-resistance-velocity')`);
    const a = (await as(db, DEV, `select public.val_session_partition('${id}') as p`)).rows[0].p;
    const b = (await as(db, DEV, `select public.val_session_partition('${id}') as p`)).rows[0].p;
    assert.equal(a, b); parts.add(a);
  }
  assert.deepEqual([...parts].sort(), ['development', 'validation']);
  await as(db, DEV, `insert into storage.objects (bucket_id, name) values ('validation', 'landmarks/S-1.json.gz')`);
  assert.equal((await as(db, OTHER, `select count(*)::int as n from storage.objects`)).rows[0].n, 0);
  assert.equal((await as(db, DEV, `select count(*)::int as n from storage.objects`)).rows[0].n, 1);
  const b = (await db.query(`select public from storage.buckets where id = 'validation'`)).rows[0];
  assert.equal(b.public, false);
});
