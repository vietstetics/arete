// A local stand-in for the parts of Supabase the Validation Lab uses, for tests only: password sign-in,
// PostgREST tables and RPCs, and private storage. Underneath it runs supabase/validation.sql on a real
// Postgres (PGlite, in memory), with Row-Level Security applied as the signed-in user exactly as Supabase
// does, so tests exercise the real rules. Never used against real data.
//
//   const fake = await startFakeSupabase({ users: [{ email, password, developer: true }] });
//   fake.url, fake.anonKey … await fake.close();
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

const STUBS = `
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated;
  grant execute on function auth.uid() to authenticated;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid, size bigint, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  grant usage on schema storage to authenticated;
  grant select, insert, delete on storage.objects to authenticated;
  grant usage on schema public to authenticated;
  alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
`;
const IDENT = /^[a-z_][a-z0-9_]*$/;

export async function startFakeSupabase({ users = [], sqlFile = new URL('../../supabase/validation.sql', import.meta.url) } = {}) {
  const db = new PGlite();
  await db.exec(STUBS);
  await db.exec(await readFile(sqlFile, 'utf8'));
  const accounts = new Map(), tokens = new Map(), blobs = new Map();
  for (const u of users) {
    const id = u.id || randomUUID();
    accounts.set(u.email.toLowerCase(), { id, password: u.password, email: u.email });
    await db.query('insert into auth.users (id, email) values ($1, $2)', [id, u.email]);
    if (u.developer) await db.query('insert into public.val_developers (user_id) values ($1)', [id]);
  }
  const colTypes = new Map();
  for (const r of (await db.query(`select table_name, column_name, data_type from information_schema.columns where table_schema = 'public'`)).rows) colTypes.set(`${r.table_name}.${r.column_name}`, r.data_type);

  // One request at a time (PGlite has one connection); each runs as its user inside a transaction.
  let chain = Promise.resolve();
  const asUser = (uid, fn) => { const p = chain.then(() => db.transaction(async (tx) => { await tx.exec(`set local role authenticated`); await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || '']); return fn(tx); })); chain = p.catch(() => {}); return p; };

  const filterSql = (params, args) => {
    const where = [];
    for (const [k, v] of params) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(k)) continue;
      if (!IDENT.test(k)) throw new Error(`bad column ${k}`);
      const m = /^(not\.)?(eq|neq|gt|gte|lt|lte|is|in)\.(.*)$/s.exec(v); if (!m) throw new Error(`bad filter ${k}=${v}`);
      const [, not, op, val] = m;
      if (not && op === 'in') { const list = val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); where.push(`not (${k}::text = any($${args.push(list)}))`); continue; }
      if (not) throw new Error(`unsupported filter ${k}=${v}`);
      if (op === 'is') { where.push(`${k} is ${val === 'null' ? 'null' : val === 'true' ? 'true' : 'false'}`); continue; }
      if (op === 'in') { const list = val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); where.push(`${k}::text = any($${args.push(list)})`); continue; }
      where.push(`${k}::text ${{ eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' }[op]} $${args.push(val)}`);
    }
    return where.length ? ` where ${where.join(' and ')}` : '';
  };
  const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }); res.end(body == null ? '' : type === 'application/json' ? JSON.stringify(body) : body); };
  const body = (req) => new Promise((ok) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); });

  const server = createServer(async (req, res) => {
    try {
      if (req.method === 'OPTIONS') return send(res, 204, null);
      const url = new URL(req.url, 'http://x'), path = url.pathname;
      if (path === '/auth/v1/token') {
        const b = JSON.parse((await body(req)).toString() || '{}');
        let acc = null;
        if (url.searchParams.get('grant_type') === 'password') { acc = accounts.get(String(b.email || '').toLowerCase()); if (!acc || acc.password !== b.password) return send(res, 400, { error_description: 'Invalid login credentials' }); }
        else { const id = tokens.get(`r:${b.refresh_token}`); acc = [...accounts.values()].find((a) => a.id === id); if (!acc) return send(res, 400, { error_description: 'Invalid refresh token' }); }
        const at = randomUUID(), rt = randomUUID(); tokens.set(`a:${at}`, acc.id); tokens.set(`r:${rt}`, acc.id);
        return send(res, 200, { access_token: at, refresh_token: rt, expires_in: 3600, user: { id: acc.id, email: acc.email } });
      }
      const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
      const uid = tokens.get(`a:${tok}`) || null;
      if (!uid) return send(res, 401, { message: 'JWT invalid' });
      if (path.startsWith('/rest/v1/rpc/')) {
        const fn = path.slice('/rest/v1/rpc/'.length); if (!IDENT.test(fn)) return send(res, 400, { message: 'bad function' });
        const a = JSON.parse((await body(req)).toString() || '{}'); const keys = Object.keys(a).filter((k) => IDENT.test(k));
        const r = await asUser(uid, (tx) => tx.query(`select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, keys.map((k) => a[k])));
        const rows = r.rows; const single = rows.length === 1 && Object.keys(rows[0]).length === 1 && Object.keys(rows[0])[0] === fn;
        return send(res, 200, single ? rows[0][fn] : rows);
      }
      if (path.startsWith('/rest/v1/')) {
        const table = path.slice('/rest/v1/'.length); if (!IDENT.test(table)) return send(res, 400, { message: 'bad table' });
        const params = [...url.searchParams.entries()], args = [];
        if (req.method === 'GET') {
          let q = `select * from public.${table}${filterSql(params, args)}`;
          const order = url.searchParams.get('order');
          if (order) q += ' order by ' + order.split(',').map((o) => { const [c, d] = o.split('.'); if (!IDENT.test(c)) throw new Error('bad order'); return `${c} ${d === 'desc' ? 'desc' : 'asc'}`; }).join(', ');
          if (url.searchParams.get('limit')) q += ` limit ${+url.searchParams.get('limit')}`;
          if (url.searchParams.get('offset')) q += ` offset ${+url.searchParams.get('offset')}`;
          const r = await asUser(uid, (tx) => tx.query(q, args));
          return send(res, 200, r.rows);
        }
        if (req.method === 'POST') {
          const rows = JSON.parse((await body(req)).toString()); const list = Array.isArray(rows) ? rows : [rows];
          const cols = [...new Set(list.flatMap((r) => Object.keys(r)))].filter((c) => IDENT.test(c));
          const prefer = req.headers.prefer || '', conflict = url.searchParams.get('on_conflict');
          const vals = []; const tuples = list.map((r) => `(${cols.map((c) => { if (!(c in r)) return 'default'; const v = r[c]; vals.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v); return `$${vals.length}`; }).join(', ')})`);
          let q = `insert into public.${table} (${cols.join(', ')}) values ${tuples.join(', ')}`;
          if (/ignore-duplicates/.test(prefer)) q += ` on conflict ${conflict ? `(${conflict})` : ''} do nothing`;
          else if (/merge-duplicates/.test(prefer)) { const keys = (conflict || '').split(',').filter(Boolean); q += ` on conflict (${keys.join(', ')}) do update set ${cols.filter((c) => !keys.includes(c)).map((c) => `${c} = excluded.${c}`).join(', ')}`; }
          await asUser(uid, (tx) => tx.query(q, vals));
          return send(res, 201, null);
        }
        if (req.method === 'PATCH') {
          const patch = JSON.parse((await body(req)).toString()); const cols = Object.keys(patch).filter((c) => IDENT.test(c));
          const sets = cols.map((c) => { const v = patch[c]; args.push(v !== null && typeof v === 'object' ? JSON.stringify(v) : v); return `${c} = $${args.length}`; });
          await asUser(uid, (tx) => tx.query(`update public.${table} set ${sets.join(', ')}${filterSql(params, args)}`, args));
          return send(res, 204, null);
        }
        if (req.method === 'DELETE') { await asUser(uid, (tx) => tx.query(`delete from public.${table}${filterSql(params, args)}`, args)); return send(res, 204, null); }
      }
      if (path.startsWith('/storage/v1/object/')) {
        const rest = path.slice('/storage/v1/object/'.length);
        if (rest.startsWith('list/')) {
          const bucket = rest.slice(5); const b = JSON.parse((await body(req)).toString() || '{}');
          const r = await asUser(uid, (tx) => tx.query(`select name, size from storage.objects where bucket_id = $1 and name like $2 order by name`, [bucket, `${b.prefix || ''}%`]));
          return send(res, 200, r.rows.map((x) => ({ name: x.name.slice((b.prefix || '').length).replace(/^\//, ''), metadata: { size: Number(x.size) } })));
        }
        if (rest.startsWith('authenticated/')) {
          const [bucket, ...p] = rest.slice('authenticated/'.length).split('/'); const name = decodeURIComponent(p.join('/'));
          const r = await asUser(uid, (tx) => tx.query(`select 1 from storage.objects where bucket_id = $1 and name = $2`, [bucket, name]));
          if (!r.rows.length) return send(res, 404, { message: 'Object not found' });
          return send(res, 200, blobs.get(`${bucket}/${name}`), 'application/octet-stream');
        }
        const [bucket, ...p] = rest.split('/'); const name = decodeURIComponent(p.join('/'));
        if (req.method === 'POST') {
          const bytes = await body(req);
          const exists = (await asUser(uid, (tx) => tx.query(`select 1 from storage.objects where bucket_id = $1 and name = $2`, [bucket, name]))).rows.length;
          if (exists) return send(res, 409, { message: 'The resource already exists', error: 'Duplicate' });
          await asUser(uid, (tx) => tx.query(`insert into storage.objects (bucket_id, name, owner, size) values ($1, $2, $3, $4)`, [bucket, name, uid, bytes.length]));
          blobs.set(`${bucket}/${name}`, bytes);
          return send(res, 200, { Key: `${bucket}/${name}` });
        }
        if (req.method === 'DELETE') {
          const b = JSON.parse((await body(req)).toString() || '{}');
          const r = await asUser(uid, (tx) => tx.query(`delete from storage.objects where bucket_id = $1 and name = any($2) returning name`, [bucket, b.prefixes || []]));
          for (const x of r.rows) blobs.delete(`${bucket}/${x.name}`);
          return send(res, 200, r.rows);
        }
      }
      return send(res, 404, { message: 'not found' });
    } catch (e) {
      return send(res, e.code === '23505' ? 409 : 400, { code: e.code, message: e.message });
    }
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, anonKey: 'fake-anon-key', db, blobs, close: async () => { await new Promise((ok) => server.close(ok)); await db.close(); } };
}
