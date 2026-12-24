'use strict';
// Memanggil fungsi public.kasir_* seperti Data API Supabase (PostgREST): sebagai peran "anon",
// dengan argumen bernama. Hanya untuk pengujian lokal.
const { Pool } = require('pg');

const DATABASE_URL = process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:54329/kasir_test';

function createPool(url = DATABASE_URL) {
  return new Pool({ connectionString: url, max: 4 });
}

const signatures = new Map();
async function argTypes(pool, fn) {
  if (signatures.has(fn)) return signatures.get(fn);
  const { rows } = await pool.query(`
    select p.proargnames as names, p.provolatile as vol, array(select format_type(t, null) from unnest(p.proargtypes) t) as types
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = $1`, [fn]);
  if (!rows.length || !/^kasir_[a-z_]+$/.test(fn)) return null;
  const map = new Map((rows[0].names || []).map((n, i) => [n, rows[0].types[i]]));
  // seperti PostgREST: fungsi STABLE/IMMUTABLE dijalankan dalam transaksi baca-saja
  map.readOnly = rows[0].vol !== 'v';
  signatures.set(fn, map);
  return map;
}

class RpcError extends Error {
  constructor(status, body) {
    super(body.message);
    this.status = status;
    this.body = body;
  }
}

async function rpc(pool, fn, args = {}, { now } = {}) {
  const types = await argTypes(pool, fn);
  if (!types) throw new RpcError(404, { code: 'PGRST202', message: `Could not find the function public.${fn}`, details: null, hint: null });
  const params = [];
  const parts = [];
  for (const [k, v] of Object.entries(args)) {
    if (!types.has(k)) throw new RpcError(404, { code: 'PGRST202', message: `Could not find the function public.${fn}(${Object.keys(args).join(', ')})`, details: null, hint: null });
    const type = types.get(k);
    params.push(v === null || v === undefined ? null : type === 'jsonb' || type === 'json' ? JSON.stringify(v) : String(v));
    parts.push(`${k} => $${params.length}::${type}`);
  }
  const client = await pool.connect();
  try {
    await client.query(types.readOnly ? 'begin read only' : 'begin');
    await client.query('set local role anon');
    if (now) await client.query(`select set_config('kasir.test_now', $1, true)`, [now]);
    const { rows } = await client.query(`select public.${fn}(${parts.join(', ')}) as r`, params);
    await client.query('commit');
    return rows[0].r;
  } catch (e) {
    await client.query('rollback').catch(() => {});
    if (e instanceof RpcError) throw e;
    throw new RpcError(400, { code: e.code, message: e.message, details: e.detail || null, hint: e.hint || null });
  } finally {
    client.release();
  }
}

module.exports = { createPool, rpc, RpcError, DATABASE_URL };
