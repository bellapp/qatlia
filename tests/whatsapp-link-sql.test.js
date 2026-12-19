const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { effectivePrivileges, livePolicies, splitStatements, tablesWithRlsEnabled } = require('./helpers/sql-inspect');

// Migration 033 (spec 2026-12-19-whatsapp-connexion §3): an account holds
// several WhatsApp numbers (owner, 19/12), a site account links one with a
// one-time code confirmed in WhatsApp, and a number that already had a bot
// account brings it into the Google account (option C). The SQL was also run
// on PGlite while it was written.

const MIGRATION = 'supabase/migrations/033_whatsapp_link.sql';
const sql = fs.readFileSync(path.resolve(__dirname, '..', MIGRATION), 'utf8');
const statements = splitStatements(sql).map((s) => s.replace(/\s+/g, ' ').trim());
const find = (re) => statements.find((s) => re.test(s));
const CODES = 'public.whatsapp_link_codes';

test('an account may hold several numbers; a link says whether it was confirmed', () => {
  assert.ok(find(/^ALTER TABLE public\.whatsapp_accounts DROP CONSTRAINT IF EXISTS whatsapp_accounts_user_id_key$/i));
  assert.ok(find(/^ALTER TABLE public\.whatsapp_accounts ADD COLUMN IF NOT EXISTS confirmed BOOLEAN NOT NULL DEFAULT false$/i));
});

test('one-time link codes, of an account, for one number', () => {
  const create = find(/^CREATE TABLE IF NOT EXISTS public\.whatsapp_link_codes \(/i);
  assert.ok(create);
  assert.match(create, /\bcode\s+TEXT\s+PRIMARY KEY/i);
  assert.match(create, /\buser_id\s+UUID\s+NOT NULL\s+REFERENCES\s+auth\.users\s*\(\s*id\s*\)\s+ON DELETE CASCADE/i);
  assert.match(create, /\bwa_id\s+TEXT\b/i);
  assert.match(create, /\bexpires_at\s+TIMESTAMPTZ\s+NOT NULL/i);
  assert.match(create, /\bused_at\s+TIMESTAMPTZ\b/i);
});

test('the codes: RLS on, no policy, client roles hold nothing, service_role everything', () => {
  assert.ok(tablesWithRlsEnabled(sql).has(CODES));
  assert.equal(livePolicies(sql).filter((p) => p.table === CODES).length, 0);
  for (const role of ['anon', 'authenticated']) assert.deepEqual(effectivePrivileges(sql, CODES, role), {});
  const service = effectivePrivileges(sql, CODES, 'service_role');
  for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) assert.equal(service[privilege], true);
});

test('link or merge: one definer function, its code locked, for the service role only', () => {
  const fn = find(/^CREATE OR REPLACE FUNCTION public\.whatsapp_link_number\(\s*p_wa_id TEXT,\s*p_code TEXT\s*\)/i);
  assert.ok(fn);
  assert.match(fn, /RETURNS JSONB/i);
  assert.match(fn, /SECURITY DEFINER/i);
  assert.match(fn, /SET search_path = public, pg_temp/i);
  assert.match(fn, /FOR UPDATE/i);
  for (const name of ['CODE_INVALID', 'OTHER_ACCOUNT', "'linked'", "'already'", "'merged'"]) assert.ok(fn.includes(name), name);
  assert.ok(find(/^REVOKE ALL ON FUNCTION public\.whatsapp_link_number\(TEXT, TEXT\) FROM PUBLIC, anon, authenticated$/i));
  assert.ok(find(/^GRANT EXECUTE ON FUNCTION public\.whatsapp_link_number\(TEXT, TEXT\) TO service_role$/i));
});

test('a merge moves every table of the bot account, credits by option C, and blocks it', () => {
  const fn = find(/^CREATE OR REPLACE FUNCTION public\.whatsapp_link_number/i);
  for (const table of [
    'projects', 'credit_transactions', 'image_extractions', 'manual_payments', 'panel_presets', 'scan_groups',
    'plan_lists', 'whatsapp_photo_reads', 'referral_rewards', 'edge_band_prices', 'referrals', 'whatsapp_accounts',
  ]) {
    assert.match(fn, new RegExp(`UPDATE public\\.${table}\\b|public\\.${table}\\b`, 'i'), table);
  }
  // Only what was bought follows (option C, owner 19/12): purchases but refunds
  // and refunded purchases, and the admin's positive adjustments only.
  assert.match(fn, /type = 'purchase' AND COALESCE\(reason, ''\) <> 'refund'/i);
  assert.match(fn, /stripe_payment_id LIKE 'purchase_refund:%'/i);
  assert.match(fn, /type = 'adjustment' AND stripe_payment_id LIKE 'admin:%' AND amount > 0/i);
  assert.match(fn, /LEAST\(/i);
  assert.match(fn, /'whatsapp_merge'/i);
  // The bot account is kept, marked, blocked, its address freed, its sessions and codes ended.
  assert.match(fn, /merged_into/i);
  assert.match(fn, /banned_until = now\(\) \+ interval '100 years'/i);
  assert.doesNotMatch(fn, /'infinity'/i);
  assert.match(fn, /DELETE FROM auth\.sessions WHERE user_id = /i);
  assert.match(fn, /UPDATE auth\.identities/i);
  assert.match(fn, /@merged\.qatlia\.ma/i);
  // Its sheet images stay under its own folder: such an account goes to the advisor.
  assert.match(fn, /storage\.objects/i);
  assert.ok(fn.includes('HAS_SCANS'));
  // Refused when the number's account is not a bot account (a real email, or Google).
  assert.match(fn, /@whatsapp\.qatlia\.ma/i);
  assert.match(fn, /auth\.identities/i);
});

// Final review, 19/12: both owners agree. The number's ✅ only marks the code;
// the signed-in site account confirms, and only then this function links.
test('the number’s ✅ is recorded on the code; the function needs it, and a live owner', () => {
  const create = find(/^CREATE TABLE IF NOT EXISTS public\.whatsapp_link_codes \(/i);
  assert.match(create, /\bnumber_ok_at\s+TIMESTAMPTZ\b/i);
  assert.ok(find(/^ALTER TABLE public\.whatsapp_link_codes ADD COLUMN IF NOT EXISTS number_ok_at TIMESTAMPTZ$/i));
  const fn = find(/^CREATE OR REPLACE FUNCTION public\.whatsapp_link_number/i);
  assert.match(fn, /number_ok_at IS NULL/i);
  assert.match(fn, /\? 'merged_into' OR banned_until > now\(\)/i);
});

test('an account merged away is never found again for a number', () => {
  const fn = find(/^CREATE OR REPLACE FUNCTION public\.whatsapp_existing_user\(p_wa_id TEXT\)/i);
  assert.ok(fn);
  assert.match(fn, /NOT \(COALESCE\(u\.raw_user_meta_data, '\{\}'::jsonb\) \? 'merged_into'\)/i);
});
