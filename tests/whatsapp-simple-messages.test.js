const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Most carpenters who write to the bot are not at ease with technology (owner,
// 20/11/2026; YCloud conversations: voice notes, "سمحلي هدشي بعيد عليا").
// Every message says one thing to do, in everyday words, and that thing is the
// simplest one: send the photo of the cut list right here.

const load = (rel) => loadTsModule(path.resolve(__dirname, '..', rel));
const { COPY, PHOTO_COPY, PRICING_TRY, DEMO_VIDEOS, DETAILED_VIDEOS, SITE_LINKS } = load('src/lib/whatsapp/copy.ts');
const { buildSystemPrompt } = load('src/lib/whatsapp/assistant.ts');
const { CREDIT_PACKS } = load('src/lib/billing/catalog.ts');
const { SIGNUP_FREE_CREDITS, TYPED_LISTS_PER_CREDIT, VISION_CREDIT_COST } = load('src/lib/billing/policy.ts');

const JARGON_FR = /optimis|scann?|algorithm|interface|export|PDF|analyse|calepinage|\bIA\b/i;
const JARGON_AR = /التحسين|سكان|الذكاء الاصطناعي|PDF|تحليل/;
const lines = (text) => text.split('\n').filter((line) => line.trim() !== '');

const SHORT = ['howItWorks', 'advisor', 'imageHint', 'mediaHandoff', 'voiceUnclear', 'ackNudge'];

// Abd Rafik, 🥰🥰, Abou adam (11-12/12/2026): « Ok », « Oki », « شكرا » after
// the greeting, never a photo. One reminder: the photo when the sheet is at
// hand, the measures typed here otherwise. Never « دابا ».
test('the reminder after a bare ok: the photo of the sheet, or the measures typed here', () => {
  assert.equal(COPY.ackNudge.ar, '📸 ملي تكون عندك الورقة، صوّرها وصيفطها ليا هنا. ما عندكش الورقة معاك؟ كتب ليا القياسات هنا، بحال: 60x40x2');
  assert.equal(
    COPY.ackNudge.fr,
    '📸 Quand vous avez votre fiche, prenez-la en photo et envoyez-la-moi ici. Pas de fiche sous la main ? Écrivez-moi les mesures ici, par exemple : 60x40x2',
  );
  assert.doesNotMatch(COPY.ackNudge.ar, /دابا/);
});

test('the short fixed replies use everyday words', () => {
  for (const key of [...SHORT, 'pricing']) {
    assert.doesNotMatch(COPY[key].fr, JARGON_FR, `${key}.fr`);
    assert.doesNotMatch(COPY[key].ar, JARGON_AR, `${key}.ar`);
  }
  assert.doesNotMatch(PHOTO_COPY.unreadable.fr, JARGON_FR);
  assert.doesNotMatch(PHOTO_COPY.unreadable.ar, JARGON_AR);
});

// The detailed video « QatliA de A à Z » (29/11/2026) adds one line to « how it works ».
const withoutDetailed = (text) => lines(text).filter((line) => !line.startsWith('📺'));

test('the short fixed replies fit in a few lines', () => {
  for (const key of SHORT) {
    for (const lang of ['fr', 'ar']) {
      assert.ok(withoutDetailed(COPY[key][lang]).length <= 4,`${key}.${lang}: ${lines(COPY[key][lang]).length} lines`);
    }
  }
});

test('"how it works" is the photo sent here, then the demo: no account steps, no site link', () => {
  assert.match(lines(COPY.howItWorks.fr)[1], /📸 .*envoyez-la-moi ici/);
  assert.match(lines(COPY.howItWorks.ar)[1], /📸 .*صيفطها ليا هنا/);
  for (const lang of ['fr', 'ar']) {
    assert.deepEqual(COPY.howItWorks[lang].match(/https?:\/\/\S+/g), [DEMO_VIDEOS[lang], DETAILED_VIDEOS[lang]]);
  }
});

test('a message the bot cannot open or hear points to the photo', () => {
  for (const key of ['mediaHandoff', 'voiceUnclear']) {
    assert.match(COPY[key].fr, /photo de votre fiche/, key);
    assert.match(COPY[key].ar, /تصويرة ورقة القياسات/, key);
  }
});

test('an unreadable photo asks for a new one here (the failed read frees the number)', () => {
  assert.match(PHOTO_COPY.unreadable.fr, /renvoyez-la-moi ici/);
  assert.match(PHOTO_COPY.unreadable.ar, /عاود صيفطها ليا هنا/);
});

test('the menu sent again also invites the photo', () => {
  for (const text of [COPY.menuAgain, COPY.menuAgainPlain, COPY.menuAgainAr, COPY.menuAgainArPlain]) {
    assert.match(text, /📸/);
  }
});

test('pricing keeps the packs, the gift and what a credit buys, in plain words', () => {
  for (const pack of Object.values(CREDIT_PACKS)) {
    assert.ok(COPY.pricing.fr.includes(`${pack.credits} crédits`), pack.id);
    assert.ok(COPY.pricing.ar.includes(`${pack.credits} رصيد`), pack.id);
  }
  assert.ok(COPY.pricing.fr.includes(`${SIGNUP_FREE_CREDITS} crédits gratuits`));
  assert.ok(COPY.pricing.ar.includes(`${SIGNUP_FREE_CREDITS} رصيد مجانا`));
  assert.ok(COPY.pricing.fr.includes(`${VISION_CREDIT_COST} crédit = 1 fiche lue + son plan de coupe`));
  assert.ok(COPY.pricing.ar.includes(`${VISION_CREDIT_COST} رصيد = 1 ديبتاج: ورقة وحدة كتقرا + مخطط التقطيع ديالها`));
  // Keep it simple: the price of lists typed in the atelier is found in the app, not in this
  // message, so prospects only read « 20 free credits » and « 1 credit = 1 sheet » (owner, 10/12/2026).
  assert.ok(!COPY.pricing.fr.includes('listes tapées'));
  assert.ok(!COPY.pricing.ar.includes('كتكتبهم'));
  assert.ok(!COPY.pricing.fr.includes(String(TYPED_LISTS_PER_CREDIT) + ' listes'));
  // Same word as the app in Arabic (« رصيد »), never « كريدي » (owner, 07/12/2026).
  assert.ok(!COPY.pricing.ar.includes('كريدي'));
  assert.ok(COPY.pricing.fr.includes(SITE_LINKS.fr));
  assert.ok(COPY.pricing.ar.includes(SITE_LINKS.ar));
  // Title, gift, what a credit buys, the packs heading, the packs, the link.
  assert.ok(lines(COPY.pricing.fr).length <= 5 + Object.keys(CREDIT_PACKS).length);
});

test('the free try after the prices is one line: the photo, sent here', () => {
  assert.match(PRICING_TRY.fr, /^📸 .*gratuitement.*Envoyez-moi ici la photo de votre fiche/);
  assert.match(PRICING_TRY.ar, /^📸 .*فابور.*صيفط ليا هنا تصويرة ورقة القياسات/);
  for (const lang of ['fr', 'ar']) assert.equal(lines(PRICING_TRY[lang]).length, 1);
  assert.doesNotMatch(PRICING_TRY.fr, JARGON_FR);
  assert.doesNotMatch(PRICING_TRY.ar, JARGON_AR);
});

test('the assistant knows the photo can be sent here, and that voice notes are heard', () => {
  for (const mode of ['coexistence', 'redirect']) {
    const prompt = buildSystemPrompt(mode);
    assert.ok(prompt.includes('ici même, dans WhatsApp, la photo de sa fiche de débit'), mode);
    assert.ok(prompt.includes('message vocal'), mode);
  }
});

test('"how it works" says to take the photo with the phone', () => {
  assert.match(COPY.howItWorks.fr, /avec votre téléphone/);
  assert.match(COPY.howItWorks.ar, /صوّر ورقة القياسات ديالك بالتيليفون/);
});

test('the assistant says "photograph it with your phone", never "scan it" (owner, 20/11/2026)', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes('« صوّرها بالتيليفون »'));
  assert.ok(prompt.includes('jamais « سكاني »'));
  assert.ok(prompt.includes('« prenez-la en photo avec votre téléphone »'));
});

