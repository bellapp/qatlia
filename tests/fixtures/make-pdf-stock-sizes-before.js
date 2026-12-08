// Writes pdf-stock-sizes-before.json: what the cut-plan PDF printed for each
// plan of pdf-stock-sizes-cases.js sent as an older page sends it (no size per
// sheet), before the PDF knew several sizes. Run once, from any folder, on the
// code of that moment: node <path to this file>. Never re-run afterwards, it
// would record the new code. tests/pdf-stock-sizes.test.js compares.

const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('../helpers/load-ts-module');
const { stubModule } = require('../helpers/stub-module');
const { olderPages } = require('./pdf-stock-sizes-cases');

stubModule('@/lib/atelier-server', { atelierForCurrentRequest: async () => null });
const { POST } = loadTsModule('src/app/api/export-pdf/route.ts');

/** Every text run of the PDF, in drawing order; the day's date is masked. */
function textRuns(raw) {
  return [...raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\d{2}\/\d{2}\/\d{4}/g, 'DATE'));
}

/** Every rectangle drawn, as the operands the PDF holds. */
function rects(raw) {
  return [...raw.matchAll(/(-?[\d.]+ -?[\d.]+ -?[\d.]+ -?[\d.]+) re\n/g)].map((m) => m[1]);
}

async function main() {
  const out = {};
  for (const { name, payload } of olderPages()) {
    const res = await POST(
      new Request('http://localhost/api/export-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
    if (res.status !== 200) throw new Error(`${name}: ${res.status}`);
    const raw = Buffer.from(await res.arrayBuffer()).toString('latin1');
    out[name] = { text: textRuns(raw), rects: rects(raw) };
  }
  fs.writeFileSync(path.join(__dirname, 'pdf-stock-sizes-before.json'), `${JSON.stringify(out, null, 2)}\n`);
  console.log(`${Object.keys(out).length} plans written`);
}

main();
