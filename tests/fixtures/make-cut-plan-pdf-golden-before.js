// Writes cut-plan-pdf-golden-before.json: what POST /api/export-pdf printed for
// each case of cut-plan-pdf-golden-cases.js before its drawing moved to
// src/lib/exports/cut-plan-pdf.ts (20/12/2026). Run once, on the route of that
// moment, extracted from git:
//   git show 876b7c1:src/app/api/export-pdf/route.ts > <scratch>/old-route.ts
//   node <path to this file> <scratch>/old-route.ts
// Never re-run on today's route, it would record the new code.
// tests/cut-plan-pdf-golden.test.js compares.

const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('../helpers/load-ts-module');
const { stubModule } = require('../helpers/stub-module');
const { CASES, snapshot, request } = require('./cut-plan-pdf-golden-cases');

const routeFile = process.argv[2];
if (!routeFile) throw new Error('usage: node make-cut-plan-pdf-golden-before.js <route of that moment>');

async function main() {
  const out = {};
  for (const c of CASES) {
    stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => c.business });
    const { POST } = loadTsModule(path.resolve(routeFile));
    const shot = await snapshot(await POST(request(c.body)));
    if (shot.status !== 200) throw new Error(`${c.name}: ${shot.status}`);
    out[c.name] = shot;
  }
  fs.writeFileSync(path.join(__dirname, 'cut-plan-pdf-golden-before.json'), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${Object.keys(out).length} cases written`);
}

main();
