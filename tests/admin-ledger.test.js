const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// How the back office reads credit_transactions (plan 2026-11-12, Task 2).
// Optimization refunds are stored with type 'purchase' — they must never be
// counted as a purchase or as revenue.

const { classifyLedgerEntry, isPaymentKind, summarizeLedger, LEDGER_KEY_PREFIXES } = loadTsModule('src/lib/admin/ledger.ts');

const row = (over) => ({
  id: 'x',
  type: 'usage',
  amount: -1,
  balance_after: 0,
  description: null,
  reason: null,
  stripe_payment_id: null,
  created_at: '2026-11-01T10:00:00Z',
  ...over,
});

test('LEDGER_KEY_PREFIXES matches the keys the payment paths write', () => {
  assert.deepEqual(LEDGER_KEY_PREFIXES, {
    manual: 'manual:',
    creem: 'creem:',
    stripe: 'cs:',
    refund: 'optimize_refund_',
    admin: 'admin:',
    referral: 'referral:',
    welcome: 'welcome:',
    purchaseRefund: 'purchase_refund:',
    referralReversal: 'referral_reversal:',
    welcomeReversal: 'welcome_reversal:',
    // The merge of a WhatsApp account (migration 033, key 'merge:' || its id).
    merge: 'merge:',
  });
});

test('parrainage : les clés de bonus et de remboursement ne sont jamais des paiements', () => {
  const cases = [
    [{ type: 'bonus', amount: 8, reason: 'referral', stripe_payment_id: 'referral:creem:ord1' }, 'referral_bonus'],
    [{ type: 'bonus', amount: 8, reason: 'welcome', stripe_payment_id: 'welcome:cs:sess1' }, 'welcome_bonus'],
    [{ type: 'reversal', amount: -80, reason: 'purchase_refund', stripe_payment_id: 'purchase_refund:manual:p1' }, 'purchase_refund'],
    [{ type: 'reversal', amount: -3, reason: 'referral_reversal', stripe_payment_id: 'referral_reversal:manual:p1' }, 'bonus_reversal'],
    [{ type: 'reversal', amount: -8, reason: 'welcome_reversal', stripe_payment_id: 'welcome_reversal:manual:p1' }, 'bonus_reversal'],
  ];
  for (const [fields, kind] of cases) {
    const entry = row(fields);
    assert.equal(classifyLedgerEntry(entry), kind, fields.stripe_payment_id);
    assert.equal(isPaymentKind(classifyLedgerEntry(entry)), false, fields.stripe_payment_id);
  }
});

test('summarizeLedger : bonus et achat remboursé ne sont ni des achats ni des crédits consommés', () => {
  const rows = [
    row({ type: 'purchase', amount: 80, reason: 'standard', stripe_payment_id: 'manual:p1', created_at: '2026-11-01T10:00:00Z' }),
    row({ type: 'bonus', amount: 8, reason: 'welcome', stripe_payment_id: 'welcome:manual:p1', created_at: '2026-11-01T10:00:00Z' }),
    row({ type: 'bonus', amount: 20, reason: 'referral', stripe_payment_id: 'referral:cs:x', created_at: '2026-11-02T10:00:00Z' }),
    row({ type: 'reversal', amount: -80, reason: 'purchase_refund', stripe_payment_id: 'purchase_refund:manual:p1', created_at: '2026-11-03T10:00:00Z' }),
    row({ type: 'reversal', amount: -8, reason: 'welcome_reversal', stripe_payment_id: 'welcome_reversal:manual:p1', created_at: '2026-11-03T10:00:00Z' }),
  ];
  const summary = summarizeLedger(rows, 40);
  assert.equal(summary.purchaseCount, 1);
  assert.equal(summary.creditsPurchased, 80);
  assert.equal(summary.creditsUsed, 0);
  assert.equal(summary.creditsReferral, 20);
  assert.equal(summary.creditsPurchaseRefunded, 80);
  // Balance 40 = ledger 20 + the sign-up grant.
  assert.equal(summary.freeCredits, 20);
});

// Migration 033 : les crédits achetés d'un compte WhatsApp réuni dans celui-ci
// (option C) ne sont ni un paiement ni un geste de l'admin.
test('réunion WhatsApp : sa propre ligne, jamais un ajustement admin ni un paiement', () => {
  const entry = { type: 'adjustment', amount: 30, reason: 'whatsapp_merge', stripe_payment_id: 'merge:7975efcd-bf63-4162-960a-287dfaa0dff5' };
  assert.equal(classifyLedgerEntry(entry), 'whatsapp_merge');
  assert.equal(isPaymentKind('whatsapp_merge'), false);
  assert.equal(LEDGER_KEY_PREFIXES.merge, 'merge:');
  const { KIND_LABELS } = loadTsModule('src/lib/admin/format.ts');
  assert.equal(KIND_LABELS.whatsapp_merge, 'Repris du compte WhatsApp');
});

