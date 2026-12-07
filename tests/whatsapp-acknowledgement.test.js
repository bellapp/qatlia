const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// hassanbaaniz8, 07/12/2026: « 👍 » after his plan got a reply with 2 links.
// The owner's go (07/12/2026): a bare « Ok » or « 👍 » gets no answer, unless
// it answers a question the bot (or the owner) just asked.

const { isBareAcknowledgement, acknowledgesOnly } = loadTsModule('src/lib/whatsapp/acknowledgement.ts');

test('a thumbs up, an ok or a thank you alone is a bare acknowledgement', () => {
  for (const text of [
    '👍',
    '👍👍',
    '🤲',
    '🙏🏻',
    'Ok',
    'ok.',
    'OK merci',
    'Okay',
    'Merci',
    'Merci beaucoup !',
    "D'accord",
    'شكرا',
    'شكرا بزاف 🙏',
    'واخا',
    'wakha',
    'تبارك الله',
    'الله يجازيك بخير',
    'mzyan',
    'safi',
  ]) {
    assert.equal(isBareAcknowledgement(text), true, text);
  }
});

test('a question, measurements or anything more is not a bare acknowledgement', () => {
  for (const text of [
    '',
    'ok ?',
    '؟',
    '??',
    'Ok et le prix',
    'merci, comment je paie',
    'شكرا، بشحال؟',
    '180x60x2',
    'ok 280x122',
    'Slm',
    'واخا ولكن ما فهمتش',
  ]) {
    assert.equal(isBareAcknowledgement(text), false, text);
  }
});

const PLAN_CARD =
  '✅ القطع اللي تقرات: 16 · اللوحات: 2\n📐 اللوحة ديالك فيها قياس آخر؟ كتبو ليا هنا، بحال 280x122\n👆 هادا طرف من مخطط التقطيع ديالك (صالح 24 ساعة).';

test('a bare acknowledgement after a plan or a statement needs no answer', () => {
  const history = [
    { direction: 'user', body: '📷 photo' },
    { direction: 'bot', body: PLAN_CARD },
  ];
  assert.equal(acknowledgesOnly(history, '👍'), true);
  assert.equal(acknowledgesOnly(history, 'Ok merci'), true);
  assert.equal(acknowledgesOnly([], 'ok'), true);
});

test('a bare acknowledgement that answers a question asked just before is answered', () => {
  const asked = (body) => [
    { direction: 'user', body: 'نتا روبوت؟' },
    { direction: 'bot', body },
  ];
  assert.equal(acknowledgesOnly(asked('نعم خويا، أنا روبوت. بغيتي تهضر مع مستشار؟'), 'واخا'), false);
  assert.equal(acknowledgesOnly(asked('Oui, je suis un robot. Voulez-vous parler à un conseiller ? 🙂'), 'ok'), false);
  // The owner's own question counts the same.
  assert.equal(acknowledgesOnly([{ direction: 'human', body: 'Vous êtes à Casa ?' }], '👍'), false);
});

test('only the last message sent to the person counts, not an earlier question', () => {
  const history = [
    { direction: 'bot', body: 'بغيتي تهضر مع مستشار؟' },
    { direction: 'user', body: 'لا' },
    { direction: 'bot', body: 'مزيان، صيفط ليا الورقة ديالك.' },
  ];
  assert.equal(acknowledgesOnly(history, 'واخا'), true);
});

test('anything more than an acknowledgement is always answered', () => {
  assert.equal(acknowledgesOnly([{ direction: 'bot', body: PLAN_CARD }], 'ok et le prix ?'), false);
});
