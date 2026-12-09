const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { effectivePrivileges, livePolicies, splitStatements, tablesWithRlsEnabled } = require('./helpers/sql-inspect');

// Migration 030 backs the owner alerts (src/lib/alerts/owner-alert.ts): one row
// per kind of alert, with the time it last went, so every server instance
// holds the same alert back for 6 hours. Service role only.

const MIGRATION = 'supabase/migrations/030_owner_alerts.sql';
const sql = fs.readFileSync(path.resolve(__dirname, '..', MIGRATION), 'utf8');
const statements = splitStatements(sql).map((s) => s.replace(/\s+/g, ' ').trim());
const TABLE = 'public.owner_alerts';

test('the table is created idempotently: the kind as key, the time of the last alert', () => {
  const create = statements.find((s) => s.toLowerCase().startsWith(`create table if not exists ${TABLE} (`));
  assert.ok(create, 'CREATE TABLE IF NOT EXISTS public.owner_alerts');
  assert.match(create, /\bkind\s+TEXT\s+PRIMARY KEY\b/i);
  assert.match(create, /\blast_at\s+TIMESTAMPTZ\s+NOT NULL\b/i);
});

test('RLS on, no policy, client roles hold nothing, service_role everything', () => {
  assert.ok(tablesWithRlsEnabled(sql).has(TABLE));
  assert.equal(livePolicies(sql).filter((p) => p.table === TABLE).length, 0);
  for (const role of ['anon', 'authenticated']) assert.deepEqual(effectivePrivileges(sql, TABLE, role), {});
  const service = effectivePrivileges(sql, TABLE, 'service_role');
  for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) assert.equal(service[privilege], true);
});

test('additive only', () => {
  assert.ok(!/\bDROP\s+(TABLE|COLUMN|FUNCTION|INDEX)\b/i.test(sql));
});