test("classifyLedgerEntry suit l'ordre des règles", () => {
  assert.equal(classifyLedgerEntry(row({ type: 'purchase', amount: 80, reason: 'standard', stripe_payment_id: 'manual:abc' })), 'manual_payment');
  assert.equal(classifyLedgerEntry(row({ type: 'purchase', amount: 30, reason: 'starter', stripe_payment_id: 'creem:tran_1' })), 'card_creem');
  assert.equal(classifyLedgerEntry(row({ type: 'purchase', amount: 30, reason: 'starter', stripe_payment_id: 'cs:cs_1' })), 'card_stripe');
  assert.equal(classifyLedgerEntry(row({ type: 'purchase', amount: 1, reason: 'refund', stripe_payment_id: 'optimize_refund_1_ab' })), 'refund');
  assert.equal(classifyLedgerEntry(row({ type: 'purchase', amount: 1, reason: 'refund', stripe_payment_id: null })), 'refund');
  assert.equal(classifyLedgerEntry(row({ type: 'adjustment', amount: 10, reason: 'admin_adjustment', stripe_payment_id: 'admin:r1' })), 'admin_adjustment');
  assert.equal(classifyLedgerEntry(row({ reason: 'vision' })), 'scan');
  assert.equal(classifyLedgerEntry(row({ reason: 'optimize' })), 'optimization');
  assert.equal(classifyLedgerEntry(row({ type: null, reason: null })), 'other');
});

test("summarizeLedger : un remboursement n'est ni un achat ni un revenu", () => {
  const s = summarizeLedger(
    [
      row({ type: 'purchase', amount: 80, stripe_payment_id: 'manual:a', created_at: '2026-11-02T10:00:00Z' }),
      row({ type: 'purchase', amount: 1, reason: 'refund', stripe_payment_id: 'optimize_refund_1' }),
      row({ reason: 'vision' }),
      row({ reason: 'vision' }),
      row({ reason: 'optimize' }),
    ],
    98
  );
  assert.deepEqual(
    [s.purchaseCount, s.creditsPurchased, s.creditsRefunded, s.scans, s.optimizations, s.creditsUsed, s.freeCredits],
    [1, 80, 1, 2, 1, 3, 20]
  );
  assert.equal(s.firstPurchaseAt, '2026-11-02T10:00:00Z');
  assert.equal(s.lastPurchaseAt, '2026-11-02T10:00:00Z');
  assert.equal(s.lastEntryAt, '2026-11-02T10:00:00Z');
});

test('summarizeLedger : premier et dernier achat, quel que soit l’ordre des lignes', () => {
  const s = summarizeLedger(
    [
      row({ type: 'purchase', amount: 30, stripe_payment_id: 'creem:b', created_at: '2026-11-05T10:00:00Z' }),
      row({ type: 'purchase', amount: 30, stripe_payment_id: 'cs:a', created_at: '2026-10-05T10:00:00Z' }),
    ],
    80
  );
  assert.deepEqual([s.purchaseCount, s.firstPurchaseAt, s.lastPurchaseAt], [2, '2026-10-05T10:00:00Z', '2026-11-05T10:00:00Z']);
});

test('summarizeLedger : ajustements admin comptés à part', () => {
  const s = summarizeLedger([row({ type: 'adjustment', amount: -5, stripe_payment_id: 'admin:r' }), row({ type: 'adjustment', amount: 10, stripe_payment_id: 'admin:s' })], 25);
  assert.deepEqual([s.creditsAdjusted, s.creditsUsed, s.purchaseCount], [5, 0, 0]);
});

test('summarizeLedger : aucun mouvement donne des zéros et des dates nulles', () => {
  const s = summarizeLedger([], 20);
  assert.deepEqual([s.purchaseCount, s.creditsUsed, s.lastEntryAt, s.firstPurchaseAt, s.freeCredits], [0, 0, null, null, 20]);
});

test('summarizeLedger : solde inconnu donne des crédits offerts inconnus', () => {
  assert.equal(summarizeLedger([row({ reason: 'vision' })], null).freeCredits, null);
});

test('summarizeLedger : un montant non numérique est ignoré, pas propagé en NaN', () => {
  const s = summarizeLedger([row({ reason: 'vision', amount: 'abc' }), row({ reason: 'vision', amount: '-1' })], 10);
  assert.equal(s.scans, 2);
  assert.equal(s.creditsUsed, 1);
  assert.ok(Number.isFinite(s.freeCredits));
});
