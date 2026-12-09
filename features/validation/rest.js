// A small Supabase client for the Validation Lab, shared by the lab page and the CLI (browser and Node 18+).
// It signs in as a lab developer (email + password, the user's own Arete account) and talks to the
// database and storage over HTTPS with that account's token, so Row-Level Security applies to every call:
// no service-role key, ever. Network failures and 5xx answers are retried with backoff.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Signs in with a password. Returns { access_token, refresh_token, expires_at (ms), user: { id, email } }. */
export async function signInPassword({ url, anonKey, email, password }) {
  return token(url, anonKey, 'password', { email, password });
}
export async function refreshSession({ url, anonKey, refresh_token }) {
  return token(url, anonKey, 'refresh_token', { refresh_token });
}
async function token(url, anonKey, grant, body) {
  const r = await fetch(`${url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error_description || d.msg || d.error || `sign-in failed (${r.status})`);
  return { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: { id: d.user?.id, email: d.user?.email } };
}

/**
 * session: { access_token, refresh_token, expires_at }; onSession(s) is told about refreshed tokens.
 * Filters use PostgREST syntax: { exercise_key: 'eq.bb-bench', order: 'created_at.asc' }.
 */
export function createLabClient({ url, anonKey, session, onSession = () => {}, retries = 3 }) {
  let s = session;
  async function auth() {
    if (s && s.refresh_token && s.expires_at && s.expires_at - Date.now() < 60_000) {
      s = await refreshSession({ url, anonKey, refresh_token: s.refresh_token }); onSession(s);
    }
    if (!s || !s.access_token) throw new Error('not signed in to the lab');
    return { apikey: anonKey, Authorization: `Bearer ${s.access_token}` };
  }
  async function call(path, init = {}, { raw = false } = {}) {
    let last;
    for (let i = 0; i <= retries; i++) {
      try {
        const r = await fetch(`${url}${path}`, { ...init, headers: { ...(await auth()), ...(init.headers || {}) } });
        if (r.status >= 500 || r.status === 429) { last = new Error(`${r.status} ${await r.text().catch(() => '')}`); await sleep(400 * 2 ** i); continue; }
        if (!r.ok) { const t = await r.text().catch(() => ''); let m = t; try { const j = JSON.parse(t); m = j.message || j.error || t; } catch {} const e = new Error(`${r.status}: ${m}`); e.status = r.status; throw e; }
        if (raw) return new Uint8Array(await r.arrayBuffer());
        const t = await r.text();
        return t ? JSON.parse(t) : null;
      } catch (e) {
        if (e.status) throw e;                 // a definite answer (4xx): don't retry
        last = e; if (i < retries) await sleep(400 * 2 ** i);
      }
    }
    throw last;
  }
  const qs = (filter = {}) => Object.entries(filter).filter(([, v]) => v != null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return {
    get session() { return s; },
    /** Every matching row (paged 1000 at a time). */
    async select(table, filter = {}, { columns = '*' } = {}) {
      const out = [];
      for (let off = 0; ; off += 1000) {
        const rows = await call(`/rest/v1/${table}?select=${encodeURIComponent(columns)}&${qs({ ...filter, limit: 1000, offset: off })}`);
        out.push(...rows); if (rows.length < 1000) return out;
      }
    },
    /** Insert rows. onConflict + mode 'ignore' (keep what's there) or 'merge' (update it). */
    insert(table, rows, { onConflict = null, mode = null } = {}) {
      const list = Array.isArray(rows) ? rows : [rows];
      if (!list.length) return Promise.resolve(null);
      const prefer = ['return=minimal', mode === 'ignore' ? 'resolution=ignore-duplicates' : mode === 'merge' ? 'resolution=merge-duplicates' : null].filter(Boolean).join(',');
      return call(`/rest/v1/${table}${onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : ''}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: prefer }, body: JSON.stringify(list) });
    },
    update(table, filter, patch) { return call(`/rest/v1/${table}?${qs(filter)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(patch) }); },
    remove(table, filter) { return call(`/rest/v1/${table}?${qs(filter)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } }); },
    rpc(fn, args = {}) { return call(`/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) }); },
    /** Upload bytes to private storage. An object already there with this path is left as it is (paths carry the checksum). */
    async upload(bucket, path, bytes, contentType = 'application/octet-stream') {
      try { await call(`/storage/v1/object/${bucket}/${path}`, { method: 'POST', headers: { 'Content-Type': contentType, 'x-upsert': 'false' }, body: bytes }); return { uploaded: true }; }
      catch (e) { if (e.status === 409 || /exists|Duplicate/i.test(e.message)) return { uploaded: false, existed: true }; throw e; }
    },
    download(bucket, path) { return call(`/storage/v1/object/authenticated/${bucket}/${path}`, {}, { raw: true }); },
    list(bucket, prefix = '') { return call(`/storage/v1/object/list/${bucket}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefix, limit: 1000 }) }); },
    removeObjects(bucket, paths) { return call(`/storage/v1/object/${bucket}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: paths }) }); },
  };
}
