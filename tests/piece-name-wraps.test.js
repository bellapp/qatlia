const test = require('node:test');
const assert = require('node:assert/strict');
const { loadComponentModule, renderComponent } = require('./helpers/render-component');

// Play Store closed test: on a phone the piece name had 64px at 360px wide and
// 80px at 390px, so « Panneau Latéral G » showed as « Panneau … ». The name now
// wraps onto as many lines as it needs, and stays one line of text: Enter and
// pasted line breaks do not split it.

const MANAGER = 'src/components/PiecesManager.tsx';
const PIECES = [
  { id: 'a', name: 'Panneau Latéral Gauche', height: 230, width: 120, quantity: 2, color: '#112233' },
  { id: 'b', name: 'Fond', height: 80, width: 50, quantity: 1, color: '#445566' },
];

function renderManager() {
  const error = console.error;
  console.error = (...args) => {
    if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) error(...args);
  };
  try {
    return renderComponent(MANAGER, 'PiecesManager', { pieces: PIECES, onUpdatePieces: () => {}, defaultMaterial: 'mdf', displayUnit: 'cm' });
  } finally {
    console.error = error;
  }
}

/** The name field of each piece row, in order. */
function nameFields(html) {
  return html.split('data-testid="piece-row"').slice(1).map((row) => row.match(/<(input|textarea)\b[^>]*dir="auto"[^>]*>([^<]*)/));
}

test('each piece name wraps instead of being cut', () => {
  const fields = nameFields(renderManager());
  assert.equal(fields.length, 2);
  fields.forEach((field, i) => {
    assert.ok(field, `row ${i + 1}: name field found`);
    const [tag, kind, text] = field;
    assert.equal(kind, 'textarea', `row ${i + 1}: a field that can wrap`);
    assert.equal(text, PIECES[i].name, `row ${i + 1}: shows the name`);
    assert.match(tag, /\srows="1"/, 'one line when the name is short');
    assert.match(tag, /\senterkeyhint="done"/i, 'the phone keyboard shows « done », not a new line');
    const classes = (tag.match(/class="([^"]*)"/) || [])[1].split(/\s+/);
    assert.ok(classes.includes('[field-sizing:content]'), 'grows with the name');
    assert.ok(classes.includes('resize-none'), 'no resize handle');
    assert.ok(!classes.includes('truncate'), 'no ellipsis');
  });
});

test('a piece name stays one line of text', () => {
  const { oneLineName } = loadComponentModule(MANAGER);
  assert.equal(oneLineName('Panneau\nLatéral\r\nGauche'), 'Panneau Latéral Gauche');
  assert.equal(oneLineName('Fond'), 'Fond');
  assert.equal(oneLineName('Côté  gauche'), 'Côté  gauche', 'spaces typed on purpose are kept');
});
