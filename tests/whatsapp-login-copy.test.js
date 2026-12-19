const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// What the bot says around the login link (spec 2026-12-19-whatsapp-connexion):
// a button under each plan, the link itself, too many asks, a failure; and
// the menu of a number with an account, which offers it instead of the demo.

const ROOT = path.resolve(__dirname, '..');
const { LOGIN_COPY, LOGIN_BUTTON_ID, loginOfferButton, accountMenu, MENU_BUTTONS } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/copy.ts'));

test('the login copy, word for word', () => {
  assert.equal(LOGIN_BUTTON_ID, 'login');
  assert.equal(LOGIN_COPY.offer.ar, '📂 باش تشوف المشاريع ديالك وتطبع المخطط:');
  assert.equal(LOGIN_COPY.offer.fr, '📂 Pour voir vos projets et imprimer le plan :');
  assert.equal(LOGIN_COPY.link.ar, '🔑 هاد الرابط كيدخلك للحساب ديالك. ما تعطيه لحتى واحد.');
  assert.equal(LOGIN_COPY.link.fr, '🔑 Ce lien vous connecte à votre compte. Ne le partagez avec personne.');
  assert.equal(LOGIN_COPY.linkButton.ar, 'افتح الحساب');
  assert.equal(LOGIN_COPY.linkButton.fr, 'Ouvrir mon compte');
  assert.equal(LOGIN_COPY.justSent.ar, 'صيفطت ليك الرابط قبل شوية، شوف الميساج اللي فوق 👆');
  assert.equal(LOGIN_COPY.justSent.fr, 'Je viens de vous envoyer le lien, juste au-dessus 👆');
  assert.equal(LOGIN_COPY.tooMany.ar, 'طلبتي بزاف ديال الروابط. عاود من بعد شوية 🙏');
  assert.equal(LOGIN_COPY.tooMany.fr, 'Trop de liens demandés. Réessayez dans un moment 🙏');
  assert.equal(LOGIN_COPY.failed.ar, 'ما قدرتش نوجد ليك الرابط فهاد الوقت 🙏 عاود من بعد شوية.');
  assert.equal(LOGIN_COPY.failed.fr, 'Je n’ai pas pu préparer votre lien 🙏 Réessayez dans un moment.');
  assert.deepEqual(loginOfferButton('ar'), { id: 'login', title: '🔑 افتح الحساب ديالي' });
  assert.deepEqual(loginOfferButton('fr'), { id: 'login', title: '🔑 Ouvrir mon compte' });
});

test('button titles fit WhatsApp (20 characters)', () => {
  const titles = [
    ...['ar', 'fr'].map((lang) => loginOfferButton(lang).title),
    ...accountMenu(MENU_BUTTONS).map((b) => b.title),
    LOGIN_COPY.linkButton.ar,
    LOGIN_COPY.linkButton.fr,
  ];
  for (const title of titles) assert.ok([...title].length <= 20, title);
});

test('no forbidden word', () => {
  for (const group of Object.values(LOGIN_COPY)) {
    for (const text of Object.values(group)) assert.doesNotMatch(text, /دابا|سكاني|توبتيميزي|البوت|PDF/);
  }
});

test('accountMenu swaps Démo for the account', () => {
  const before = MENU_BUTTONS.map((b) => b.id);
  assert.deepEqual(accountMenu(MENU_BUTTONS).map((b) => b.id), ['login', '2', '3']);
  assert.deepEqual(MENU_BUTTONS.map((b) => b.id), before);
  assert.deepEqual(accountMenu(MENU_BUTTONS).slice(1), MENU_BUTTONS.slice(1));
});
