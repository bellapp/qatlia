const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Relecture du 12/12/2026 : depuis la PR #239, un numéro marocain qui n'envoie
// que le texte de la pub est accueilli en darija seule. Mais Démo, Tarifs et
// « Re-bonjour » lui arrivaient encore en français + arabe, français d'abord
// pour Re-bonjour. Et les contacts sans numéro (nom d'utilisateur WhatsApp :
// @hassan_dahou, @rabie181, @kadimi_ismail, 11-12/12/2026) avaient l'accueil
// bilingue : Meta les identifie par un BSUID préfixé du pays de l'utilisateur
// (« MA.1163… »), que le bot ne lisait pas.

const { COPY, PRICING_TRY, MENU_BUTTONS, greeting } = loadTsModule('src/lib/whatsapp/copy.ts');
const { decide, bilingualMenuFor, isMoroccanId } = loadTsModule('src/lib/whatsapp/router.ts');

const NOW = new Date('2026-12-12T10:00:00.000Z');
const HOUR_AGO = new Date(NOW.getTime() - 60 * 60 * 1000);
const AD_TEXT = 'Bonjour ! Puis-je en savoir plus à ce sujet ?';
const MOROCCAN = '212612345678';
const BSUID_MA = 'MA.1163870366035687';
const FOREIGN = '33612345678';
const BSUID_SA = 'SA.1163870366035687';

const user = (body) => ({ direction: 'user', body });
const bot = (body) => ({ direction: 'bot', body });
const AD_HISTORY = [user(AD_TEXT), bot('مرحبا بيك')];

const run = ({ waId, text, lang = 'ar', greetedAt = HOUR_AGO, bilingualMenu, referral = null }) =>
  decide({
    event: { type: 'inbound', wamid: 'w1', waId, profileName: null, kind: 'text', text, referral, mediaId: null },
    contact: { waId, lang, greetedAt, handoffUntil: null },
    now: NOW,
    assistantRepliesLast24h: 0,
    handoffMode: 'redirect',
    ...(bilingualMenu === undefined ? {} : { bilingualMenu }),
  });

/** Démo and Tarifs as the route asks them: the bilingual flag from the history. */
const tap = (digit, waId, history, lang = 'ar') => run({ waId, text: digit, lang, bilingualMenu: bilingualMenuFor(history, waId, lang) });

test('a Moroccan number or a Moroccan business-scoped id is Moroccan, nothing else', () => {
  assert.equal(isMoroccanId(MOROCCAN), true);
  assert.equal(isMoroccanId(BSUID_MA), true);
  assert.equal(isMoroccanId(FOREIGN), false);
  assert.equal(isMoroccanId(BSUID_SA), false);
  assert.equal(isMoroccanId('966533000000'), false);
});

test('a Moroccan number that only sent the ad text gets Démo and Tarifs in darija only', () => {
  const prices = tap('2', MOROCCAN, AD_HISTORY);
  assert.equal(prices.text, COPY.pricing.ar);
  assert.equal(prices.freeTry, PRICING_TRY.ar);
  assert.equal(tap('1', MOROCCAN, AD_HISTORY).text, COPY.howItWorks.ar);
});

test('a Moroccan number back through the ad gets « Re-bonjour » in darija only', () => {
  const d = run({ waId: MOROCCAN, text: AD_TEXT, referral: { source_type: 'ad' } });
  assert.deepEqual(d, {
    action: 'send',
    text: COPY.menuAgainAr,
    markGreeted: false,
    handoff: false,
    menu: { buttons: MENU_BUTTONS, fallbackText: COPY.menuAgainArPlain },
  });
});

test('the darija « Re-bonjour » has no French, and its plain version the typed 1 / 2 / 3', () => {
  for (const text of [COPY.menuAgainAr, COPY.menuAgainArPlain]) {
    assert.doesNotMatch(text, /[A-Za-zÀ-ÿ]/, text);
    assert.ok(text.startsWith('مرحبا بيك مرة أخرى 👋'), text);
  }
  assert.match(COPY.menuAgainArPlain, /1️⃣ كيفاش كيخدم\n2️⃣ الأثمنة\n3️⃣ مستشار/);
  assert.match(COPY.menuAgainArPlain, /جاوب بـ 1 \/ 2 \/ 3/);
});

test('a contact without a phone number (Moroccan username) is answered like a Moroccan number', () => {
  const first = run({ waId: BSUID_MA, text: AD_TEXT, greetedAt: null });
  assert.equal(first.text, greeting({ lang: 'ar', bilingual: false, voice: false }).text);
  assert.equal(tap('2', BSUID_MA, AD_HISTORY).text, COPY.pricing.ar);
  assert.equal(tap('1', BSUID_MA, AD_HISTORY).text, COPY.howItWorks.ar);
  assert.equal(run({ waId: BSUID_MA, text: AD_TEXT }).text, COPY.menuAgainAr);
});

test('a contact nothing is known about keeps both languages: foreign number or foreign username', () => {
  for (const waId of [FOREIGN, BSUID_SA]) {
    assert.equal(run({ waId, text: AD_TEXT, greetedAt: null }).text, greeting({ lang: 'ar', bilingual: true, voice: false }).text, waId);
    assert.equal(tap('2', waId, AD_HISTORY).text, `${COPY.pricing.ar}\n\n${COPY.pricing.fr}`, waId);
    assert.equal(tap('1', waId, AD_HISTORY).text, `${COPY.howItWorks.ar}\n\n${COPY.howItWorks.fr}`, waId);
    assert.equal(run({ waId, text: AD_TEXT }).text, COPY.menuAgain, waId);
  }
});

test('a Moroccan number with nothing but a photo or a tap says no ad text: both languages, as before', () => {
  assert.equal(bilingualMenuFor([user('📷 photo'), bot('…')], MOROCCAN, 'ar'), true);
  assert.equal(bilingualMenuFor([], MOROCCAN, 'ar'), true);
});

test('a French-speaking contact keeps French, Moroccan number or not', () => {
  const wrote = [user(AD_TEXT), bot('…'), user('Combien ça coûte ?')];
  assert.equal(tap('1', MOROCCAN, wrote, 'fr').text, COPY.howItWorks.fr);
  assert.equal(tap('2', MOROCCAN, wrote, 'fr').text, COPY.pricing.fr);
  // Known as French: « Re-bonjour » unchanged, French first.
  assert.equal(run({ waId: MOROCCAN, text: AD_TEXT, lang: 'fr' }).text, COPY.menuAgain);
  assert.equal(run({ waId: BSUID_MA, text: AD_TEXT, lang: 'fr' }).text, COPY.menuAgain);
});

test('an Arabic ad text keeps darija everywhere, whatever the number', () => {
  const arabic = 'مرحبًا! هل يمكنني الحصول على مزيد من المعلومات حول هذا؟';
  assert.equal(tap('2', FOREIGN, [user(arabic)]).text, COPY.pricing.ar);
  assert.equal(run({ waId: FOREIGN, text: arabic }).text, COPY.menuAgainAr);
});
