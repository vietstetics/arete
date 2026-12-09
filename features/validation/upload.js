// Sends one lab recording to Supabase (rows + pose-point files) and its video to the laptop. Every step can
// be retried: rows carry ids made on the phone, files are stored under their checksum, so sending twice
// never duplicates anything. Shared by the lab page (browser) and tests (Node).
//
// A package (made by the camera page at the end of the set, finished in the lab):
//   { id, session: {val_sessions columns}, live: [val_reps rows], references, matches, annotations,
//     files: { landmarks?: {sha256, bytes}, trace?: {...}, video?: {sha256, bytes, type, ext} }, sent: {} }
// Blobs (gzip landmarks, gzip trace, video) are passed separately: they live in IndexedDB on the phone.

export const BUCKET = 'validation';
export const LAB_SCHEMA_VERSION = 1;
export const storagePath = (kind, sessionId, sha) => `${kind}/${sessionId}-${sha.slice(0, 16)}.json.gz`;
const SESSION_COLS = ['id', 'project_id', 'participant_code', 'exercise_key', 'variation', 'protocol_item_id', 'condition', 'set_number', 'load', 'load_unit', 'target_reps', 'camera', 'body_orientation', 'lighting', 'reference', 'quantity', 'calibration_method', 'calibration', 'notes', 'device', 'fps_requested', 'fps_effective', 'frames', 'dropped_frames', 'duplicate_frames', 'app_version', 'algorithm_version', 'git_commit', 'recorded_at', 'status', 'failure_reason', 'partition_override', 'schema_version'];
const REP_COLS = ['id', 'session_id', 'source', 'run_key', 'algorithm_version', 'rep_index', 'side', 'classification', 'rejection_reason', 'con_start', 'con_end', 'ecc_start', 'ecc_end', 'mcv', 'pcv', 'rom_m', 'con_dur', 'ecc_dur', 'confidence', 'view_score', 'units'];
const REF_COLS = ['id', 'session_id', 'device', 'quantity', 'ref_index', 'mcv', 'pcv', 'rom_m', 'con_dur', 'con_start', 'con_end', 'note'];
const pick = (o, cols) => Object.fromEntries(cols.filter((c) => o[c] !== undefined).map((c) => [c, o[c]]));

/** The rows the database stores for a package (pure). */
export function packageRows(pkg) {
  const sid = pkg.id;
  return {
    session: pick({ ...pkg.session, id: sid, schema_version: LAB_SCHEMA_VERSION }, SESSION_COLS),
    live: (pkg.live || []).map((r) => pick({ ...r, session_id: sid, source: 'live', run_key: 'live' }, REP_COLS)),
    references: (pkg.references || []).map((r) => pick({ ...r, session_id: sid }, REF_COLS)),
    matches: (pkg.matches || []).map((m) => ({ id: m.id, session_id: sid, reference_id: m.reference_id, rep_id: m.rep_id ?? null, method: m.method || 'auto' })),
    annotations: (pkg.annotations || []).map((a) => ({ id: a.id, session_id: sid, kind: a.kind, rep_id: a.rep_id ?? null, t_start: a.t_start ?? null, t_end: a.t_end ?? null, data: a.data || {}, note: a.note ?? null })),
  };
}

/**
 * Sends what hasn't been sent yet. client: createLabClient(); blobs: { landmarks?, trace?, video? }
 * (Uint8Array/Blob); sendVideo(blob, meta) → { ok, path, sha256 } (the dev server), or null when the laptop
 * isn't reachable (the video stays queued). onStep(name, state) reports progress. Returns the updated
 * `sent` map; the package is complete when every part it has is sent.
 */
export async function uploadPackage(client, pkg, { blobs = {}, sendVideo = null, onStep = () => {} } = {}) {
  const sent = { ...(pkg.sent || {}) };
  const rows = packageRows(pkg);
  const step = async (name, fn) => { if (sent[name]) return; onStep(name, 'start'); await fn(); sent[name] = Date.now(); onStep(name, 'done'); };
  await step('session', () => client.insert('val_sessions', rows.session, { onConflict: 'id', mode: 'merge' }));
  await step('reps', () => client.insert('val_reps', rows.live, { onConflict: 'id', mode: 'ignore' }));
  for (const kind of ['landmarks', 'trace']) {
    const f = pkg.files && pkg.files[kind]; if (!f || !blobs[kind]) continue;
    await step(kind, async () => {
      const path = storagePath(kind, pkg.id, f.sha256);
      await client.upload(BUCKET, path, blobs[kind], 'application/gzip');
      await client.insert('val_assets', { session_id: pkg.id, kind, location: 'storage', path, bytes: f.bytes, sha256: f.sha256, content_type: 'application/gzip', format: f.format || null, received_at: new Date().toISOString() }, { onConflict: 'session_id,kind,location', mode: 'merge' });
    });
  }
  // References: changed freely until sent; sent again whenever the lab edits them (sent.references cleared).
  if (rows.references.length || rows.matches.length || rows.annotations.length) {
    await step('references', async () => {
      // New readings are added; ones already there are updated one by one. A sealed (final-test) reading
      // can't be read or changed, so its update simply matches nothing.
      // (Plain inserts: "insert or skip" needs read access, which sealed readings never give.)
      for (const r of rows.references) {
        try { await client.insert('val_references', r); }
        catch (e) { if (e.status !== 409 && !/duplicate key/i.test(e.message)) throw e; const { id, session_id, ...patch } = r; await client.update('val_references', { id: `eq.${id}` }, patch); }
      }
      await client.remove('val_matches', { session_id: `eq.${pkg.id}` });
      await client.insert('val_matches', rows.matches);
      await client.remove('val_annotations', { session_id: `eq.${pkg.id}` });
      await client.insert('val_annotations', rows.annotations);
    });
  }
  const v = pkg.files && pkg.files.video;
  if (v && blobs.video && sendVideo) {
    await step('video', async () => {
      const r = await sendVideo(blobs.video, { session: pkg.id, sha256: v.sha256, ext: v.ext || 'mp4', bytes: v.bytes });
      if (!r || !r.ok) throw Object.assign(new Error('the laptop is not reachable: the video stays on the phone for now'), { pending: true });
      if (r.sha256 !== v.sha256) throw new Error('the laptop received a different file (checksum mismatch): will send again');
      await client.insert('val_assets', { session_id: pkg.id, kind: 'video', location: 'laptop', path: r.path, bytes: v.bytes, sha256: v.sha256, content_type: v.type || 'video/mp4', received_at: new Date().toISOString() }, { onConflict: 'session_id,kind,location', mode: 'merge' });
    });
  }
  return sent;
}

/** What a package still needs to send. */
export function pendingParts(pkg, blobs = {}) {
  const s = pkg.sent || {}, f = pkg.files || {}, out = [];
  if (!s.session) out.push('session');
  if (!s.reps) out.push('reps');
  for (const k of ['landmarks', 'trace']) if (f[k] && !s[k]) out.push(k);
  if ((pkg.references || []).length && !s.references) out.push('references');
  if (f.video && !s.video) out.push('video');
  return out;
}
