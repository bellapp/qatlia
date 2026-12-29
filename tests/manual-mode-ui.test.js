const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// The buttons and the words of « Modifier à la main ».

const SOURCE = 'src/components/atelier/ManualMode.tsx';
const { openSession, tapPiece, tapPlan, turnSelected, setSelectedAside, stateOf } = loadTsModule('src/lib/manual-session.ts');
const { openManualBoard } = loadTsModule('src/lib/cutting/manual-plan.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const MAIN = { id: 's', width: 208, height: 278, kerf: 0.3, margin: 0, material: 'mdf', pricePerSheet: 500 };
const piece = (id, height, width, quantity = 1, extra = {}) => ({ id, name: id, height, width, quantity, rotatable: true, ...extra });
function session(pieces, options = {}, sheets = [MAIN]) {
  return openSession(openManualBoard(optimizeCutting2D(pieces, sheets, { kerfWidth: 3, ...options }), { sheets, options, pieces }), 0);
}
const two = () => session([piece('a', 100, 50), piece('b', 60, 40)]);
const render = (name, props, locale = 'fr') => renderComponent(SOURCE, name, props, locale);
const nothing = () => {};
const top = (s, locale) => render('ManualModeTop', { session: s, displayUnit: 'cm', onChange: nothing }, locale);
const bottom = (s, extra = {}) => render('ManualModeBottom', { session: s, onChange: nothing, onCancel: nothing, onFinish: nothing, ...extra });
/** The opening tag of the button that reads `label`. */
const button = (html, label) => {
  const found = [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].find(([, , inner]) => inner.replace(/<[^>]+>/g, ' ').includes(label));
  assert.ok(found, `button « ${label} »`);
  return found[1];
};
const isOff = (html, label) => /\sdisabled=""/.test(button(html, label));

test('the way in: one button, inactive while the plan is out of date', () => {
  const entry = (props) => render('ManualModeEntry', { edited: false, disabled: false, onOpen: nothing, onBack: nothing, ...props });
  assert.equal(isOff(entry({}), 'Modifier à la main'), false);
  assert.equal(isOff(entry({ disabled: true }), 'Modifier à la main'), true);
  assert.doesNotMatch(entry({}), /Modifié à la main|Revenir/);
});

test('an edited plan says so, with the way back', () => {
  const html = render('ManualModeEntry', { edited: true, disabled: false, onOpen: nothing, onBack: nothing });
  assert.match(html, /Modifié à la main/);
  assert.equal(isOff(html, 'Revenir au plan automatique'), false);
  assert.equal(isOff(html, 'Modifier à la main'), false, 'and can be changed again');
});

test('one sentence says what to do now', () => {
  const s = two();
  assert.match(top(s), /Touchez une pièce/);
  assert.match(top(tapPiece(s, 1)), /Touchez une place verte/);
  const full = session([piece('a', 278, 208), piece('b', 278, 207)]);
  assert.match(top(tapPiece(full, stateOf(full).plan.sheets[0].pieces[0].pieceNumber)), /Pas d’autre place/);
  const apart = session([piece('a', 278, 150), piece('b', 278, 57), piece('c', 100, 57)]);
  const chosen = tapPiece(apart, stateOf(apart).plan.placedPieces.find((p) => p.pieceId === 'b_0').pieceNumber);
  assert.match(top(chosen), /panneaux marqués/);
});

test('« Annuler », « Tourner » and « Mettre à côté » are active when they do something', () => {
  const off = (s) => ['Annuler', 'Tourner', 'Mettre à côté'].map((label) => isOff(top(s), label));
  const s = two();
  assert.deepEqual(off(s), [true, true, true]);
  assert.deepEqual(off(tapPiece(s, 1)), [true, false, false]);
  assert.deepEqual(off(tapPlan(tapPiece(s, 2), { x: 207, y: 277 })), [false, true, true]);
  const fixed = session([piece('a', 100, 50, 1, { rotatable: false }), piece('b', 60, 40)]);
  assert.deepEqual(off(tapPiece(fixed, stateOf(fixed).plan.placedPieces.find((p) => p.pieceId === 'a_0').pieceNumber)), [true, true, false]);
  assert.deepEqual(off(tapPiece(session([piece('a', 100, 50)]), 1)), [true, false, true], 'the last piece of the plan stays');
  assert.match(button(top(turnSelected(tapPiece(s, 1))), 'Tourner'), /aria-pressed="true"/);
});

test('the waiting pieces show in the bar that follows the screen, with their size', () => {
  // Under the panel they were out of sight (owner, 2026-12-29).
  const s = two();
  assert.doesNotMatch(top(s), /À côté \(/);
  const n = stateOf(s).plan.placedPieces.find((p) => p.pieceId === 'b_0').pieceNumber;
  const html = top(setSelectedAside(tapPiece(s, n)));
  assert.match(html, /À côté \(1\)/);
  assert.match(html, new RegExp(`#${n}`));
  assert.match(html, /60\.0 × 40\.0/, 'as in the list, whichever way it lay');
  const turned = tapPlan(turnSelected(tapPiece(s, n)), { x: 207, y: 277 });
  assert.match(top(setSelectedAside(tapPiece(turned, n))), /60\.0 × 40\.0/);
  assert.match(button(top(tapPiece(setSelectedAside(tapPiece(s, n)), n)), `#${n}`), /aria-pressed="true"/);
  assert.doesNotMatch(bottom(setSelectedAside(tapPiece(s, n))), /data-testid="manual-aside"/, 'in one place only');
});

test('« Terminer » waits for every piece of the plan, and says why', () => {
  const s = two();
  assert.equal(isOff(bottom(s), 'Terminer'), false);
  const html = bottom(setSelectedAside(tapPiece(s, 1)));
  assert.equal(isOff(html, 'Terminer'), true);
  assert.match(html, /Remettez/);
  // A piece the calculation left out does not hold the plan.
  const out = session([piece('a', 200, 200), piece('c', 300, 300)], {}, [MAIN]);
  assert.equal(isOff(bottom(out), 'Terminer'), false);
  assert.doesNotMatch(bottom(out), /Remettez/);
});

test('« Nouveau panneau » needs a piece chosen and a panel left', () => {
  const s = two();
  assert.equal(isOff(bottom(s), 'Nouveau panneau'), true);
  assert.equal(isOff(bottom(tapPiece(s, 1)), 'Nouveau panneau'), false);
  const single = session([piece('a', 100, 50), piece('b', 60, 40)], { singleSheetOnly: true });
  assert.equal(isOff(bottom(tapPiece(single, 1)), 'Nouveau panneau'), true);
});

test('the places are drawn once each; the piece chosen lies above them, so a second tap lets it go', () => {
  const s = tapPiece(two(), 1);
  const html = render('ManualZonesLayer', { session: s, onChange: nothing });
  const zones = [...html.matchAll(/data-testid="manual-zone"/g)].length;
  assert.ok(zones > 0);
  assert.ok(html.indexOf('data-testid="manual-selected"') > html.lastIndexOf('data-testid="manual-zone"'));
  assert.doesNotMatch(html.slice(html.indexOf('data-testid="manual-selected"')), /pointer-events="none"/);
  const turned = render('ManualZonesLayer', { session: turnSelected(s), onChange: nothing });
  assert.match(turned.slice(turned.indexOf('data-testid="manual-selected"')), /pointer-events="none"/, 'turned, it may be laid where it is');
  assert.doesNotMatch(render('ManualZonesLayer', { session: two(), onChange: nothing }), /<rect/, 'no piece chosen, nothing drawn');
});

test('the mouse can take the piece chosen, and a waiting one', () => {
  const s = tapPiece(two(), 1);
  const held = (html) => [...html.matchAll(/data-manual-piece="(\d+)"/g)].map(([, n]) => Number(n));
  assert.deepEqual(held(render('ManualZonesLayer', { session: s, onChange: nothing })), [1]);
  assert.deepEqual(held(top(setSelectedAside(s))), [1]);
  assert.match(top(two()), /<span class="hidden \[@media\(pointer:fine\)\]:inline">[^<]*souris/, 'said only where there is a mouse');
});

test('the three buttons over the panel share one line on a phone', () => {
  const html = top(two());
  assert.match(html, /<div class="grid grid-cols-3 gap-2/);
  assert.equal([...html.matchAll(/<svg[^>]*class="[^"]*\bmax-sm:hidden\b/g)].length, 3, 'words only: the drawings would push them to a second line');
});

test('every button is large enough for a finger', () => {
  const s = setSelectedAside(tapPiece(two(), 1));
  const entry = render('ManualModeEntry', { edited: true, disabled: false, onOpen: nothing, onBack: nothing });
  for (const html of [top(s), bottom(s), entry]) {
    for (const [, attributes] of html.matchAll(/<button([^>]*)>/g)) assert.match(attributes, /min-h-11/);
  }
});

test('asking before losing the moves: the safe answer comes first and has the focus', () => {
  const html = renderComponent('src/components/ConfirmDialog.tsx', 'ConfirmDialog', {
    title: 'Titre', text: 'Texte', keepLabel: 'Garder', confirmLabel: 'Remplacer', onKeep: nothing, onConfirm: nothing,
  });
  assert.match(html, /role="alertdialog"/);
  assert.match(html, /aria-modal="true"/);
  assert.ok(html.indexOf('Garder') < html.indexOf('Remplacer'));
  assert.match(button(html, 'Garder'), /autofocus=""/i);
  assert.doesNotMatch(button(html, 'Remplacer'), /autofocus/i);
});

test('the three languages say the same things, and never what it costs', () => {
  const texts = (name, key) => loadTsModule(`src/i18n/messages/${name}.ts`)[key].atelier.manual;
  const [fr, en, ar] = [texts('fr', 'fr'), texts('en', 'en'), texts('ar', 'ar')];
  assert.deepEqual(Object.keys(en).sort(), Object.keys(fr).sort());
  assert.deepEqual(Object.keys(ar).sort(), Object.keys(fr).sort());
  assert.doesNotMatch(JSON.stringify([fr, en, ar]), /crédit|credit|رصيد|كريدي|gratuit|free/i);
  assert.match(top(tapPiece(two(), 1), 'ar'), /[\u0600-\u06FF]/);
});
