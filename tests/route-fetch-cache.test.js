const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 14/12/2026: /api/rawaj/results answered a range with the count of its first
// call, for good. In Next 14.2, `dynamic = 'force-dynamic'` on a route handler
// that only exports GET does not turn the Data Cache off: the handler's
// revalidate stays `false`, so a fetch carrying an Authorization header (every
// Supabase call) is cached like any other. A handler with POST, or one that
// reads cookies first, is spared; a GET-only one is not, unless it says so.

const APP = path.join(__dirname, '..', 'src', 'app');

function routeFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(full);
    return /^route\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const WRITES = /^export (?:async )?function (?:POST|PUT|PATCH|DELETE)\b/m;
const SERVICE_ROLE = /getAdminDb\(|serviceRoleKey/;

const exposed = routeFiles(APP)
  .map((file) => ({ file: path.relative(path.join(__dirname, '..'), file), source: fs.readFileSync(file, 'utf8') }))
  .filter(({ source }) => /dynamic = 'force-dynamic'/.test(source) && !WRITES.test(source) && SERVICE_ROLE.test(source));

test('a GET-only dynamic route that reads with the service role turns the Data Cache off', () => {
  // The four known ones: a rule that finds none proves nothing.
  assert.ok(exposed.length >= 4, `only ${exposed.length} route(s) found`);
  assert.ok(exposed.some(({ file }) => file.replace(/\\/g, '/').endsWith('api/rawaj/results/route.ts')));
  for (const { file, source } of exposed) {
    assert.match(source, /^export const fetchCache = 'force-no-store';$/m, `${file} would keep its first Supabase answer`);
  }
});
