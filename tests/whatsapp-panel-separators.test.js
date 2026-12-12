const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// J (+212664988443, 11/12/2026): after his plan he said his panel twice in voice
// notes, then typed « 210..280 »: three times the bot asked again, the plan came
// only on « 280*210 ».

const { panelSizeInMessage } = loadTsModule('src/lib/whatsapp/panel-change.ts');
const { panelSizeAlone } = loadTsModule('src/lib/whatsapp/router.ts');

test('two dots, an ellipsis or « و » between the two sizes still give the panel', () => {
  for (const text of ['210..280', '210...280', '210…280', '280 و 210', '280 و210']) {
    assert.deepEqual(panelSizeInMessage(text), { height: 280, width: 210 }, text);
    assert.deepEqual(panelSizeAlone(text), { height: 280, width: 210 }, text);
  }
});

// 12/12/2026: what J and the others typed or said for their 280 × 210.
test('two dots with spaces, a dash or a tatweel between the two sizes give the panel', () => {
  for (const text of ['210 .. 280', '210-280', '210 - 280', '210–280', '210ـ280', '280 - 210']) {
    assert.deepEqual(panelSizeInMessage(text), { height: 280, width: 210 }, text);
    assert.deepEqual(panelSizeAlone(text), { height: 280, width: 210 }, text);
  }
});

test('« ف » or « فـ » between two sizes means « x », as « في » and « على » do', () => {
  for (const text of ['280 ف 210', '280 فـ 210', '280 فـ210', '280ف210', '280 في 210', '280 على 210']) {
    assert.deepEqual(panelSizeInMessage(text), { height: 280, width: 210 }, text);
    assert.deepEqual(panelSizeAlone(text), { height: 280, width: 210 }, text);
  }
});

test('a panel said in a voice note, in a sentence, gives the panel', () => {
  for (const text of ['بغيت اللوحة 280 على 210', 'بغيت اللوحة 280 فـ 210', 'اللوحة ديالي 280 ف 210 ديال 18']) {
    assert.deepEqual(panelSizeInMessage(text), { height: 280, width: 210 }, text);
  }
});

test('a piece with its count, whatever the separator, is never a panel', () => {
  for (const text of [
    '280 على 210 على 2',
    '280 في 210 في 2',
    '280 ف 210 ف 2',
    '280 فـ 210 فـ 2',
    '210-280-2',
    '210 - 280 - 2',
    '210..280..2',
    '280x210x2',
  ]) {
    assert.equal(panelSizeInMessage(text), null, text);
    assert.equal(panelSizeAlone(text), null, text);
  }
});

test('a list of pieces is never a panel', () => {
  for (const text of [
    '60 فوق 45',
    '250 ف 60\n250 ف 60',
    '280 ف 210\n60 ف 45',
    '2 بيبان 200 ف 45',
    '280-210 و 60-45',
    '0661-65-83-38',
    '12-12-2026',
  ]) {
    assert.equal(panelSizeInMessage(text), null, text);
    assert.equal(panelSizeAlone(text), null, text);
  }
});

test('a panel said in a sentence, its two sizes apart, with a panel word: the panel', () => {
  assert.deepEqual(panelSizeInMessage('اللوحة الطول 280 والعرض 210'), { height: 280, width: 210 });
  assert.deepEqual(panelSizeInMessage('البلاكة عندي طولها 244 وعرضها 122 ديال 18'), { height: 244, width: 122 });
  assert.deepEqual(panelSizeInMessage('le panneau fait 280 de long et 207 de large'), { height: 280, width: 207 });
});

test('without a panel word, or with a third size, two loose numbers stay something else', () => {
  assert.equal(panelSizeInMessage('الطول 280 والعرض 210'), null);
  assert.equal(panelSizeInMessage('اللوحة 280 و 210 و 60'), null);
  assert.equal(panelSizeInMessage('بغيت 3 بياسات 45 و 60'), null);
  assert.equal(panelSizeInMessage('اللوحة 250 درهم و 210'), null);
});
