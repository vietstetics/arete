// Lab database actions shared by the lab page and tests: setting up the project, adding participants (with
// recorded consent), deleting a participant's data, and reading everything the dashboard shows.

import { defaultProject, protocolItems, upgradeConfig, PROJECT_ID } from './protocol.js';
import { BUCKET } from './upload.js';

/** Creates (or updates) the project, its exercises and protocol lines. Safe to run again: config edits are kept. */
export async function setupProject(client, project = defaultProject()) {
  const existing = (await client.select('val_projects', { id: `eq.${project.id}` }))[0];
  // A project saved under an older plan moves to the current exercises and plan (edited targets are kept).
  const stored = existing ? { ...project, ...existing.config } : project;
  const config = upgradeConfig(stored);
  const upgraded = config !== stored;
  await client.insert('val_projects', { id: project.id, name: config.name, config }, { onConflict: 'id', mode: existing && !upgraded ? 'ignore' : 'merge' });
  await client.insert('val_exercises', config.exercises.map((x, i) => ({ project_id: project.id, key: x.key, name: x.name, camera_page: x.cameraPage, camera_ex: x.cameraEx, method: x.method, quantity: x.quantity, week: x.week, active: x.active !== false, position: i })), { onConflict: 'project_id,key', mode: 'merge' });
  // Exercises no longer in the plan stay (recorded sets point at them) but are switched off.
  const keys = config.exercises.map((x) => x.key);
  await client.update('val_exercises', { project_id: `eq.${project.id}`, key: `not.in.(${keys.join(',')})` }, { active: false });
  await client.remove('val_protocol_items', { project_id: `eq.${project.id}` });
  await client.insert('val_protocol_items', protocolItems(config).map((it) => ({ id: it.id.slice(0, 120), project_id: project.id, week: it.week, participant_code: it.participant, exercise_key: it.exercise, condition: it.condition, rep_target: it.reps, position: it.position })), { onConflict: 'id', mode: 'merge' });
  return config;
}

/** Saves the edited project config (targets, rep counts, exercises) and refreshes exercises and protocol lines. */
export async function saveProjectConfig(client, config) {
  await client.update('val_projects', { id: `eq.${config.id}` }, { config, name: config.name, updated_at: new Date().toISOString() });
  return setupProject(client, config);
}

/** Adds a participant. consent: { at, version } is required: no consent, no participant. */
export async function addParticipant(client, { code, partition, weekJoined, heightCm = null, retentionUntil = null, notes = null, consent }, projectId = PROJECT_ID) {
  if (!/^P\d{2,3}$/.test(code)) throw new Error('Participant codes are P followed by 2–3 digits (no names)');
  if (!consent || !consent.at || !consent.version) throw new Error('Record the participant’s recording consent first');
  await client.insert('val_participants', { project_id: projectId, code, partition, week_joined: weekJoined, height_cm: heightCm, retention_until: retentionUntil, notes, consent_at: consent.at, consent_version: consent.version }, { onConflict: 'project_id,code', mode: 'merge' });
}

/** Deletes a participant: their pose files in storage, then every row (sessions, reps, readings…). Videos on the laptop are listed to delete there. */
export async function deleteParticipant(client, code, projectId = PROJECT_ID) {
  const sessions = await client.select('val_sessions', { project_id: `eq.${projectId}`, participant_code: `eq.${code}` });
  const ids = sessions.map((s) => s.id);
  const assets = ids.length ? await client.select('val_assets', { session_id: `in.(${ids.join(',')})` }) : [];
  const stored = assets.filter((a) => a.location === 'storage').map((a) => a.path);
  if (stored.length) await client.removeObjects(BUCKET, stored);
  const n = await client.rpc('val_delete_participant', { p_project: projectId, p_code: code });
  return { sessions: n, laptopVideos: assets.filter((a) => a.location === 'laptop').map((a) => a.path) };
}

/** Everything the dashboard reads (open readings only: sealed final-test readings are never returned). */
export async function loadLab(client, projectId = PROJECT_ID) {
  const [project] = await client.select('val_projects', { id: `eq.${projectId}` });
  const f = { project_id: `eq.${projectId}` };
  const [participants, exercises, sessions] = await Promise.all([client.select('val_participants', f), client.select('val_exercises', f), client.select('val_sessions', { ...f, order: 'created_at.desc' })]);
  const [reps, references, matches, annotations, assets, sealed, runs, parts] = await Promise.all([
    client.select('val_reps', { source: 'eq.live' }), client.select('val_references'), client.select('val_matches'), client.select('val_annotations'), client.select('val_assets'),
    client.rpc('val_sealed_counts'), client.select('val_benchmark_runs', { order: 'created_at.asc' }), client.rpc('val_session_partitions'),
  ]);
  const partitions = Object.fromEntries(parts.map((x) => [x.session_id, x.partition]));
  return { project, participants, exercises, sessions, reps, references, matches, annotations, assets, sealed, runs, partitions };
}
