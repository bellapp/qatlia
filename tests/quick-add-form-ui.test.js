const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Owner, 11/12/2026, on the phone: the « add a piece » form, opened by mistake,
// had no visible way to close it, and its examples (230, 120, « الجانب الأيسر »)
// looked like values already typed.

const SRC = fs.readFileSync(path.join(__dirname, '..', 'src/components/PiecesManager.tsx'), 'utf8');
const form = SRC.slice(SRC.indexOf('<form onSubmit={handleAddPieceQuick}'), SRC.indexOf('</form>', SRC.indexOf('<form onSubmit={handleAddPieceQuick}')));

test('the quick-add form has a close button at its corner, named « Fermer »', () => {
  const close = form.slice(0, form.indexOf('<div className="grid'));
  assert.match(close, /aria-label=\{t\('common\.close'\)\}/);
  assert.match(close, /<X /);
  assert.match(close, /setActivePanel\(null\)/);
});

test('its examples are shown light, never like typed values', () => {
  assert.doesNotMatch(form, /placeholder-slate-600/);
  for (const id of ['quick-piece-height', 'quick-piece-width', 'quick-piece-name']) {
    const input = form.slice(form.indexOf(`id="${id}"`), form.indexOf('/>', form.indexOf(`id="${id}"`)));
    assert.match(input, /placeholder:text-slate-400/, id);
    assert.match(input, /placeholder:italic/, id);
  }
});