test('the assistant writes for people not at ease with technology', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes("pas à l'aise avec la technologie"));
  assert.ok(prompt.includes('3 lignes courtes maximum'));
  assert.ok(!prompt.includes('5 lignes courtes maximum'));
  assert.ok(prompt.includes('une seule chose à faire'));
  assert.ok(prompt.includes('« optimisation »'));
  // The photo first; the site only when it is what the person asks about.
  assert.ok(prompt.includes("propose d'abord d'envoyer ici la photo de sa fiche"));
  assert.ok(prompt.includes("Ne donne le lien du site que si la personne parle d'inscription, de compte ou de prix"));
  assert.ok(!prompt.includes('Invite la personne à essayer, avec le lien'));
});

// adqri, 30/11/2026: the person said a screenshot can be written on, the
// assistant answered « كتوفر الوقت ديال الكتانة » (a typo for « الكتابة »,
// writing it down by hand). The prompt names the right word.
test('the assistant writes « الكتابة » for writing by hand, never « الكتانة »', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes('« الكتابة »'));
  assert.ok(prompt.includes('jamais « الكتانة »'));
});

// uclh838 and A, 10/12/2026: the assistant wrote « الأتيليه » and « الأتوليي »
// while the fixed messages named the site's workshop. One word for it, the same
// as the fixed messages: « الموقع » since 19/12/2026 (compteabdessadek, 18/12:
// « ما فهمتش شنو هي ورشة »).
test('the assistant calls the site « الموقع » in Arabic, never « الورشة » nor « الأتيليه »', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes('« الموقع »'));
  assert.ok(prompt.includes('jamais « الورشة »'));
  assert.ok(prompt.includes('ni « الأتيليه »'));
});

