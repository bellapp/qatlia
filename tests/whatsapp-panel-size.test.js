const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Since 05/12/2026 each review added one more separator to a list (comma, dash,
// apostrophe, « ف », « sur »…). askorelhsn (13/12/2026) typed « 210 280 » while
// his photo was read: the space was not in the list, his 15 panels came on
// 278 × 208. The owner's call (13/12/2026): a panel is known by its sizes, not
// by what parts them.

const { readPanelSize, panelInRange, mightBePanel } = loadTsModule('src/lib/whatsapp/panel-size.ts');
const { panelSizeInMessage } = loadTsModule('src/lib/whatsapp/panel-change.ts');
const { panelSizeAlone } = loadTsModule('src/lib/whatsapp/router.ts');

const panel = (height, width) => ({ height, width });

test('askorelhsn 13/12: two sizes parted by a space are the panel', () => {
  assert.deepEqual(panelSizeInMessage('210 280'), panel(280, 210));
  assert.deepEqual(panelSizeAlone('210 280'), panel(280, 210));
  assert.deepEqual(readPanelSize('210 280', 'alone'), panel(280, 210));
});

test('the panels typed after a plan on 13/12, and any separator', () => {
  for (const [text, height, width] of [
    ['2.80/2.10', 280, 210],
    ['2,80/2,10', 280, 210],
    ['Lawha 210/280', 280, 210],
    ['عندي لوح فيها280×122', 280, 122],
    ['بانو فيه 244/122', 244, 122],
    ['2m80 sur 2m10', 280, 210],
    ['٢٨٠ على ١٢٢', 280, 122],
    ['اللوحة فيها 280 على 210 mdf ديال 18', 280, 210],
    ['280 # 210', 280, 210],
    ['280=210', 280, 210],
  ]) {
    assert.deepEqual(panelSizeInMessage(text), panel(height, width), text);
  }
  assert.deepEqual(panelSizeAlone('Lawha 210/280'), panel(280, 210));
  assert.deepEqual(panelSizeAlone('280 # 210'), panel(280, 210));
});

test('a thickness after « و » stays a thickness, a count after « x » stays a count', () => {
  assert.deepEqual(panelSizeInMessage('280 و 210 و 18'), panel(280, 210));
  assert.equal(panelSizeInMessage('4 280x122'), null);
});

test('not a panel', () => {
  for (const text of ['280x122x4', '250/200 درهم', 'عندي 210* 140', '280 210 4']) {
    assert.equal(panelSizeInMessage(text), null, text);
  }
  assert.equal(panelSizeAlone('عندي دولاب 250 على 180'), null);
  assert.deepEqual(panelSizeAlone('120x244'), panel(244, 120));
});

test('latin darija digits are letters, not numbers', () => {
  assert.equal(panelSizeInMessage('200×220 PISOR 50 chal man war9'), null);
  assert.deepEqual(panelSizeInMessage('lawha dyali 3la 280 210'), panel(280, 210));
  assert.equal(mightBePanel('3 lwar9at'), false);
});

test('phones and dates are never a panel', () => {
  for (const text of ['0661 65 83 38', '13 12 2026', '13/12/2026', '0661-65-83-38']) {
    assert.equal(panelSizeInMessage(text), null, text);
    assert.equal(panelSizeAlone(text), null, text);
  }
});

test('panelInRange keeps the panel sizes only, longer side first', () => {
  assert.deepEqual(panelInRange(210, 280), panel(280, 210));
  assert.deepEqual(panelInRange(240, 120), panel(240, 120));
  assert.deepEqual(panelInRange(310, 215), panel(310, 215));
  assert.equal(panelInRange(311, 200), null);
  assert.equal(panelInRange(250, 119), null);
  assert.equal(panelInRange(239, 150), null);
});

// brahim (21/12/2026) cuts on half panels: « 105 280 », the bot told him to
// write « 280x105 », then took it for a piece to cut.
test('half a panel (280 × 105) is a panel; other narrow sizes stay pieces', () => {
  for (const text of ['105 280', '105/ 280', '280x105', '280 على 105', '2.80 x 1.05']) {
    assert.deepEqual(panelSizeInMessage(text), panel(280, 105), text);
    assert.deepEqual(panelSizeAlone(text), panel(280, 105), text);
  }
  assert.deepEqual(panelSizeAlone('278x104'), panel(278, 104));
  assert.deepEqual(panelSizeAlone('275 102.5'), panel(275, 102.5));
  for (const text of ['250x100', '280x100', '280x110', '260x105', '240 105', '280x105x2', '280x60']) {
    assert.equal(panelSizeInMessage(text), null, text);
    assert.equal(panelSizeAlone(text), null, text);
  }
});

test('mightBePanel: one line, two or three numbers, no price, no piece with its count', () => {
  for (const text of ['طول 280 عرض 210', 'deux mètres 80 et 210', '280 210', '280 cm x 210 cm']) {
    assert.equal(mightBePanel(text), true, text);
  }
  for (const text of ['280 210\n60 45', '180x60x2', '250/200 درهم', 'شحال الثمن؟', '280', '1 2 3 4']) {
    assert.equal(mightBePanel(text), false, text);
  }
});

// Final review, 13/12/2026: inputs no test covered.
test('two small numbers typed alone are no panel (« 3 2 » is not 300 × 200)', () => {
  for (const text of ['3 2', '2 3', '3x2', '2x3', '3/2', '3 فـ 2', '2.5 2', '3 1.5']) {
    assert.equal(panelSizeAlone(text), null, text);
    assert.equal(panelSizeInMessage(text), null, text);
  }
  assert.deepEqual(panelSizeAlone('2.80 2.10'), panel(280, 210));
  assert.deepEqual(panelSizeAlone('2440x1220'), panel(244, 122));
});

test('a year is no size in millimetres (« 2026 280 »)', () => {
  assert.equal(panelSizeAlone('2026 280'), null);
  assert.equal(panelSizeInMessage('2026 280'), null);
  assert.deepEqual(panelSizeInMessage('2800 2070'), panel(280, 207));
});

test('a thickness written beside the panel stays a thickness', () => {
  for (const text of ['280x210 18mm', '280x210 18', 'mdf 18 280x210', '280x210 mdf 18', 'لوحة 280 على 210 18 مم']) {
    assert.deepEqual(panelSizeInMessage(text), panel(280, 210), text);
    assert.equal(mightBePanel(text), true, text);
  }
  assert.equal(panelSizeInMessage('280 210 4'), null);
});

test('a count before the pair, furniture, or a price is never the panel', () => {
  for (const text of [
    '4 بياسات 280 210',
    '280 210 qte 2',
    'عندي 2 دولابات 250 180',
    'دولاب 250 180',
    'باب 250 180',
    '250 200 دراهم',
    '250 200 dirham',
    '250 200 dirhams',
    '250 200 ريال',
    'شحال 280 210',
    '280 210 بشحال',
  ]) {
    assert.equal(panelSizeInMessage(text), null, text);
  }
  // A count of panels keeps the panel.
  assert.deepEqual(panelSizeInMessage('3 لوحات 280 على 210'), panel(280, 210));
  assert.deepEqual(panelSizeInMessage('2 panneaux 280x210'), panel(280, 210));
  assert.deepEqual(panelSizeInMessage('2 بلايك 280x210'), panel(280, 210));
});

test('mightBePanel needs a size of a panel side: pieces, dates and phones are never asked', () => {
  for (const text of ['60x45', '60 45', '80x40', '1 2', 'le 13/12', '0661 658338', 'دولاب 250 180', '250 200 دراهم']) {
    assert.equal(mightBePanel(text), false, text);
  }
});
