const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// The Android app is on Google Play since 2026-12-15 (owner: « que les gens
// sachent que l'application Android est disponible »). The landing offers it to
// visitors, the account menu to the customers who go straight to the atelier.
// Inside the app itself nobody is told to download it.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** The `<a …>` opening tags that lead to the store listing. */
const storeLinks = (source) => [...source.matchAll(/<a\s+href=\{STORE_APP_URL\}[^]*?[^=]>/g)].map((m) => m[0]);

test('the store address is the listing of our own application id', () => {
  const storeApp = loadTsModule(path.join(ROOT, 'src/lib/store-app.ts'));
  assert.equal(storeApp.STORE_APP_URL, 'https://play.google.com/store/apps/details?id=com.qatlia.app');
});

test('the landing offers the app in its hero and in its footer', () => {
  const landing = read('src/app/landing-page.tsx');
  const hero = landing.slice(landing.indexOf("t('hero.ctaPrimary')"), landing.indexOf('PROOF.map'));
  const footer = landing.slice(landing.indexOf('<footer'), landing.indexOf('</footer>'));
  assert.equal(storeLinks(hero).length, 1, 'hero');
  assert.match(hero, /t\('androidApp\.cta'\)/);
  assert.equal(storeLinks(footer).length, 1, 'footer');
  assert.match(footer, /t\('androidApp\.link'\)/);
});

test('the account menu offers the app, except inside the app', () => {
  const links = storeLinks(read('src/components/AccountMenu.tsx'));
  assert.equal(links.length, 1);
  assert.match(links[0], /data-get-app=""/);
  assert.match(read('src/app/globals.css'), /html\[data-app\] \[data-get-app\]\s*\{\s*display: none !important;/);
});

test('every link to the store opens beside the site', () => {
  for (const file of ['src/app/landing-page.tsx', 'src/components/AccountMenu.tsx']) {
    for (const link of storeLinks(read(file))) {
      assert.match(link, /target="_blank"/, file);
      assert.match(link, /rel="noopener noreferrer"/, file);
    }
  }
});

test('the wording names Google Play in every language', () => {
  const expected = {
    fr: { cta: 'App Android sur Google Play', link: 'Application Android' },
    en: { cta: 'Get the app on Google Play', link: 'Android app' },
    ar: { cta: 'حمّل التطبيق من Google Play', link: 'تطبيق أندرويد' },
  };
  for (const [locale, texts] of Object.entries(expected)) {
    const messages = loadTsModule(path.join(ROOT, `src/i18n/messages/${locale}.ts`))[locale];
    // The banner under a plan has its own words (tests/android-app-offer.test.js).
    const { cta, link } = messages.androidApp;
    assert.deepEqual({ cta, link }, texts, locale);
  }
});
