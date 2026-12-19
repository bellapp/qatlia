const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { effectivePrivileges, livePolicies, splitStatements, tablesWithRlsEnabled } = require('./helpers/sql-inspect');

// Migration 032 (spec 2026-12-19-whatsapp-comptes): a QatliA account per
// WhatsApp number, the reads it pays for, and the projects they become. The
// SQL was also run on PGlite while it was written (charge twice → one debit).

const MIGRATION = 'supabase/migrations/032_whatsapp_accounts.sql';
const sql = fs.readFileSync(path.resolve(__dirname, '..', MIGRATION), 'utf8');
const statements = splitStatements(sql).map((s) => s.replace(/\s+/g, ' ').trim());
const TABLE = 'public.whatsapp_accounts';
const find = (re) => statements.find((s) => re.test(s));

test('one account per number, and one number per account', () => {
  const create = find(/^CREATE TABLE IF NOT EXISTS public\.whatsapp_accounts \(/i);
  assert.ok(create);
  assert.match(create, /\bwa_id\s+TEXT\s+PRIMARY KEY\s+REFERENCES\s+public\.whatsapp_contacts\s*\(\s*wa_id\s*\)\s+ON DELETE CASCADE/i);
  assert.match(create, /\buser_id\s+UUID\s+NOT NULL\s+UNIQUE\s+REFERENCES\s+auth\.users\s*\(\s*id\s*\)\s+ON DELETE CASCADE/i);
});

test('a read knows the account that paid for it and the project it became', () => {
  assert.ok(find(/^ALTER TABLE public\.whatsapp_photo_reads ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth\.users\s*\(\s*id\s*\) ON DELETE SET NULL/i));
  assert.ok(find(/^ALTER TABLE public\.whatsapp_photo_reads ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES public\.projects\s*\(\s*id\s*\) ON DELETE SET NULL/i));
});

test('a number is no longer limited to one read', () => {
  assert.ok(find(/^DROP INDEX IF EXISTS public\.whatsapp_photo_reads_one_per_number$/i));
});

test('RLS on, no policy, client roles hold nothing, service_role everything', () => {
  assert.ok(tablesWithRlsEnabled(sql).has(TABLE));
  assert.equal(livePolicies(sql).filter((p) => p.table === TABLE).length, 0);
  for (const role of ['anon', 'authenticated']) assert.deepEqual(effectivePrivileges(sql, TABLE, role), {});
  const service = effectivePrivileges(sql, TABLE, 'service_role');
  for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) assert.equal(service[privilege], true);
});

test('the charge is idempotent per read, under the profile lock', () => {
  const fn = find(/^CREATE OR REPLACE FUNCTION public\.whatsapp_charge_read\(/i);
  assert.ok(fn);
  assert.match(fn, /SECURITY DEFINER/i);
  assert.match(fn, /SET search_path = public, pg_temp/i);
  assert.match(fn, /FOR UPDATE/i);
  assert.match(fn, /'whatsapp:' \|\| p_read_id/i);
  assert.match(fn, /INSUFFICIENT_CREDITS/);
  assert.match(fn, /'Fiche lue sur WhatsApp'/);
});

test('the existing account of a number: its bot email, or a sign-up from one of its links', () => {
  const fn = find(/^CREATE OR REPLACE FUNCTION public\.whatsapp_existing_user\(/i);
  assert.ok(fn);
  assert.match(fn, /SECURITY DEFINER/i);
  assert.match(fn, /@whatsapp\.qatlia\.ma/);
  assert.match(fn, /whatsapp_code/);
});

test('both functions run for the service role only', () => {
  for (const signature of ['whatsapp_charge_read(UUID, UUID)', 'whatsapp_existing_user(TEXT)']) {
    const name = signature.replace(/[()]/g, (c) => `\\${c}`);
    assert.ok(find(new RegExp(`^REVOKE ALL ON FUNCTION public\\.${name} FROM PUBLIC, anon, authenticated$`, 'i')), signature);
    assert.ok(find(new RegExp(`^GRANT EXECUTE ON FUNCTION public\\.${name} TO service_role$`, 'i')), signature);
  }
});

test('no table, credit function or other index is dropped', () => {
  assert.ok(!/\bDROP\s+(TABLE|COLUMN|FUNCTION)\b/i.test(sql));
  const drops = sql.match(/\bDROP\s+INDEX\b[^;]*/gi) ?? [];
  assert.equal(drops.length, 1);
  for (const name of ['CREATE OR REPLACE FUNCTION public.add_credits', 'CREATE OR REPLACE FUNCTION public.consume_credit']) {
    assert.ok(!sql.includes(name));
  }
});