// compteabdessadek and Islam, 18/12/2026: a second list sent after the free
// read got « صوّرها ولا كتبها فالورشة ». « الورشة » means nothing to them
// (« ما فهمتش شنو هي ورشة »), and nothing said the site reads the same photo,
// nor that the first tries are free. Every message that sends a list to the
// site says « الموقع », and the « already read » ones say the same photo works
// there, with the free tries.
test('the messages that send a list to the site say « الموقع », never « الورشة »', () => {
  const link = 'https://qatlia.ma/w/x';
  const texts = [
    PHOTO_COPY.already('ar', link),
    PHOTO_COPY.already('ar', null),
    PHOTO_COPY.already('ar', link, true),
    PHOTO_COPY.already('ar', null, true),
    PHOTO_COPY.alreadyAgain.ar,
    PHOTO_COPY.others.ar,
    PHOTO_COPY.tooBig('ar', 120),
    PHOTO_COPY.urgent.ar,
  ];
  for (const text of texts) {
    assert.doesNotMatch(text, /الورشة/, text);
    assert.match(text, /الموقع/, text);
  }
});

test('the « already read » replies say the same photo works on the site, with the free tries', () => {
  const link = 'https://qatlia.ma/w/x';
  const ar = [
    PHOTO_COPY.already('ar', link),
    PHOTO_COPY.already('ar', null),
    PHOTO_COPY.already('ar', link, true),
    PHOTO_COPY.already('ar', null, true),
    PHOTO_COPY.alreadyAgain.ar,
  ];
  for (const text of ar) {
    assert.match(text, /بحال هنا/, text);
    // The bot's word for credits, as in the pricing message (PR #207).
    assert.ok(text.includes(`${SIGNUP_FREE_CREDITS} رصيد مجانا`), text);
    assert.doesNotMatch(text, /تجربة|كريدي|دابا/, text);
  }
  const fr = [
    PHOTO_COPY.already('fr', link),
    PHOTO_COPY.already('fr', null),
    PHOTO_COPY.already('fr', link, true),
    PHOTO_COPY.already('fr', null, true),
    PHOTO_COPY.alreadyAgain.fr,
  ];
  for (const text of fr) {
    assert.match(text, /comme ici/, text);
    assert.ok(text.includes(`${SIGNUP_FREE_CREDITS} essais gratuits`), text);
    assert.doesNotMatch(text, /crédit/i, text);
  }
});

