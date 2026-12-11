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
