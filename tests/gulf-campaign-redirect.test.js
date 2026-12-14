const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// The Gulf boost's Facebook post links to /ar (Morocco's page), and a post's
// link cannot be edited: its visitors are sent to /ar-sa, standard Arabic,
// with the campaign tags (owner, 2026-12-14).

test('a Gulf campaign on /ar goes to /ar-sa, temporarily; /ar alone stays', async () => {
  const config = (await import(pathToFileURL(path.resolve(__dirname, '..', 'next.config.mjs')).href)).default;
  const rule = (await config.redirects()).find((r) => r.source === '/ar');
  assert.ok(rule);
  assert.equal(rule.destination, '/ar-sa');
  assert.equal(rule.permanent, false);
  assert.deepEqual(rule.has, [{ type: 'query', key: 'utm_campaign', value: '.*golfe.*' }]);
  const pattern = new RegExp(`^${rule.has[0].value}$`);
  assert.ok(pattern.test('boost1-golfe'));
  assert.ok(!pattern.test('boost1-maroc'));
});
