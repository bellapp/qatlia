// Writes optimizer-j-unticked-before.json: the result of each case of
// optimizer-j-unticked-cases.js, computed by the J engine as it was before the
// J half panel. Run once, from any folder: node <path to this file>.
// tests/optimizer-j-unticked.test.js recomputes the cases and compares.

const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('../helpers/load-ts-module');
const { CASES } = require('./optimizer-j-unticked-cases');

const ROOT = path.resolve(__dirname, '..', '..');
const { optimizeCutting2D } = loadTsModule(path.join(ROOT, 'src/lib/cutting/binpacking.ts'));

const results = CASES.map((c) => ({
  name: c.name,
  result: JSON.parse(JSON.stringify(optimizeCutting2D(c.pieces, [c.sheet], c.options))),
}));

fs.writeFileSync(path.join(__dirname, 'optimizer-j-unticked-before.json'), `${JSON.stringify({ cases: results }, null, 2)}\n`);
console.log(`${results.length} cases written`);
