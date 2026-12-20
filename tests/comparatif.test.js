const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// The software comparison pages, in French (/comparatif-logiciels-plan-de-coupe),
// English and Arabic (2026-12-10, Rawaj's texts): each FAQ JSON-LD is the
// visible FAQ word for word, every QatliA price comes from the billing
// catalog, and the three pages are in the sitemap, canonical on themselves
// and linked to each other by hreflang.

const comparatif = loadTsModule('src/lib/comparatif.ts');
const prices = loadTsModule('src/lib/comparatif-prices.ts');
const seo = loadTsModule('src/lib/seo.ts');
const { CREDIT_PACKS, PACK_IDS } = loadTsModule('src/lib/billing/catalog.ts');
const { SIGNUP_FREE_CREDITS } = loadTsModule('src/lib/billing/policy.ts');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const VIEW = 'src/components/comparatif/ComparatifView.tsx';
const PAGES = {
  fr: 'src/app/(site)/comparatif-logiciels-plan-de-coupe/page.tsx',
  en: 'src/app/(en)/en/cut-list-software-comparison/page.tsx',
  ar: 'src/app/(ar)/ar/cut-list-software-comparison/page.tsx',
};
const LOCALES = ['fr', 'en', 'ar'];

/** Every sentence a page shows in one language, the FAQ of both card states included. */
function allTexts(locale) {
  const c = comparatif.COMPARATIF_CONTENTS[locale];
  const rich = (line) => `${line.strong ?? ''}${line.text}`;
  return [
    comparatif.COMPARATIF_TITLES[locale],
    comparatif.COMPARATIF_DESCRIPTIONS[locale],
    c.intro,
    ...c.howToRead.paragraphs,
    ...c.table.rows.flatMap((row) => [row.label, row.qatlia === 'price' ? '' : rich(row.qatlia), row.cutlist, row.maxcut, row.opticut]),
    c.table.note,
    c.photo.lead,
    ...c.photo.items,
    c.photo.conclusion,
    ...c.competitors.entries.flatMap((entry) => entry.items),
    ...c.choose.items.map(rich),
    c.qatlia.intro,
    ...c.qatlia.items.map(rich),
    ...c.audience.items,
    c.audience.note,
    c.pricing.intro,
    c.cta.body,
    c.footnote,
    ...[true, false].flatMap((cardShown) => [
      comparatif.comparatifPayment(cardShown, locale),
      ...comparatif.comparatifFaq(cardShown, locale).flatMap((entry) => [entry.question, entry.answer]),
    ]),
    prices.qatliaPriceCell('MAD', locale),
  ];
}

test('each page is served at its path, listed in the sitemap, canonical on itself', () => {
  assert.equal(comparatif.COMPARATIF_PATH, '/comparatif-logiciels-plan-de-coupe');
  assert.deepEqual(comparatif.COMPARATIF_PATHS, {
    fr: '/comparatif-logiciels-plan-de-coupe',
    en: '/en/cut-list-software-comparison',
    ar: '/ar/cut-list-software-comparison',
  });
  for (const locale of LOCALES) {
    const file = PAGES[locale];
    assert.ok(fs.existsSync(path.join(__dirname, '..', file)), file);
    assert.match(read(file), new RegExp(`comparatifPageMetadata\\('${locale}'\\)`));
    assert.match(read(file), new RegExp(`<ComparatifView locale="${locale}" />`));
    assert.ok(seo.PUBLIC_ROUTES.includes(comparatif.COMPARATIF_PATHS[locale]), locale);
    const metadata = comparatif.comparatifMetadata(locale);
    assert.equal(metadata.alternates.canonical, comparatif.COMPARATIF_PATHS[locale]);
    assert.equal(metadata.title, comparatif.COMPARATIF_TITLES[locale]);
    const { length } = metadata.description;
    assert.ok(length >= 50 && length <= 160, `${locale}: ${length} characters`);
  }
  assert.equal(comparatif.comparatifMetadata('fr').title, 'Logiciels de plan de coupe : lequel choisir en 2026 ?');
});

test('the three pages name each other in hreflang, French as the default', () => {
  for (const locale of LOCALES) {
    assert.deepEqual(comparatif.comparatifMetadata(locale).alternates.languages, {
      fr: '/comparatif-logiciels-plan-de-coupe',
      en: '/en/cut-list-software-comparison',
      ar: '/ar/cut-list-software-comparison',
      'x-default': '/comparatif-logiciels-plan-de-coupe',
    });
  }
  assert.equal(comparatif.comparatifMetadata('en').openGraph.locale, 'en_US');
  assert.equal(comparatif.comparatifMetadata('ar').openGraph.locale, 'ar_MA');
});

