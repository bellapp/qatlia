const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// What search engines and AI assistants read about QatliA: the landing FAQ
// (also its FAQPage JSON-LD), /llms.txt and the IndexNow key. Every price,
// credit count and free allowance must be the one the code really applies.

const PROJECT_ROOT = path.resolve(__dirname, '..');
const read = (relPath) => fs.readFileSync(path.join(PROJECT_ROOT, relPath), 'utf8');

const seo = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/seo.ts'));
const faq = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/landing-faq.ts'));
const { CREDIT_PACKS, PACK_IDS } = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/billing/catalog.ts'));
const { SIGNUP_FREE_CREDITS } = loadTsModule(path.join(PROJECT_ROOT, 'src/lib/billing/policy.ts'));
const { catalogs } = loadTsModule(path.join(PROJECT_ROOT, 'src/i18n/index.ts'));

const POSITIONING = 'QatliA transforme la photo d’une fiche de débit manuscrite en plan de coupe : mesures et chants lus automatiquement, en français et en arabe.';
// Superlatives no one can check (other tools also read a photographed list).
const BANNED = /\b(?:la seule|le seul|the only|n°\s?1|number one|le meilleur|la meilleure)\b|الوحيد/i;

function faqEntries(locale) {
  return seo.landingJsonLd(locale).find((block) => block['@type'] === 'FAQPage').mainEntity;
}

test('the FAQ shows every faq2 question exactly once', () => {
  const keys = Object.keys(catalogs.fr.faq2).filter((k) => /^q\d+$/.test(k)).map((k) => Number(k.slice(1)));
  assert.deepEqual([...faq.FAQ_ORDER].sort((a, b) => a - b), keys.sort((a, b) => a - b));
});

for (const locale of ['fr', 'ar', 'en']) {
  test(`the ${locale} FAQPage JSON-LD has every question, with its values filled in`, () => {
    const entries = faqEntries(locale);
    assert.equal(entries.length, faq.FAQ_ORDER.length);
    for (const entry of entries) {
      assert.ok(entry.name && entry.acceptedAnswer.text, 'empty question or answer');
      assert.doesNotMatch(`${entry.name} ${entry.acceptedAnswer.text}`, /\{\w+\}/, 'placeholder left in the JSON-LD');
    }
  });
}

test('the price answer quotes the catalog packs in the page currency, and the free allowance', () => {
  const credits = PACK_IDS.map((id) => CREDIT_PACKS[id].credits).join(' / ');
  // The French and Arabic pages quote dirhams; the English one dollars, as charged.
  const expected = {
    fr: { prices: PACK_IDS.map((id) => CREDIT_PACKS[id].priceMAD).join(' / '), unit: 'MAD' },
    ar: { prices: PACK_IDS.map((id) => CREDIT_PACKS[id].priceMAD).join(' / '), unit: 'درهم' },
    en: { prices: PACK_IDS.map((id) => CREDIT_PACKS[id].priceUSD.toFixed(2)).join(' / '), unit: 'USD' },
  };
  for (const [locale, { prices, unit }] of Object.entries(expected)) {
    const answer = faqEntries(locale).map((e) => e.acceptedAnswer.text).find((text) => text.includes(prices));
    assert.ok(answer, `${locale}: no answer quotes ${prices}`);
    assert.ok(answer.includes(unit), `${locale}: the prices are not in ${unit}`);
    assert.doesNotMatch(answer, locale === 'en' ? /MAD|dirham/ : /USD|\$/, `${locale}: wrong currency in ${answer}`);
    assert.ok(answer.includes(credits), `${locale}: the credits are not ${credits}`);
    assert.ok(answer.includes(String(SIGNUP_FREE_CREDITS)), `${locale}: the free allowance is not ${SIGNUP_FREE_CREDITS}`);
  }
});

test('in any currency, the FAQ prices are the ones charged, with their unit', () => {
  assert.deepEqual(faq.faqVars('fr', 'EUR'), {
    prices: PACK_IDS.map((id) => CREDIT_PACKS[id].priceEUR.toFixed(2).replace('.', ',')).join(' / '),
    unit: 'EUR',
    credits: PACK_IDS.map((id) => CREDIT_PACKS[id].credits).join(' / '),
    free: SIGNUP_FREE_CREDITS,
  });
  assert.equal(faq.faqVars('ar', 'USD').unit, 'دولار');
  assert.equal(seo.LANDING_CURRENCY.en, 'USD');
  assert.equal(seo.LANDING_CURRENCY.fr, 'MAD');
  assert.match(read('src/app/(en)/en/page.tsx'), /serverCurrency=\{LANDING_CURRENCY\.en\}/);
});

test('the handwritten-sheet answer opens with the positioning sentence', () => {
  assert.ok(catalogs.fr.faq2.a8.includes(POSITIONING));
});

