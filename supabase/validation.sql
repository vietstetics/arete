-- ARETE Validation Lab: calibration and validation data (developer only).
-- Run once in Supabase → SQL Editor, after schema.sql. Safe to re-run. Then run the last line (with
-- your own email) to make your account the lab's developer. Nothing here touches app users' data.
--
-- What lives where
--   Supabase (this file)   sessions, ARETE's reps, reference readings, matches, annotations, algorithm
--                          versions, benchmark runs, and the pose-point files (private bucket "validation").
--   The laptop             the original set videos (validation-data/videos, via the dev server), each
--                          listed in val_assets with its size and SHA-256.
--
-- Rules the database enforces
--   - Only accounts in val_developers can read or write any of it (Row-Level Security).
--   - ARETE's original results (val_reps.source = 'live') can be added but never changed or deleted;
--     replays are stored as new rows under their own run.
--   - Reference readings for final-test participants are sealed: they can be added, but nobody can read
--     them through the API. Only val_final_evaluate() sees them, and it returns totals, never readings.
--   - A participant can't be moved out of the final test once a sealed reading exists.
--   Units: times in seconds from the recording's first frame, speeds in m/s, distances in metres, loads
--   in the unit stated beside them.


-- ── Who may use the lab ──────────────────────────────────────────────────────
create table if not exists public.val_developers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.val_developers enable row level security;
drop policy if exists "developer reads self" on public.val_developers;
create policy "developer reads self" on public.val_developers for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.val_is_developer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.val_developers where user_id = auth.uid());
$$;
revoke all on function public.val_is_developer() from public;
grant execute on function public.val_is_developer() to authenticated;

