const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 30/11/2026, filming the payment video on a phone (432 px): in French, the
// credits page top bar (back link, currency, language, balance) was wider than
// the screen, so « Solde actuel : 92 crédits » ran off the right edge, wrapped
// on four lines. The bar now wraps, and the balance stays on one line.

const page = fs.readFileSync(path.resolve('src/app/(site)/credits/page.tsx'), 'utf8');
const topBar = page.slice(page.indexOf('{/* Top bar'), page.indexOf('{/* Title */}'));

test('the credits top bar wraps instead of running off a phone screen', () => {
  assert.match(topBar, /<div className="flex flex-wrap items-center justify-between gap-3">/);
  assert.match(topBar, /<div className="flex flex-wrap items-center justify-end gap-2">/);
});

test('the balance stays on one line', () => {
  const balance = topBar.slice(topBar.indexOf('role="status"'));
  assert.match(balance.slice(0, balance.indexOf('>')), /whitespace-nowrap/);
});