test('no FAQ answer, description or llms.txt claims to be the only or the best', () => {
  const texts = [read('public/llms.txt'), seo.SITE_DESCRIPTION, seo.AR_DESCRIPTION, seo.EN_DESCRIPTION];
  for (const locale of ['fr', 'en', 'ar']) {
    texts.push(...Object.values(catalogs[locale].faq2), catalogs[locale].features.subtitle);
  }
  for (const text of texts) assert.doesNotMatch(text, BANNED, text);
});

test('the meta descriptions stay within 50–160 characters', () => {
  for (const description of [seo.SITE_DESCRIPTION, seo.AR_DESCRIPTION, seo.EN_DESCRIPTION]) {
    assert.ok(description.length >= 50 && description.length <= 160, `${description.length} characters: ${description}`);
  }
});

test('the descriptions, the JSON-LD and llms.txt do not limit QatliA to Morocco', () => {
  for (const description of [seo.SITE_DESCRIPTION, seo.AR_DESCRIPTION, seo.EN_DESCRIPTION]) {
    assert.doesNotMatch(description, /Maroc|Morocco|المغرب/, description);
  }
  for (const locale of ['fr', 'ar', 'en']) {
    const organization = seo.landingJsonLd(locale).find((block) => block['@type'] === 'Organization');
    assert.equal(organization.areaServed, undefined, locale);
  }
  assert.doesNotMatch(read('public/llms.txt'), /menuiserie au Maroc/);
});

test('llms.txt quotes the real prices, credits and free allowance', () => {
  const llms = read('public/llms.txt');
  const prices = PACK_IDS.map((id) => CREDIT_PACKS[id].priceMAD);
  const credits = PACK_IDS.map((id) => CREDIT_PACKS[id].credits);
  assert.ok(llms.includes(`${prices.slice(0, -1).join(', ')} ou ${prices.at(-1)} MAD`), 'pack prices differ from the catalog');
  // Outside Morocco the prices are in dollars (owner, 2026-12-06), written the French way.
  const usd = PACK_IDS.map((id) => String(CREDIT_PACKS[id].priceUSD).replace('.', ',')).join(' / ');
  assert.ok(llms.includes(`Hors du Maroc : ${usd} USD`), 'dollar prices differ from the catalog');
  assert.ok(llms.includes(`${credits.slice(0, -1).join(', ')} ou ${credits.at(-1)} crédits`), 'pack credits differ from the catalog');
  assert.ok(llms.includes(`${SIGNUP_FREE_CREDITS} crédits offerts`), 'free allowance differs from the policy');
  assert.ok(llms.includes(POSITIONING.replace(/’/g, "'")), 'positioning sentence missing');
});

test('the English landing is served at /en, listed in the sitemap and in every hreflang', () => {
  assert.equal(seo.LANDING_PATHS.en, '/en');
  assert.deepEqual(seo.LANDING_ALTERNATES, { fr: '/', 'ar-MA': '/ar', ar: '/ar-sa', en: '/en', 'x-default': '/' });
  assert.ok(seo.PUBLIC_ROUTES.includes('/en'));
  for (const file of ['src/app/(site)/page.tsx', 'src/app/(ar)/ar/page.tsx', 'src/app/(ar-sa)/ar-sa/page.tsx', 'src/app/(en)/en/page.tsx']) {
    assert.match(read(file), /languages: LANDING_ALTERNATES/, file);
  }
  assert.match(read('src/app/(en)/en/page.tsx'), /canonical: LANDING_PATHS\.en/);
  assert.match(read('public/llms.txt'), /\[Accueil en anglais\]\(https:\/\/qatlia\.ma\/en\)/);
});

test('the English JSON-LD is in English: its application, its FAQ, no French offers', () => {
  const blocks = seo.landingJsonLd('en');
  const app = blocks.find((block) => block['@type'] === 'WebApplication');
  assert.equal(app.inLanguage, 'en');
  assert.equal(app.url, 'https://qatlia.ma/en');
  assert.equal(app.description, seo.EN_DESCRIPTION);
  assert.equal(app.offers, undefined);
  assert.deepEqual(app.featureList.slice(0, 2), [catalogs.en.steps.one.title, catalogs.en.features.kerf.title]);
  const faqBlock = blocks.find((block) => block['@type'] === 'FAQPage');
  assert.equal(faqBlock.inLanguage, 'en');
  assert.equal(faqBlock.mainEntity[0].name, catalogs.en.faq2[`q${faq.FAQ_ORDER[0]}`]);
});

test('the IndexNow key file holds the key the script sends', () => {
  const key = read('scripts/indexnow.mjs').match(/const KEY = '([0-9a-f]{32})'/)[1];
  assert.equal(read(`public/${key}.txt`).trim(), key);
});

test('every sameAs profile is an https URL without tracking parameters', () => {
  for (const url of seo.SAME_AS) {
    assert.match(url, /^https:\/\/[^?#]+$/);
  }
});
