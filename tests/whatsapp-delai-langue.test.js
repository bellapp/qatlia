const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Relecture YCloud du 28/11/2026 : les délais promis (« فثواني », « 10 حتى 20
// ثانية ») dépassés à chaque plan (24 à 46 s), les tarifs et la démo en darija
// seule pour un message français de la pub, et 4 pièces sur 5 plus grandes que
// le panneau (des mm lus comme des cm). L'owner : « délai moins d'une minute ».

const copy = loadTsModule('src/lib/whatsapp/copy.ts');
const { COPY, PHOTO_COPY, PRICING_TRY, DEMO_VIDEOS, greeting, howItWorksText } = copy;
const { buildSystemPrompt } = loadTsModule('src/lib/whatsapp/assistant.ts');
const { decide, languageKnown } = loadTsModule('src/lib/whatsapp/router.ts');
const { summarizeCutList, photoResultCard, photoResultText } = loadTsModule('src/lib/whatsapp/photo-summary.ts');

const PROMISES = /فثواني|ثانية|quelques secondes|secondes|très vite|tout de suite|aussitôt|فالحين|فالبلاصة|دابا|قريب/;

test('no bot text promises seconds or "right away": under a minute at most', () => {
  for (const lang of ['ar', 'fr']) {
    for (const bilingual of [true, false]) {
      const { text, plain } = greeting({ lang, bilingual, voice: true });
      for (const body of [text, plain]) assert.doesNotMatch(body, PROMISES, `greeting ${lang} ${bilingual}`);
    }
    for (const key of ['howItWorks', 'pricing', 'advisor', 'advisorRedirect', 'redirect', 'imageHint', 'mediaHandoff', 'voiceUnclear', 'fallback', 'ackNudge']) {
      assert.doesNotMatch(COPY[key][lang], PROMISES, `${key}.${lang}`);
    }
    assert.doesNotMatch(PHOTO_COPY.reading[lang], PROMISES, `reading.${lang}`);
  }
  assert.match(greeting({ lang: 'ar', bilingual: false, voice: true }).text, /فأقل من دقيقة/);
  assert.match(greeting({ lang: 'fr', bilingual: false, voice: true }).text, /en moins d'une minute/);
});

// Relecture YCloud du 08/12/2026 : rachid 1 min 42, عمر 1 min 41 puis un
// échec, احمدالله 1 min 30, alors que « je lis » disait « moins d'une minute ».
// Une lecture relancée dépasse la minute : « je lis » ne donne plus de durée.
test('"je lis" gives no time: a read started again takes over a minute', () => {
  assert.equal(PHOTO_COPY.reading.ar, '📸 كنقرا الورقة ديالك…');
  assert.equal(PHOTO_COPY.reading.fr, '📸 Je lis votre fiche…');
});

test('the assistant never promises the plan "right away": under a minute when asked how long', () => {
  for (const mode of ['coexistence', 'redirect']) {
    const prompt = buildSystemPrompt(mode);
    assert.match(prompt, /moins d'une minute/);
    assert.match(prompt, /فأقل من دقيقة/);
    for (const word of ['tout de suite', 'aussitôt', 'فالحين', 'فالبلاصة', 'دابا']) assert.ok(prompt.includes(`« ${word} »`), word);
  }
});

// --- Videos: the new Shorts « comment ça marche », one per language ---------

const OLD_VIDEO = 'rAjcW-1Wylk';

test('each language gets its own short video, the old one is gone', () => {
  assert.equal(DEMO_VIDEOS.ar, 'https://youtube.com/shorts/aPAFVCLU81U');
  assert.equal(DEMO_VIDEOS.fr, 'https://youtube.com/shorts/dHbFsK0vMXU');
  assert.equal(DEMO_VIDEOS.en, 'https://youtube.com/shorts/eC732JD5qOE');
  const all = [
    ...['ar', 'fr'].flatMap((lang) => [true, false].flatMap((bilingual) => Object.values(greeting({ lang, bilingual, voice: true })))),
    COPY.howItWorks.ar,
    COPY.howItWorks.fr,
    buildSystemPrompt('redirect'),
  ];
  for (const text of all) assert.ok(!text.includes(OLD_VIDEO));
  assert.ok(COPY.howItWorks.ar.includes(DEMO_VIDEOS.ar));
  assert.ok(COPY.howItWorks.fr.includes(DEMO_VIDEOS.fr));
  const shortLine = COPY.howItWorks.fr.split('\n').find((line) => line.startsWith('🎥'));
  assert.doesNotMatch(shortLine, /darija/i, 'the French demo is a French video now');
  assert.ok(greeting({ lang: 'ar', bilingual: false, voice: true }).text.includes(DEMO_VIDEOS.ar));
  assert.ok(greeting({ lang: 'fr', bilingual: false, voice: true }).text.includes(DEMO_VIDEOS.fr));
  const both = greeting({ lang: 'ar', bilingual: true, voice: true }).text;
  assert.ok(both.includes(DEMO_VIDEOS.ar) && both.includes(DEMO_VIDEOS.fr));
  assert.ok(both.indexOf(DEMO_VIDEOS.ar) < both.indexOf(DEMO_VIDEOS.fr), "the contact's language first: WhatsApp previews the first link");
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes(DEMO_VIDEOS.ar) && prompt.includes(DEMO_VIDEOS.fr));
});

test('without a detailed video, the demo answer and the assistant mention none', () => {
  for (const lang of ['ar', 'fr']) assert.doesNotMatch(howItWorksText(lang, ''), /📺/);
  assert.doesNotMatch(buildSystemPrompt('redirect', null), /explication détaillée/i);
});

test('once published, the demo answer and the assistant give the detailed video of each language', () => {
  const LONG = { ar: 'https://youtu.be/long-ar', fr: 'https://youtu.be/long-fr' };
  assert.match(howItWorksText('ar', LONG.ar), new RegExp(`📺 الشرح الكامل: ${LONG.ar}`));
  // The long video exists in French since 30/11/2026: no more « (en darija) ».
  assert.match(howItWorksText('fr', LONG.fr), new RegExp(`📺 Explication détaillée : ${LONG.fr}`));
  assert.doesNotMatch(howItWorksText('fr', LONG.fr), /darija/);
  const prompt = buildSystemPrompt('redirect', LONG);
  const line = prompt.split('\n').find((l) => /explication détaillée/i.test(l));
  assert.ok(line.includes(`${LONG.ar} (en darija)`), line);
  assert.ok(line.includes(`${LONG.fr} (en français)`), line);
  assert.match(line, /langue de ta réponse/);
});

// « QatliA de A à Z » published on the Qatlia channel: darija on 29/11/2026,
// French on 30/11/2026 (the English one is on YouTube only, the bot speaks ar/fr).
test('the Démo answer gives the published detailed video of its language', () => {
  const AZ = { ar: 'https://youtu.be/_74bs_X2cuE', fr: 'https://youtu.be/rpPj1KqF14I' };
  assert.ok(COPY.howItWorks.ar.includes(AZ.ar));
  assert.ok(!COPY.howItWorks.ar.includes(AZ.fr));
  assert.ok(COPY.howItWorks.fr.includes(AZ.fr));
  assert.ok(!COPY.howItWorks.fr.includes(AZ.ar));
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes(AZ.ar) && prompt.includes(AZ.fr));
});

// --- Tarifs and Démo in the language of the arrival message -----------------

const contact = (over = {}) => ({ waId: '212600000001', lang: 'ar', greetedAt: new Date('2026-11-28T20:00:00Z'), handoffUntil: null, fromAd: true, ...over });
const tap = (digit) => ({ type: 'inbound', wamid: 'w1', waId: '212600000001', profileName: null, kind: 'text', text: digit, referral: null, mediaId: null });
const run = (digit, bilingualMenu, lang = 'ar') =>
  decide({ event: tap(digit), contact: contact({ lang }), now: new Date('2026-11-28T20:19:10Z'), assistantRepliesLast24h: 0, handoffMode: 'redirect', bilingualMenu });

// alihfhug1468 and « الحمد لله والشكر لله », 28/11/2026: the French ad message,
// then Tarifs or Démo, answered in darija only.
test('a contact whose language is not known gets Tarifs and Démo in both languages, theirs first', () => {
  const prices = run('2', true);
  assert.equal(prices.text, `${COPY.pricing.ar}\n\n${COPY.pricing.fr}`);
  assert.equal(prices.freeTry, `${PRICING_TRY.ar}\n${PRICING_TRY.fr}`);
  assert.equal(run('1', true).text, `${COPY.howItWorks.ar}\n\n${COPY.howItWorks.fr}`);
  assert.equal(run('1', true, 'fr').text, `${COPY.howItWorks.fr}\n\n${COPY.howItWorks.ar}`);
});

test('a contact whose language is known keeps one language', () => {
  assert.equal(run('2', false).text, COPY.pricing.ar);
  assert.equal(run('2', false).freeTry, PRICING_TRY.ar);
  assert.equal(run('1', false, 'fr').text, COPY.howItWorks.fr);
  assert.equal(run('3', true).text, COPY.advisorRedirect.ar, 'the advisor answer is unchanged');
});

test('the language is known once the contact wrote or said something, not from the ad text or a tap', () => {
  const user = (body) => ({ direction: 'user', body });
  assert.equal(languageKnown([user('Bonjour ! Puis-je en savoir plus à ce sujet ?'), { direction: 'bot', body: 'مرحبا بيك' }, user('2'), user('📷 photo')]), false);
  assert.equal(languageKnown([user('Hello! Can I get more info on this?')]), false);
  assert.equal(languageKnown([user('¡Hola! Me gustaría conseguir más información sobre esto.')]), false);
  assert.equal(languageKnown([]), false);
  assert.equal(languageKnown([user('مرحبًا! هل يمكنني الحصول على مزيد من المعلومات حول هذا؟')]), true, 'an Arabic phone');
  assert.equal(languageKnown([user('Prix svp')]), true);
  assert.equal(languageKnown([user('chhal taman')]), true);
  assert.equal(languageKnown([user('180x60x2')]), false);
});

// --- Pieces read in mm as cm --------------------------------------------------

const piece = (height, width, quantity = 1) => ({ name: '', height, width, quantity });

// بابيتن, 28/11/2026: 5 pieces, 4 bigger than the 278 × 208 panel.
test('most pieces bigger than the panel: one simple line says the sizes may be in mm', () => {
  const summary = summarizeCutList([piece(600, 400), piece(550, 300), piece(720, 450), piece(800, 500), piece(60, 40)], null);
  for (const lang of ['ar', 'fr']) {
    const card = photoResultCard(lang, summary, 'https://qatlia.ma/w/abc').body;
    const text = photoResultText(lang, summary, [], 'https://qatlia.ma/w/abc');
    for (const body of [card, text]) assert.equal(body.split('\n').filter((l) => l.startsWith('📏')).length, 1, lang);
  }
  assert.match(photoResultCard('ar', summary, 'https://qatlia.ma/w/abc').body, /📏 .*بالميليمتر.*بالسنتيمتر/);
  assert.match(photoResultCard('fr', summary, 'https://qatlia.ma/w/abc').body, /📏 .*millimètres.*centimètres/);
});

test('one big piece among many: no mm line', () => {
  const summary = summarizeCutList([piece(320, 50), piece(60, 40, 3), piece(50, 40)], null);
  // 📏 also marks the edge banding line (tests/whatsapp-edge-total.test.js): the mm line only here.
  assert.doesNotMatch(photoResultCard('fr', summary, 'https://qatlia.ma/w/abc').body, /📏 .*millim/);
});
