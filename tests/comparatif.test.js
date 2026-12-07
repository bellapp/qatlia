const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// The software comparison page (/comparatif-logiciels-plan-de-coupe): its FAQ
// JSON-LD is the visible FAQ word for word, every QatliA price comes from the
// billing catalog, and the page is in the sitemap with its own canonical.

const comparatif = loadTsModule('src/lib/comparatif.ts');
const prices = loadTsModule('src/lib/comparatif-prices.ts');
const seo = loadTsModule('src/lib/seo.ts');
const { CREDIT_PACKS, PACK_IDS } = loadTsModule('src/lib/billing/catalog.ts');
const { SIGNUP_FREE_CREDITS } = loadTsModule('src/lib/billing/policy.ts');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const PAGE = 'src/app/(site)/comparatif-logiciels-plan-de-coupe/page.tsx';

test('the page is served at its path, listed in the sitemap, canonical on itself', () => {
  assert.equal(comparatif.COMPARATIF_PATH, '/comparatif-logiciels-plan-de-coupe');
  assert.ok(fs.existsSync(path.join(__dirname, '..', PAGE)));
  assert.ok(seo.PUBLIC_ROUTES.includes(comparatif.COMPARATIF_PATH));
  const metadata = comparatif.comparatifMetadata();
  assert.equal(metadata.alternates.canonical, comparatif.COMPARATIF_PATH);
  assert.equal(metadata.title, 'Logiciels de plan de coupe : lequel choisir en 2026 ?');
  const { length } = metadata.description;
  assert.ok(length >= 50 && length <= 160, `${length} characters`);
});

test('the FAQPage JSON-LD is the visible FAQ, word for word', () => {
  const faq = comparatif.comparatifJsonLd().find((block) => block['@type'] === 'FAQPage');
  assert.deepEqual(
    faq.mainEntity.map((entry) => [entry.name, entry.acceptedAnswer.text]),
    comparatif.COMPARATIF_FAQ.map((entry) => [entry.question, entry.answer])
  );
  // The page renders the same list, not a copy of it.
  assert.match(read(PAGE), /COMPARATIF_FAQ\.map\(/);
  assert.equal(comparatif.COMPARATIF_FAQ.length, 7);
});

test('the pack table shows the catalog prices in MAD, EUR and USD side by side', () => {
  const rows = prices.comparatifPackRows();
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
});

test('the QatliA price cell follows the currency, dirhams by default', () => {
  assert.equal(prices.qatliaPriceCell('MAD'), `${SIGNUP_FREE_CREDITS} crédits offerts à l'inscription, puis packs à achat unique : 50 DH à 300 DH`);
  assert.match(prices.qatliaPriceCell('EUR'), /4,99 € à 29,99 €$/);
  assert.match(prices.qatliaPriceCell('USD'), /\$4\.99 à \$29\.99$/);
  // Before the visitor's currency is known (and without JavaScript): dirhams.
  assert.match(read('src/components/comparatif/QatliaPriceCell.tsx'), /currency \?\? 'MAD'/);
});

test('no answer, title or description claims to be the only or the best', () => {
  const BANNED = /\b(?:la seule|n°\s?1|number one|le meilleur|la meilleure)\b/i;
  const texts = [comparatif.COMPARATIF_TITLE, comparatif.COMPARATIF_DESCRIPTION, ...comparatif.COMPARATIF_FAQ.map((entry) => entry.answer)];
  for (const text of texts) assert.doesNotMatch(text, BANNED, text);
});

test('the page names only the ways to pay that the credits page offers', () => {
  const { CARD_PAYMENT_SHOWN } = loadTsModule('src/lib/billing/payment-methods.ts');
  const lines = [comparatif.COMPARATIF_CONTENT.pricing.payment, ...comparatif.COMPARATIF_FAQ.map((entry) => entry.answer)];
  for (const line of lines) {
    // Wafacash is hidden on /credits (src/lib/billing/payment-methods.ts).
    assert.doesNotMatch(line, /wafa/i, line);
    if (!CARD_PAYMENT_SHOWN) assert.doesNotMatch(line, /carte|Apple Pay|Google Pay/i, line);
  }
  assert.match(comparatif.COMPARATIF_CONTENT.pricing.payment, /Cash Plus/);
});

test('the ICE is claimed for the quote only: the cut-plan PDF does not print it', () => {
  const line = comparatif.COMPARATIF_CONTENT.qatlia.items.find((item) => /ICE/.test(item.text));
  assert.match(line.text, /ICE et IF en plus sur le devis/);
  assert.doesNotMatch(read('src/app/api/export-pdf/route.ts'), /\bice\b/i);
});

test('the French home footer links to the comparison', () => {
  assert.match(read('src/app/landing-page.tsx'), /locale === 'fr' && \(\s*<Link href=\{COMPARATIF_PATH\}/);
});