-- ── Project, protocol, participants, exercises ───────────────────────────────
create table if not exists public.val_projects (
  id          text primary key check (char_length(id) between 1 and 80),
  name        text not null check (char_length(name) between 1 and 160),
  config      jsonb not null default '{}'::jsonb check (pg_column_size(config) < 200000),  -- weeks, targets, partitions
  final_independent boolean not null default true,   -- false once final-test results shaped the algorithm
  final_note  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.val_exercises (
  project_id  text not null references public.val_projects(id) on delete cascade,
  key         text not null check (key ~ '^[a-z0-9-]{1,60}$'),
  name        text not null check (char_length(name) between 1 and 160),
  camera_page text not null check (camera_page in ('curl-lab', 'machine-cam')),
  camera_ex   text not null check (char_length(camera_ex) between 1 and 60),   -- the camera page's ?ex=
  method      text not null check (char_length(method) between 1 and 60),      -- plate, body, stack…
  quantity    text not null check (quantity in ('vertical-resistance-velocity', '3d-resistance-speed', 'landmark-velocity', 'joint-angular-velocity', 'cable-extension-velocity')),
  week        integer check (week between 1 and 8),
  active      boolean not null default true,
  position    integer not null default 0,
  primary key (project_id, key)
);

-- One row per protocol line: e.g. week 1, bench, "light", 10 reps. participant_code null = every participant of that week.
create table if not exists public.val_protocol_items (
  id          text primary key check (char_length(id) between 1 and 120),
  project_id  text not null references public.val_projects(id) on delete cascade,
  week        integer not null check (week between 1 and 8),
  participant_code text check (participant_code ~ '^P[0-9]{2,3}$'),
  exercise_key text not null,
  condition   text not null check (condition in ('light', 'moderate', 'heavy', 'camera-angle', 'camera-distance', 'unusual', 'standard')),
  rep_target  integer not null check (rep_target between 0 and 1000),
  position    integer not null default 0,
  foreign key (project_id, exercise_key) references public.val_exercises(project_id, key) on delete cascade
);
create index if not exists val_protocol_by_project on public.val_protocol_items (project_id, week);

create table if not exists public.val_participants (
  project_id  text not null references public.val_projects(id) on delete cascade,
  code        text not null check (code ~ '^P[0-9]{2,3}$'),           -- pseudonymous: never a name
  partition   text not null default 'development' check (partition in ('development', 'validation', 'final', 'mixed')),
  week_joined integer check (week_joined between 1 and 8),
  consent_at  timestamptz not null,                                     -- recording consent is required
  consent_version text not null check (char_length(consent_version) between 1 and 40),
  height_cm   numeric(5,1) check (height_cm between 100 and 250),
  retention_until date,                                                 -- delete their recordings after this
  notes       text check (char_length(notes) <= 2000),
  created_at  timestamptz not null default now(),
  primary key (project_id, code)
);

-- ── Algorithm versions and calibration configurations ───────────────────────
create table if not exists public.val_algorithm_versions (
  version     text primary key check (char_length(version) between 1 and 80),
  git_commit  text check (git_commit ~ '^[0-9a-f]{7,40}$'),
  config      jsonb not null default '{}'::jsonb,
  frozen      boolean not null default false,       -- frozen before the final test is evaluated
  frozen_at   timestamptz,
  notes       text,
  created_at  timestamptz not null default now()
);
create table if not exists public.val_calibration_configs (
  id          text primary key check (char_length(id) between 1 and 80),
  algorithm_version text references public.val_algorithm_versions(version),
  config      jsonb not null,
  notes       text,
  created_at  timestamptz not null default now()
);

-- ── Recording sessions (one set) ─────────────────────────────────────────────
create table if not exists public.val_sessions (
  id            text primary key check (id ~ '^S-[0-9]{8}-[a-z0-9]{4,12}$'),
  project_id    text not null references public.val_projects(id) on delete cascade,
  participant_code text not null,
  exercise_key  text not null,
  variation     text check (char_length(variation) <= 120),
  protocol_item_id text references public.val_protocol_items(id) on delete set null,
  condition     text not null default 'standard' check (condition in ('light', 'moderate', 'heavy', 'camera-angle', 'camera-distance', 'unusual', 'standard')),
  set_number    integer check (set_number between 1 and 100),
  load          numeric(7,2) check (load >= 0 and load < 2000),
  load_unit     text not null default 'kg' check (load_unit in ('kg', 'lb', 'plate', 'level')),
  target_reps   integer check (target_reps between 0 and 200),
  camera        jsonb not null default '{}'::jsonb,   -- distance_m, angle_deg, height_m, lens, orientation, settings
  body_orientation text check (body_orientation in ('standing', 'seated', 'incline', 'decline', 'lying', 'prone', 'hanging', 'kneeling', 'other')),
  lighting      text check (char_length(lighting) <= 60),
  reference     jsonb not null default '{}'::jsonb,   -- device, model, attachment, orientation
  quantity      text not null check (quantity in ('vertical-resistance-velocity', '3d-resistance-speed', 'landmark-velocity', 'joint-angular-velocity', 'cable-extension-velocity')),
  calibration_method text check (char_length(calibration_method) <= 80),
  calibration   jsonb not null default '{}'::jsonb,   -- what the camera page used: height, plate size, taps…
  notes         text check (char_length(notes) <= 4000),
  device        jsonb not null default '{}'::jsonb,   -- user agent, platform, screen
  fps_requested numeric(6,2),
  fps_effective numeric(6,2),
  frames        integer,
  dropped_frames integer,
  duplicate_frames integer,
  app_version   text check (char_length(app_version) <= 80),
  algorithm_version text check (char_length(algorithm_version) <= 80),
  git_commit    text check (git_commit is null or git_commit ~ '^[0-9a-f]{7,40}$'),
  recorded_at   timestamptz,
  status        text not null default 'draft' check (status in ('draft', 'recorded', 'complete', 'failed', 'discarded')),
  failure_reason text check (char_length(failure_reason) <= 400),
  partition_override text check (partition_override in ('development', 'validation', 'final')),
  schema_version integer not null default 1,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (project_id, participant_code) references public.val_participants(project_id, code) on delete cascade,
  foreign key (project_id, exercise_key) references public.val_exercises(project_id, key)
);
create index if not exists val_sessions_by_participant on public.val_sessions (project_id, participant_code, exercise_key);

-- Which partition a session belongs to: its override, else its participant's, else (mixed) a fixed hash of the id.
create or replace function public.val_session_partition(sid text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(s.partition_override,
    case when p.partition <> 'mixed' then p.partition
         when ('x' || substr(md5(s.id), 1, 8))::bit(32)::bigint % 3 = 0 then 'validation'
         else 'development' end)
  from public.val_sessions s join public.val_participants p on p.project_id = s.project_id and p.code = s.participant_code
  where s.id = sid and public.val_is_developer();
$$;
revoke all on function public.val_session_partition(text) from public;
grant execute on function public.val_session_partition(text) to authenticated;
-- Every session's partition at once (the lab and the CLI).
create or replace function public.val_session_partitions() returns table (session_id text, partition text)
language sql stable security definer set search_path = public as $$
  select s.id, public.val_session_partition(s.id) from public.val_sessions s where public.val_is_developer();
$$;
revoke all on function public.val_session_partitions() from public;
grant execute on function public.val_session_partitions() to authenticated;

-- ── Files that belong to a session ───────────────────────────────────────────
create table if not exists public.val_assets (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null references public.val_sessions(id) on delete cascade,
  kind        text not null check (kind in ('video', 'landmarks', 'trace', 'reference-video', 'diagnostics', 'reference-export')),
  location    text not null check (location in ('laptop', 'storage', 'phone')),
  path        text not null check (char_length(path) between 1 and 400),   -- storage key or path under validation-data/
  bytes       bigint check (bytes >= 0),
  sha256      text check (sha256 ~ '^[0-9a-f]{64}$'),
  content_type text,
  format      text,                                    -- e.g. arete-landmarks/1
  received_at timestamptz,                             -- when the laptop or storage confirmed the bytes
  created_at  timestamptz not null default now(),
  unique (session_id, kind, location)
);

-- ── ARETE's reps: the live result, and each replay under its run ─────────────
create table if not exists public.val_reps (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null references public.val_sessions(id) on delete cascade,
  source      text not null check (source in ('live', 'replay')),
  run_key     text not null default 'live' check (char_length(run_key) between 1 and 80),  -- 'live' or a benchmark run id
  algorithm_version text,
  rep_index   integer not null check (rep_index between 0 and 1000),
  side        text check (side in ('left', 'right', 'both')),
  classification text not null check (classification in ('counted', 'short', 'unclear', 'rejected')),
  rejection_reason text,
  con_start   double precision, con_end double precision,
  ecc_start   double precision, ecc_end double precision,
  mcv         double precision check (mcv is null or (mcv >= 0 and mcv < 20)),
  pcv         double precision check (pcv is null or (pcv >= 0 and pcv < 40)),
  rom_m       double precision,
  con_dur     double precision, ecc_dur double precision,
  confidence  double precision check (confidence is null or (confidence between 0 and 1)),
  view_score  double precision,
  units       text not null default 'm/s' check (units in ('m/s', 'relative')),
  created_at  timestamptz not null default now(),
  unique (session_id, run_key, rep_index),
  check ((source = 'live') = (run_key = 'live'))
);
create index if not exists val_reps_by_run on public.val_reps (run_key, session_id);

-- ── Reference readings (Vitruve and others) ──────────────────────────────────
create table if not exists public.val_references (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null references public.val_sessions(id) on delete cascade,
  device      text not null check (device in ('vitruve', 'gymaware', 't-force', 'high-speed-video', 'kinovea', 'motion-capture', 'other')),
  quantity    text not null check (quantity in ('vertical-resistance-velocity', '3d-resistance-speed', 'landmark-velocity', 'joint-angular-velocity', 'cable-extension-velocity')),
  ref_index   integer not null check (ref_index between 0 and 1000),   -- the device's own rep number, 0-based
  mcv         double precision check (mcv is null or (mcv >= 0 and mcv < 20)),
  pcv         double precision check (pcv is null or (pcv >= 0 and pcv < 40)),
  rom_m       double precision,
  con_dur     double precision,
  con_start   double precision, con_end double precision,   -- from a reference video, when known
  note        text check (char_length(note) <= 400),
  sealed      boolean not null default false,                -- set by the database for final-test participants
  created_at  timestamptz not null default now(),
  unique (session_id, device, ref_index)
);

create or replace function public.val_seal_reference() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.sealed := (public.val_session_partition(new.session_id) = 'final');
  if tg_op = 'UPDATE' and old.sealed then raise exception 'sealed final-test readings cannot be changed'; end if;
  return new;
end $$;
drop trigger if exists val_seal_reference on public.val_references;
create trigger val_seal_reference before insert or update on public.val_references for each row execute function public.val_seal_reference();

-- Which ARETE live rep each reading belongs to. A reading with no rep = a rep ARETE missed;
-- a live rep with no reading = a rep ARETE counted that wasn't there (see val_annotations).
create table if not exists public.val_matches (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null references public.val_sessions(id) on delete cascade,
  reference_id uuid not null references public.val_references(id) on delete cascade,
  rep_id      uuid references public.val_reps(id) on delete cascade,     -- null: ARETE missed this rep
  method      text not null default 'auto' check (method in ('auto', 'manual')),
  created_at  timestamptz not null default now(),
  unique (reference_id)
);
create unique index if not exists val_matches_one_per_rep on public.val_matches (rep_id) where rep_id is not null;

-- Human corrections, kept apart from what the algorithm produced.
create table if not exists public.val_annotations (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null references public.val_sessions(id) on delete cascade,
  kind        text not null check (kind in ('missed-rep', 'false-rep', 'boundary', 'landmark', 'tracking-failure', 'partial-rep', 'note')),
  rep_id      uuid references public.val_reps(id) on delete cascade,
  t_start     double precision, t_end double precision,
  data        jsonb not null default '{}'::jsonb,
  note        text check (char_length(note) <= 2000),
  created_at  timestamptz not null default now()
);
create index if not exists val_annotations_by_session on public.val_annotations (session_id);

-- ── Benchmarks and regression cases ──────────────────────────────────────────
create table if not exists public.val_benchmark_runs (
  id          text primary key check (char_length(id) between 1 and 80),
  algorithm_version text not null,
  git_commit  text,
  calibration_config text,
  dataset_version text not null,       -- the manifest's hash
  partition   text not null check (partition in ('development', 'validation', 'final')),
  mode        text not null check (mode in ('landmark', 'video', 'trace', 'live')),
  reference_definitions jsonb not null default '{}'::jsonb,
  summary     jsonb not null,          -- statistics, counts, coverage, targets
  by_exercise jsonb not null default '{}'::jsonb,
  compared_to text,
  changes     jsonb,
  created_at  timestamptz not null default now()
);
create table if not exists public.val_benchmark_results (
  run_id      text not null references public.val_benchmark_runs(id) on delete cascade,
  session_id  text not null references public.val_sessions(id) on delete cascade,
  metrics     jsonb not null,
  primary key (run_id, session_id)
);
create table if not exists public.val_regression_cases (
  id          text primary key check (char_length(id) between 1 and 80),
  session_id  text references public.val_sessions(id) on delete cascade,
  issue       text not null check (char_length(issue) between 1 and 200),
  expect      jsonb not null,          -- e.g. {"counted": 10} or {"maxExtra": 0}
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ── Final test: predictions go in, only totals come out ──────────────────────
create table if not exists public.val_final_predictions (
  run_id      text not null,
  session_id  text not null references public.val_sessions(id) on delete cascade,
  rep_index   integer not null,
  con_start   double precision, con_end double precision,
  mcv         double precision,
  classification text not null default 'counted',
  primary key (run_id, session_id, rep_index)
);
create table if not exists public.val_final_evaluations (
  id          uuid primary key default gen_random_uuid(),
  run_id      text not null,
  algorithm_version text not null,
  result      jsonb not null,
  evaluated_at timestamptz not null default now()
);

-- Compares a run's predictions with the sealed final-test readings. Each reading's live rep gives the
-- rep's concentric window; the prediction whose concentric window overlaps it most is that rep.
-- Returns counts and error totals only. Refuses unless the algorithm version is frozen; once a second,
-- different version is evaluated, the final test is marked as no longer independent.
create or replace function public.val_final_evaluate(p_run text, p_version text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb; prev text;
begin
  if not public.val_is_developer() then raise exception 'not a lab developer'; end if;
  if not exists (select 1 from public.val_algorithm_versions where version = p_version and frozen) then
    raise exception 'freeze algorithm version % before the final test', p_version;
  end if;
  select algorithm_version into prev from public.val_final_evaluations order by evaluated_at desc limit 1;
  with refs as (
    select r.id, r.session_id, r.mcv as ref_mcv, coalesce(r.con_start, lr.con_start) as cs, coalesce(r.con_end, lr.con_end) as ce
    from public.val_references r
    join public.val_matches m on m.reference_id = r.id
    left join public.val_reps lr on lr.id = m.rep_id
    where r.sealed and r.mcv is not null
  ), paired as (
    select refs.*, (select p.mcv from public.val_final_predictions p
        where p.run_id = p_run and p.session_id = refs.session_id and p.classification = 'counted'
          and least(p.con_end, refs.ce) - greatest(p.con_start, refs.cs) > 0
        order by least(p.con_end, refs.ce) - greatest(p.con_start, refs.cs) desc limit 1) as pred
    from refs
  ), sessions as (select distinct session_id from public.val_references where sealed)
  select jsonb_build_object(
    'references', (select count(*) from refs),
    'unmatched_references', (select count(*) from paired where pred is null),
    'predictions', (select count(*) from public.val_final_predictions p where p.run_id = p_run and p.classification = 'counted' and p.session_id in (select session_id from sessions)),
    'pairs', (select count(*) from paired where pred is not null),
    'bias', (select avg(pred - ref_mcv) from paired where pred is not null),
    'mae', (select avg(abs(pred - ref_mcv)) from paired where pred is not null),
    'rmse', (select sqrt(avg((pred - ref_mcv) ^ 2)) from paired where pred is not null),
    'sd', (select stddev_samp(pred - ref_mcv) from paired where pred is not null),
    'sessions', (select count(*) from sessions)
  ) into res;
  insert into public.val_final_evaluations (run_id, algorithm_version, result) values (p_run, p_version, res);
  if prev is not null and prev <> p_version then
    update public.val_projects set final_independent = false,
      final_note = format('Final test evaluated with %s and then %s: no longer independent; record new final-test participants.', prev, p_version);
  end if;
  return res;
end $$;
revoke all on function public.val_final_evaluate(text, text) from public;
grant execute on function public.val_final_evaluate(text, text) to authenticated;

-- A participant can't leave the final test once a sealed reading of theirs exists.
create or replace function public.val_guard_partition() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.partition = 'final' and new.partition <> 'final' and exists (
    select 1 from public.val_references r join public.val_sessions s on s.id = r.session_id
    where r.sealed and s.project_id = old.project_id and s.participant_code = old.code) then
    raise exception 'participant % has sealed final-test readings', old.code;
  end if;
  return new;
end $$;
drop trigger if exists val_guard_partition on public.val_participants;
create trigger val_guard_partition before update on public.val_participants for each row execute function public.val_guard_partition();

create or replace function public.val_guard_session() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.val_references r where r.session_id = old.id and r.sealed)
     and (new.partition_override is distinct from old.partition_override or new.participant_code <> old.participant_code) then
    raise exception 'session % has sealed final-test readings', old.id;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists val_guard_session on public.val_sessions;
create trigger val_guard_session before update on public.val_sessions for each row execute function public.val_guard_session();

-- ── Row-Level Security: developers only ──────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['val_projects', 'val_exercises', 'val_protocol_items', 'val_participants', 'val_algorithm_versions',
    'val_calibration_configs', 'val_sessions', 'val_assets', 'val_annotations', 'val_benchmark_runs', 'val_benchmark_results',
    'val_regression_cases', 'val_matches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "developers" on public.%I', t);
    execute format('create policy "developers" on public.%I for all to authenticated using (public.val_is_developer()) with check (public.val_is_developer())', t);
  end loop;
end $$;

-- Reps: live results can be added and read, never changed or removed (deleting the session removes them).
alter table public.val_reps enable row level security;
drop policy if exists "developers read" on public.val_reps;
drop policy if exists "developers add" on public.val_reps;
drop policy if exists "replays change" on public.val_reps;
drop policy if exists "replays remove" on public.val_reps;
create policy "developers read" on public.val_reps for select to authenticated using (public.val_is_developer());
create policy "developers add" on public.val_reps for insert to authenticated with check (public.val_is_developer());
create policy "replays change" on public.val_reps for update to authenticated using (public.val_is_developer() and source = 'replay') with check (source = 'replay');
create policy "replays remove" on public.val_reps for delete to authenticated using (public.val_is_developer() and source = 'replay');

-- References: sealed ones can be added but not read, changed or removed through the API.
alter table public.val_references enable row level security;
drop policy if exists "developers read open" on public.val_references;
drop policy if exists "developers add" on public.val_references;
drop policy if exists "developers change open" on public.val_references;
drop policy if exists "developers remove open" on public.val_references;
create policy "developers read open" on public.val_references for select to authenticated using (public.val_is_developer() and not sealed);
create policy "developers add" on public.val_references for insert to authenticated with check (public.val_is_developer());
create policy "developers change open" on public.val_references for update to authenticated using (public.val_is_developer() and not sealed);
create policy "developers remove open" on public.val_references for delete to authenticated using (public.val_is_developer() and not sealed);

-- Final predictions: developers add and read their own predictions; evaluations are read-only.
alter table public.val_final_predictions enable row level security;
alter table public.val_final_evaluations enable row level security;
drop policy if exists "developers" on public.val_final_predictions;
drop policy if exists "developers read" on public.val_final_evaluations;
create policy "developers" on public.val_final_predictions for all to authenticated using (public.val_is_developer()) with check (public.val_is_developer());
create policy "developers read" on public.val_final_evaluations for select to authenticated using (public.val_is_developer());

-- A sealed count per session, so the lab can show "7 readings sealed" without revealing them.
create or replace function public.val_sealed_counts() returns table (session_id text, sealed integer)
language sql stable security definer set search_path = public as $$
  select r.session_id, count(*)::integer from public.val_references r
  where r.sealed and public.val_is_developer() group by r.session_id;
$$;
revoke all on function public.val_sealed_counts() from public;
grant execute on function public.val_sealed_counts() to authenticated;

-- Deletes one participant and everything recorded of them (rows here; the CLI and lab delete their files).
create or replace function public.val_delete_participant(p_project text, p_code text) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.val_is_developer() then raise exception 'not a lab developer'; end if;
  delete from public.val_final_predictions where session_id in (select id from public.val_sessions where project_id = p_project and participant_code = p_code);
  select count(*) into n from public.val_sessions where project_id = p_project and participant_code = p_code;
  delete from public.val_participants where project_id = p_project and code = p_code;   -- cascades to sessions, reps, readings
  return n;
end $$;
revoke all on function public.val_delete_participant(text, text) from public;
grant execute on function public.val_delete_participant(text, text) to authenticated;

-- ── Private storage for pose-point files ─────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('validation', 'validation', false, 52428800)
on conflict (id) do update set public = false;
drop policy if exists "validation developers read" on storage.objects;
drop policy if exists "validation developers add" on storage.objects;
drop policy if exists "validation developers remove" on storage.objects;
create policy "validation developers read" on storage.objects for select to authenticated using (bucket_id = 'validation' and public.val_is_developer());
create policy "validation developers add" on storage.objects for insert to authenticated with check (bucket_id = 'validation' and public.val_is_developer());
create policy "validation developers remove" on storage.objects for delete to authenticated using (bucket_id = 'validation' and public.val_is_developer());

-- ── Make yourself the lab's developer (edit the email, then run this line) ───
-- insert into public.val_developers (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;
