const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

const { isPricingQuestion, isSignupQuestion } = loadTsModule(path.join(__dirname, '..', 'src/lib/whatsapp/router.ts'));

test('a price question is recognised in French, darija and Arabic letters', () => {
  for (const text of ['Salam prix', 'Quel est le prix ?', 'les tarifs svp', 'ça coûte combien', 'الثمن', 'بشحال؟', 'شنو الأثمنة', 'chhal taman', 'bchhal', 'price?']) {
    assert.equal(isPricingQuestion(text), true, text);
  }
});

// Imad, 14/12/2026: « كفاش ندير حساب فابور », the assistant failed, the advisor's fallback only.
// « حساب » alone is also the count of the pieces: only « open an account » counts.
test('a sign-up question is recognised in darija, Arabic letters, Latin letters and French', () => {
  for (const text of ['كفاش ندير حساب فابور', 'بغيت نسجل', 'كيفاش نفتح حساب؟', 'التسجيل', 'Comment créer un compte ?', "je veux m'inscrire", 'kifach nsajal', 'ndir compte']) {
    assert.equal(isSignupQuestion(text), true, text);
  }
  for (const text of ['حساب البياسات خدمتك نتا', 'شحال من بانو خاصني؟', 'Quel est le prix ?', 'merci', '']) {
    assert.equal(isSignupQuestion(text), false, text);
  }
});

test('other questions are not price questions', () => {
  for (const text of ['شحال من بانو خاصني؟', 'Vous livrez à Fès ?', 'مرحبا', 'ok', '', 'comprendre le plan']) {
    assert.equal(isPricingQuestion(text), false, text);
  }
});