// Islam, 18/12/2026: his second list, his plan's link expired. The whole text.
test('the « already read » reply without a link, word for word', () => {
  assert.equal(
    PHOTO_COPY.already('ar', null),
    `الورقة الأولى ديالك تقرات من قبل 👍 باش تشوف المخطط ديالها من جديد، ولا لائحة البياسات الأخرى، صوّرها فالموقع بحال هنا، ولا كتبها. دير حساب، وعندك ${SIGNUP_FREE_CREDITS} رصيد مجانا:\n👉 https://qatlia.ma/wa/atelier`,
  );
  assert.equal(
    PHOTO_COPY.already('fr', null),
    `Votre première fiche a déjà été lue 👍 Pour revoir son plan, ou pour vos autres listes de pièces, en photo ou tapées, passez par le site : ça marche comme ici. Créez votre compte, avec ${SIGNUP_FREE_CREDITS} essais gratuits :\n👉 https://qatlia.ma/wa/atelier`,
  );
  assert.equal(
    PHOTO_COPY.already('fr', null, true),
    `Vos mesures ont déjà été calculées 👍 Pour revoir leur plan, ou pour vos autres listes de pièces, en photo ou tapées, passez par le site : ça marche comme ici. Créez votre compte, avec ${SIGNUP_FREE_CREDITS} essais gratuits :\n👉 https://qatlia.ma/wa/atelier`,
  );
  assert.equal(
    PHOTO_COPY.already('fr', 'L'),
    `Votre première fiche est déjà lue 👉 L\nVos autres listes de pièces, en photo ou tapées, se font sur le site, comme ici. Créez votre compte, avec ${SIGNUP_FREE_CREDITS} essais gratuits :\n👉 https://qatlia.ma/wa/atelier`,
  );
});

// Atman Bouzaoiut, 04/12/2026: « 👍 » got « الله يحفظك أ سي محمد! ».
test('the assistant never calls the person by a first name', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes("N'appelle jamais la personne par un prénom"));
  assert.ok(prompt.includes('« خويا »'));
});

// ♥️WAliDA♥️, 04/12/2026: « 122 » alone got « tapez vos mesures dans notre atelier » and the site link.
test('incomplete measures typed here are asked again here, not sent to the workshop', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes('ne la renvoie pas vers l\'atelier du site'));
  assert.ok(prompt.includes('longueur x largeur x nombre (ex : 60x40x2)'));
  assert.ok(!prompt.includes("dis-lui qu'elle peut les taper directement dans l'atelier"));
});

// Faicel Mouzoune, 04/12/2026: « Un application » got no answer. Owner, 04/12/2026:
// the Android app comes within two weeks; until then the site, which works on a phone.
// Owner, 05/12/2026: Said Maaro and Oumnia Dekor were told « d'ici deux
// semaines »; the Play Store review gives no date.
// Relecture du 08/12/2026, owner's go: abdellah and Abd Kbir Najar were told
// « تطبيق أندرويد جاي قريب », a promise. No app is announced until it is on
// the Play Store: the site, which works on the phone.
test('asked about an app, the assistant gives the site, which works on the phone, and announces no Android app', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.doesNotMatch(prompt, /arrive bientôt|semaine/);
  assert.ok(prompt.includes("N'annonce jamais d'application Android"));
  // Named only as words not to say.
  assert.ok(prompt.includes('ni « bientôt », ni « قريب »'));
  assert.ok(prompt.includes('marche très bien sur téléphone'));
  assert.ok(prompt.includes(SITE_LINKS.fr) && prompt.includes(SITE_LINKS.ar));
});

// Relecture du 08/12/2026: « البوت راه كيقرا الورقة اللي صيفطتي دابا » (عمر),
// « ما كيقراهمش دابا » (moussa), « ودابا تقدر تخدم بالموقع » (abdellah).
// « دابا » was forbidden as a delay only; the model used it for « now ».
test('the assistant never writes « دابا », in any sense, nor calls itself « البوت »', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes("N'écris jamais « دابا », dans aucun sens"));
  assert.ok(prompt.includes('« فهاد الوقت »'));
  assert.ok(prompt.includes('Ne dis jamais « البوت »'));
  assert.ok(prompt.includes('parle de toi à la première personne'));
});