test('each FAQPage JSON-LD is its visible FAQ, word for word, in its language', () => {
  for (const locale of LOCALES) {
    for (const cardShown of [true, false]) {
      const visible = comparatif.comparatifFaq(cardShown, locale);
      const blocks = comparatif.comparatifJsonLd(visible, locale);
      const faq = blocks.find((block) => block['@type'] === 'FAQPage');
      assert.deepEqual(
        faq.mainEntity.map((entry) => [entry.name, entry.acceptedAnswer.text]),
        visible.map((entry) => [entry.question, entry.answer])
      );
      assert.equal(faq.inLanguage, locale);
      assert.equal(faq.url, `https://qatlia.ma${comparatif.COMPARATIF_PATHS[locale]}`);
      assert.equal(visible.length, 7);
      const crumbs = blocks.find((block) => block['@type'] === 'BreadcrumbList').itemListElement;
      assert.equal(crumbs[0].item, `https://qatlia.ma${seo.LANDING_PATHS[locale]}`);
    }
  }
  // The view renders the same list it gives the JSON-LD, not a copy of it.
  const view = read(VIEW);
  assert.match(view, /const faq = comparatifFaq\(cardShown, locale\);/);
  assert.match(view, /comparatifJsonLd\(faq, locale\)/);
  assert.match(view, /\{faq\.map\(/);
});

test('the pack table shows the catalog prices in MAD, EUR and USD side by side', () => {
  const rows = prices.comparatifPackRows('fr');
  assert.deepEqual(
    rows.map((row) => [row.name, row.credits, row.mad, row.eur, row.usd]),
    [
      ['Découverte', 30, '50 DH', '4,99 €', '$4.99'],
      ['Artisan', 80, '100 DH', '9,99 €', '$9.99'],
      ['Atelier Pro', 200, '200 DH', '19,99 €', '$19.99'],
      ['Atelier Max', 400, '300 DH', '29,99 €', '$29.99'],
    ]
  );
  assert.deepEqual(rows.map((row) => row.credits), PACK_IDS.map((id) => CREDIT_PACKS[id].credits));
  // The other languages name the packs as /credits does there.
  assert.deepEqual(prices.comparatifPackRows('en').map((row) => row.name), ['Starter', 'Craftsman', 'Pro Workshop', 'Workshop Max']);
  assert.deepEqual(prices.comparatifPackRows('ar').map((row) => row.name), [
    'باقة الانطلاق',
    'باقة الصانع',
    'باقة الورشة الاحترافية',
    'باقة الورشة القصوى',
  ]);
  for (const locale of ['en', 'ar']) {
    assert.deepEqual(
      prices.comparatifPackRows(locale).map((row) => [row.mad, row.eur, row.usd]),
      rows.map((row) => [row.mad, row.eur, row.usd])
    );
  }
});

test('the QatliA price cell follows the currency, in the page language', () => {
  assert.equal(prices.qatliaPriceCell('MAD'), `${SIGNUP_FREE_CREDITS} crédits offerts à l'inscription, puis packs à achat unique : 50 DH à 300 DH`);
  assert.match(prices.qatliaPriceCell('EUR', 'fr'), /4,99 € à 29,99 €$/);
  assert.match(prices.qatliaPriceCell('USD', 'fr'), /\$4\.99 à \$29\.99$/);
  assert.equal(prices.qatliaPriceCell('USD', 'en'), `${SIGNUP_FREE_CREDITS} free credits at sign-up, then one-off packs: $4.99 to $29.99`);
  assert.equal(prices.qatliaPriceCell('MAD', 'ar'), `${SIGNUP_FREE_CREDITS} رصيدًا مجانيًا عند التسجيل، ثم باقات تُشترى مرة واحدة: من 50 DH إلى 300 DH`);
  // Before the visitor's currency is known (and without JavaScript): dirhams in French
  // and Arabic, dollars in English, as the home pages.
  assert.deepEqual(prices.COMPARATIF_DEFAULT_CURRENCY, { fr: 'MAD', ar: 'MAD', en: 'USD' });
  for (const [locale, currency] of Object.entries(prices.COMPARATIF_DEFAULT_CURRENCY)) {
    assert.equal(currency, seo.LANDING_CURRENCY[locale], locale);
  }
  assert.match(read('src/components/comparatif/QatliaPriceCell.tsx'), /currency \?\? COMPARATIF_DEFAULT_CURRENCY\[locale\]/);
  assert.match(read(VIEW), /<QatliaPriceCell locale=\{locale\} \/>/);
});

test('no page claims to be the only or the best', () => {
  const BANNED = /\b(?:la seule|le seul|n°\s?1|number one|the only|the best|le meilleur|la meilleure)\b|الوحيد|الأفضل/i;
  for (const locale of LOCALES) {
    for (const text of allTexts(locale)) {
      // The French FAQ asks « QatliA est-il le seul… ? » and answers « Non. »
      if (text === 'QatliA est-il le seul à lire une photo de fiche ?') continue;
      assert.doesNotMatch(text, BANNED, `${locale}: ${text}`);
    }
  }
});

test('the pages name only the ways to pay that the credits page offers', () => {
  const CARD = { fr: /carte|Apple Pay|Google Pay/i, en: /card|Apple Pay|Google Pay/i, ar: /البطاقة|Apple Pay|Google Pay/ };
  for (const locale of LOCALES) {
    for (const cardShown of [true, false]) {
      const payment = comparatif.comparatifPayment(cardShown, locale);
      const faq = comparatif.comparatifFaq(cardShown, locale);
      const paying = faq[faq.length - 1];
      // Wafacash is hidden on /credits (src/lib/billing/payment-methods.ts).
      for (const line of [payment, ...faq.map((entry) => entry.answer)]) assert.doesNotMatch(line, /wafa/i, line);
      // « sans carte bancaire » at sign-up stays true either way: only the payment lines are checked.
      for (const line of [payment, paying.answer]) {
        if (!cardShown) assert.doesNotMatch(line, CARD[locale], `${locale}: ${line}`);
      }
      // \s: the Arabic line keeps « Cash Plus » on one line with a non-breaking space.
      assert.match(payment, /Cash\sPlus/);
      assert.equal(CARD[locale].test(payment), cardShown, `${locale}: ${payment}`);
    }
  }
  assert.equal(comparatif.comparatifFaq(true, 'fr').at(-1).question, 'Peut-on payer en dirhams ?');
  // The view reads the same switch as /credits, from the environment.
  assert.match(read(VIEW), /cardPaymentShown\(process\.env\.CARD_PAYMENT_SHOWN\)/);
  assert.match(read(VIEW), /comparatifPayment\(cardShown, locale\)/);
});

test('the ICE is claimed for the quote only: the cut-plan PDF does not print it', () => {
  const ice = (locale) => comparatif.COMPARATIF_CONTENTS[locale].qatlia.items.find((item) => /ICE/.test(item.text)).text;
  assert.match(ice('fr'), /ICE et IF en plus sur le devis/);
  assert.match(ice('en'), /\(ICE, IF\) on the quotation too/);
  assert.match(ice('ar'), /\(ICE و IF\) على عرض السعر أيضًا/);
  // The PDF's drawing lives in cut-plan-pdf.ts since 20/12/2026.
  assert.doesNotMatch(read('src/lib/exports/cut-plan-pdf.ts'), /\bice\b/i);
});

test('the quote line names the three ways to price labour (PR #205)', () => {
  const quote = (locale) => comparatif.COMPARATIF_CONTENTS[locale].qatlia.items.at(-1).text;
  assert.match(quote('fr'), /forfait, au mètre de coupe ou par panneau/);
  assert.match(quote('en'), /flat fee, per metre of cut or per panel/);
  assert.match(quote('ar'), /مبلغ ثابت، أو بحسب متر القطع، أو على كل لوح/);
});

test('the Arabic page is in standard Arabic: no darija, no gallicisms', () => {
  const DARIJA = /ديال|كتقرا|بلاش|صافي|بانو|الشوت|السينتة|البلان|الديبتاج|كريدي/;
  for (const text of allTexts('ar')) assert.doesNotMatch(text, DARIJA, text);
  assert.match(comparatif.COMPARATIF_CONTENTS.ar.qatlia.intro, /كاطليا/);
});

test('each home page links to the comparison in its own language', () => {
  const landing = read('src/app/landing-page.tsx');
  assert.match(landing, /<Link href=\{COMPARATIF_PATHS\[comparatifLocale\]\}/);
  assert.match(landing, /\{COMPARATIF_LINK_LABELS\[comparatifLocale\]\}/);
  const { COMPARATIF_LINK_LABELS } = loadTsModule('src/lib/comparatif-path.ts');
  assert.deepEqual(Object.keys(COMPARATIF_LINK_LABELS).sort(), ['ar', 'en', 'fr']);
});
