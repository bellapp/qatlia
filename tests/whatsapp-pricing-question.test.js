const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

const { isPricingQuestion } = loadTsModule(path.join(__dirname, '..', 'src/lib/whatsapp/router.ts'));

test('a price question is recognised in French, darija and Arabic letters', () => {
  for (const text of ['Salam prix', 'Quel est le prix ?', 'les tarifs svp', 'ça coûte combien', 'الثمن', 'بشحال؟', 'شنو الأثمنة', 'chhal taman', 'bchhal', 'price?']) {
    assert.equal(isPricingQuestion(text), true, text);
  }
});

test('other questions are not price questions', () => {
  for (const text of ['شحال من بانو خاصني؟', 'Vous livrez à Fès ?', 'مرحبا', 'ok', '', 'comprendre le plan']) {
    assert.equal(isPricingQuestion(text), false, text);
  }
});
