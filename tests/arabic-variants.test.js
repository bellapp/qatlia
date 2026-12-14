const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// Two Arabics (owner, 2026-12-14): the Gulf boost landed on /ar, written for
// Morocco (« الديبيتاج », the Moroccan flag, « المغرب » in the footer), and
// nobody touched the page. /ar stays Morocco's, its storefront in darija;
// /ar-sa is standard Arabic for the other Arab countries. The app itself
// speaks the standard `ar` catalog in both.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const i18n = loadTsModule(path.join(ROOT, 'src/i18n/index.ts'));
const { arMa } = loadTsModule(path.join(ROOT, 'src/i18n/messages/ar-ma.ts'));
const seo = loadTsModule(path.join(ROOT, 'src/lib/seo.ts'));
const { recordingAllowed } = loadTsModule(path.join(ROOT, 'src/lib/analytics.ts'));
const { STORE_APP_REDIRECTS } = loadTsModule(path.join(ROOT, 'src/lib/store-app.ts'));

function leaves(node, prefix = '') {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string' ? [[`${prefix}${key}`, value]] : leaves(value, `${prefix}${key}.`)
  );
}
const lookup = (catalog, key) => key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), catalog);
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('every darija string replaces an existing key, with the same placeholders, in Arabic script', () => {
  const entries = leaves(arMa);
  assert.ok(entries.length > 0);
  for (const [key, text] of entries) {
    const standard = lookup(i18n.catalogs.ar, key);
    assert.equal(typeof standard, 'string', `${key} does not exist in the catalog`);
    assert.deepEqual(placeholders(text), placeholders(lookup(i18n.catalogs.fr, key)), key);
    assert.match(text, /[؀-ۿ]/, `${key} is not written in Arabic script`);
  }
});

test('/ar reads the darija strings, /ar-sa and the app the standard ones', () => {
  assert.match(i18n.translate('ar', 'hero.titleHighlight', undefined, 'ma'), /الديبيتاج/);
  assert.doesNotMatch(i18n.translate('ar', 'hero.titleHighlight', undefined, 'std'), /الديبيتاج/);
  assert.doesNotMatch(i18n.translate('ar', 'hero.titleHighlight'), /الديبيتاج/);
  // A key darija does not rewrite is the standard one.
  assert.equal(i18n.translate('ar', 'hero.badge', undefined, 'ma'), i18n.translate('ar', 'hero.badge', undefined, 'std'));
  // The variant changes nothing outside Arabic.
  assert.equal(i18n.translate('fr', 'hero.titleHighlight', undefined, 'ma'), i18n.translate('fr', 'hero.titleHighlight'));
});

test('the standard Arabic storefront does not speak to Morocco', () => {
  for (const key of ['hero.titleHighlight', 'footer.tagline', 'faq2.q7', 'faq2.a7']) {
    const text = i18n.translate('ar', key, undefined, 'std');
    assert.doesNotMatch(text, /المغرب|الديبيتاج|بالدرهم|الأثمنة/, key);
  }
  const faq = seo.landingJsonLd('ar-sa').find((block) => block['@type'] === 'FAQPage');
  assert.equal(faq.inLanguage, 'ar');
  assert.doesNotMatch(JSON.stringify(faq), /في المغرب/);
  const moroccanFaq = seo.landingJsonLd('ar').find((block) => block['@type'] === 'FAQPage');
  assert.equal(moroccanFaq.inLanguage, 'ar-MA');
  assert.match(JSON.stringify(moroccanFaq), /في المغرب/);
});

test('each Arabic page pins its own Arabic, and prices the standard one in dollars', () => {
  assert.match(read('src/app/(ar)/layout.tsx'), /<ClientShell pinnedLocale="ar" pinnedVariant="ma">/);
  assert.match(read('src/app/(ar-sa)/layout.tsx'), /<ClientShell pinnedLocale="ar" pinnedVariant="std">/);
  assert.match(read('src/app/(ar-sa)/layout.tsx'), /locale: "ar_SA"/);
  const page = read('src/app/(ar-sa)/ar-sa/page.tsx');
  assert.match(page, /canonical: LANDING_PATHS\['ar-sa'\], languages: LANDING_ALTERNATES/);
  assert.match(page, /serverCurrency=\{LANDING_CURRENCY\['ar-sa'\]\}/);
  assert.equal(seo.LANDING_CURRENCY['ar-sa'], 'USD');
  assert.equal(seo.LANDING_CURRENCY.ar, 'MAD');
  assert.ok(seo.PUBLIC_ROUTES.includes('/ar-sa'));
  assert.deepEqual(i18n.ARABIC_VARIANT_HOMES, { ma: '/ar', std: '/ar-sa' });
});

test('the switcher offers both Arabics and sends each to its own page', () => {
  const provider = read('src/components/LocaleProvider.tsx');
  assert.match(provider, /l === 'ar' \? \['ary', 'ar'\] : \[l\]/);
  assert.match(provider, /if \(next === 'ary'\) setLocale\('ar', 'ma'\);\s*else if \(next === 'ar'\) setLocale\('ar', 'std'\);/);
  assert.match(provider, /window\.location\.assign\(arabic \? ARABIC_VARIANT_HOMES\[arabic\] : DEFAULT_LOCALE_HOME\)/);
  assert.equal(i18n.translate('ar', 'language.ary'), 'الدارجة');
  assert.equal(i18n.translate('fr', 'language.ary'), 'darija');
  // A stored « ar » with no variant is a Moroccan account.
  assert.equal(i18n.DEFAULT_ARABIC_VARIANT, 'ma');
});

test('/ar-sa is recorded like /ar, and hidden from the Play Store app like /ar', () => {
  assert.equal(recordingAllowed('/ar-sa'), true);
  assert.equal(STORE_APP_REDIRECTS['/ar-sa'], '/atelier');
});
