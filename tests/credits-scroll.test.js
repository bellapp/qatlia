const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// « Payer par virement » under a pack opened the order and its payment steps
// above the packs, out of sight on a phone: the buyer saw nothing happen
// (owner's test, 14/12/2026). The page now comes up to the order, and to an
// error shown at the top.

const ROOT = path.resolve(__dirname, '..');
const page = fs.readFileSync(path.join(ROOT, 'src/app/(site)/credits/page.tsx'), 'utf8');

test('the manual order is brought into view when it opens', () => {
  assert.match(page, /<div ref=\{manualOrderRef\} tabIndex=\{-1\} role="dialog"/);
  assert.match(page, /if \(shownOrderNumber\) bringIntoView\(manualOrderRef\.current\);\s*\}, \[shownOrderNumber\]\);/);
});

test('a payment error is brought into view too', () => {
  assert.match(page, /<p ref=\{checkoutErrorRef\} tabIndex=\{-1\} role="alert"/);
  assert.match(page, /if \(checkoutError && !shownOrderNumber\) bringIntoView\(checkoutErrorRef\.current\);/);
});

test('the scroll respects reduced motion and moves the focus', () => {
  const helper = page.slice(page.indexOf('function bringIntoView'), page.indexOf('export default function CreditsPage'));
  assert.match(helper, /prefers-reduced-motion: reduce/);
  assert.match(helper, /scrollIntoView\(\{ behavior: reduce \? 'auto' : 'smooth', block: 'start' \}\)/);
  assert.match(helper, /focus\(\{ preventScroll: true \}\)/);
});
