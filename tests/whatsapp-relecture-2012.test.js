const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Relecture YCloud du 19-20/12/2026, owner's go (20/12/2026): what the bot said
// that was wrong or forbidden, now that the app is on Google Play (15/12/2026)
// and every number has its own account (19/12/2026).

const load = (rel) => loadTsModule(path.resolve(__dirname, '..', rel));
const { buildSystemPrompt, accountNote, askAssistant, cleanReply } = load('src/lib/whatsapp/assistant.ts');
const { COPY, PLAY_STORE_LINK, SITE_LINKS } = load('src/lib/whatsapp/copy.ts');
const { SIGNUP_FREE_CREDITS } = load('src/lib/billing/policy.ts');

mock.method(console, 'error', () => {});

const llmResponse = (content) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const ask = (reply, overrides = {}) =>
  askAssistant({
    history: [],
    message: 'شحل نخلص',
    model: 'test/model',
    apiKey: 'sk-test',
    fetchImpl: async () => llmResponse(JSON.stringify({ reply, handoff: false })),
    ...overrides,
  });

// Badre shop, 19/12/2026 22:22: « ما كايناش أبليكاسيون », four days after the
// app went live on Google Play.
test('the Play Store link is the app published as com.qatlia.app', () => {
  assert.equal(PLAY_STORE_LINK, 'https://play.google.com/store/apps/details?id=com.qatlia.app');
});

test('asked about an app, the assistant says yes and gives the Google Play link', () => {
  for (const mode of ['redirect', 'coexistence']) {
    const prompt = buildSystemPrompt(mode);
    assert.ok(prompt.includes(PLAY_STORE_LINK), mode);
    assert.ok(prompt.includes('Google Play'), mode);
    assert.doesNotMatch(prompt, /N'annonce jamais d'application Android/, mode);
    // The site still works on a phone, and on an iPhone it is the only way.
    assert.ok(prompt.includes('marche très bien sur téléphone'), mode);
    assert.ok(prompt.includes(SITE_LINKS.fr) && prompt.includes(SITE_LINKS.ar), mode);
    assert.ok(prompt.includes('iPhone'), mode);
  }
});

// 🌓🌓🌓, 20/12/2026 00:22: « صوّر ليا ورقة القياسات ديالك دابا نجربوها! »,
// forbidden by the prompt since 08/12/2026. The model still writes it: the
// reply is cleaned before it goes out.
test('« دابا » is taken out of a reply, the sentence kept', () => {
  assert.equal(cleanReply('صوّر ليا ورقة القياسات ديالك دابا نجربوها!'), 'صوّر ليا ورقة القياسات ديالك نجربوها!');
  assert.equal(cleanReply('ودابا تقدر تخدم بالموقع'), 'وتقدر تخدم بالموقع');
  assert.equal(cleanReply('دابا، صيفط ليا الورقة'), 'صيفط ليا الورقة');
  assert.equal(cleanReply('صيفطها ليا دابا.'), 'صيفطها ليا.');
  assert.equal(cleanReply('سطر واحد دابا\nسطر جوج'), 'سطر واحد\nسطر جوج');
});

test('a reply without « دابا » is left exactly as it was', () => {
  for (const text of ['Voulez-vous parler à un conseiller ?', 'خويا، صوّرها بالتيليفون  وصيفطها ليا هنا !', 'مدابا كلمة أخرى']) {
    assert.equal(cleanReply(text), text);
  }
});

test('askAssistant sends the cleaned reply', async () => {
  const answer = await ask('كل ورقة كتصورها كتاكل 1 رصيد.\nصوّر ليا ورقة القياسات ديالك دابا نجربوها!');
  assert.equal(answer.reply, 'كل ورقة كتصورها كتاكل 1 رصيد.\nصوّر ليا ورقة القياسات ديالك نجربوها!');
});

// a, 19/12/2026 23:59: « Ina hsb » got « إلا بغيتي تحلو، كتب ليا غير «حسابي» ».
// Owner, 19/12/2026: « il click seulement », nobody types a word.
test('in account mode the assistant never asks to type a word, and answers a question about the account with the link', () => {
  for (const balance of [19, 0, null]) {
    const note = accountNote(balance);
    assert.ok(note.includes('Ne lui demande jamais de taper un mot'), String(balance));
    for (const word of ['حسابي', 'دخول', 'connexion']) assert.ok(note.includes(`« ${word} »`), `${balance} ${word}`);
    assert.ok(note.includes('quel compte'), String(balance));
  }
});

// Seven times on 19-20/12/2026: « 20 رصيد مجانا ملي كتسجل », while the account
// is now made by the first sheet sent here, with nothing to sign up for.
test('the prices say the free رصيد are to start with, not at sign-up', () => {
  assert.ok(COPY.pricing.ar.includes(`${SIGNUP_FREE_CREDITS} رصيد مجانا باش تبدا`));
  assert.ok(COPY.pricing.fr.includes(`${SIGNUP_FREE_CREDITS} crédits gratuits pour commencer`));
  assert.doesNotMatch(COPY.pricing.ar, /كتسجل/);
  assert.doesNotMatch(COPY.pricing.fr, /inscription/);
});
