const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// The « ou email » label between Google and the e-mail form sits next to a
// full-width line in a flex row. On a phone the line took the room and the
// label broke onto two lines (« OR / EMAIL »), reported in the Play Store
// closed test. The label keeps its width and stays on one line.

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');

for (const file of ['src/app/(site)/auth/login/page.tsx', 'src/components/AuthModal.tsx']) {
  test(`${file}: the « or email » label stays on one line`, () => {
    const source = read(file);
    const label = source.match(/<span className="([^"]*)">\{t\('auth\.orEmail'\)\}<\/span>/);
    assert.ok(label, 'label found');
    const classes = label[1].split(/\s+/);
    assert.ok(classes.includes('whitespace-nowrap'), 'no line break inside the label');
    assert.ok(classes.includes('shrink-0'), 'the line beside it cannot squeeze it');
  });
}