// Owner, 05/12/2026 then 11/12/2026: a dimensioned drawing gets a list
// proposed by the bot (drawing-answer.ts), never one the assistant computes;
// without it, the assistant reminds the pieces of a carcass.
test('shown a drawing or a piece of furniture, the assistant never computes the pieces itself', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes('Ne refais jamais ce calcul toi-même'));
  assert.ok(prompt.includes('les 2 côtés, le dessus et le dessous, les étagères et les portes'));
  assert.ok(!prompt.includes('le bot a besoin des pièces une par une'));
});

// Pelé Grosso, 04/12/2026: the advisor's link twice in 2 s.
test('the assistant does not write the advisor link itself when it hands over', () => {
  const prompt = buildSystemPrompt('redirect');
  assert.ok(prompt.includes('ne recopie pas le lien du conseiller dans ta réponse'));
});

// رشيد, 03/12/2026: his sheet sent again 12 days later got « الأوراق الأخرى… »:
// « the other sheets », while it was the same one.
test('a sheet read earlier whose link expired is not called « the other sheets »', () => {
  assert.doesNotMatch(PHOTO_COPY.already('ar', null), /الأوراق الأخرى/);
  assert.match(PHOTO_COPY.already('ar', null), /تقرات من قبل/);
  assert.doesNotMatch(PHOTO_COPY.already('fr', null), /suivantes/);
  assert.match(PHOTO_COPY.already('fr', null), /déjà été lue/);
});

// مراد لحموشي, 05/12/2026: his drawings, sent after his free read, got
// « الأوراق الأخرى صوّرهم فالورشة », as if the workshop read drawings. The
// workshop takes lists of pieces, photographed or typed.
test('the « already read » reply sends lists of pieces to the workshop, photographed or typed', () => {
  const link = 'https://qatlia.ma/w/x';
  for (const text of [PHOTO_COPY.already('ar', link), PHOTO_COPY.already('ar', null)]) {
    assert.match(text, /لائحة البياسات/);
    assert.match(text, /صوّرها فالموقع بحال هنا، ولا كتبها/);
    assert.doesNotMatch(text, /أوراق/);
  }
  for (const text of [PHOTO_COPY.already('fr', link), PHOTO_COPY.already('fr', null)]) {
    assert.match(text, /listes de pièces/);
    assert.match(text, /en photo ou tapées/);
  }
  assert.ok(PHOTO_COPY.already('ar', link).includes(link));
  assert.ok(PHOTO_COPY.already('fr', link).includes(link));
});

// رضوان, 08/12/2026: his typed doors, then « الورقة الأولى ديالك تقرات ».
test('after typed measurements, the « already » reply speaks of the measurements computed, never of a sheet read', () => {
  const link = 'https://qatlia.ma/w/x';
  for (const text of [PHOTO_COPY.already('ar', link, true), PHOTO_COPY.already('ar', null, true)]) {
    assert.match(text, /القياسات ديالك تحسبو/);
    assert.doesNotMatch(text, /الورقة/);
    assert.match(text, /صوّرها فالموقع بحال هنا، ولا كتبها/);
  }
  for (const text of [PHOTO_COPY.already('fr', link, true), PHOTO_COPY.already('fr', null, true)]) {
    assert.match(text, /Vos mesures/);
    assert.doesNotMatch(text, /fiche/);
    assert.match(text, /en photo ou tapées/);
  }
  assert.ok(PHOTO_COPY.already('ar', link, true).includes(link));
  assert.ok(PHOTO_COPY.already('fr', link, true).includes(link));
});

test('the missing album reply asks for the sheets one by one, in everyday words', () => {
  assert.doesNotMatch(COPY.albumMissing.fr, JARGON_FR);
  assert.doesNotMatch(COPY.albumMissing.ar, JARGON_AR);
  assert.match(COPY.albumMissing.ar, /وحدة من بعد وحدة/);
  assert.match(COPY.albumMissing.fr, /l'une après l'autre/);
  for (const lang of ['fr', 'ar']) assert.ok(lines(COPY.albumMissing[lang]).length <= 2, lang);
});
