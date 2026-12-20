const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule, restoreStubs } = require('./helpers/stub-module');
const { CASES, snapshot, request } = require('./fixtures/cut-plan-pdf-golden-cases');
const BEFORE = require('./fixtures/cut-plan-pdf-golden-before.json');

// The site's PDF must not change when its drawing moved out of the route into
// src/lib/exports/cut-plan-pdf.ts for the WhatsApp bot (spec
// 2026-12-20-whatsapp-pdf, final review): every text run, rectangle and line,
// and the file name, as the route printed them before (commit 876b7c1,
// fixtures/make-cut-plan-pdf-golden-before.js).

test.afterEach(restoreStubs);

for (const c of CASES) {
  test(`the site's PDF is the one printed before the move: ${c.name}`, async () => {
    stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => c.business });
    const { POST } = loadTsModule('src/app/api/export-pdf/route.ts');
    const now = await snapshot(await POST(request(c.body)));
    const before = BEFORE[c.name];
    assert.ok(before, `no recording for ${c.name}`);
    assert.equal(now.status, before.status);
    assert.equal(now.disposition, before.disposition);
    assert.deepEqual(now.text, before.text);
    assert.deepEqual(now.rects, before.rects);
    assert.deepEqual(now.lines, before.lines);
  });
}
