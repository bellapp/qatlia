const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');
const { createMemoryDb } = require('./helpers/memory-db');
const { renderComponent } = require('./helpers/render-component');

// The Android app is offered to people who already had a plan (owner,
// 28/12/2026): a banner under the plan on the site, on Android only, closed
// for good; one message of the bot, once per number, from its second plan.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const state = { links: [], delivered: [], linkResult: 'wamid.APP' };
stubModule('@/lib/whatsapp/send', {
  sendLinkButton: async (_config, to, body, link) => {
    state.links.push({ to, body, link });
    return state.linkResult;
  },
});
stubModule('@/lib/whatsapp/deliver', {
  deliver: async (_db, _config, _waId, body, kind, buttons) => {
    state.delivered.push({ body, kind, buttons });
    return true;
  },
  describeError: (error) => String(error),
});

const { storeAppUrl } = loadTsModule('src/lib/store-app.ts');
const { shouldOfferAndroidApp, readOfferClosed, closeOffer, readAndroidCardClosed, closeAndroidCard, endAndroidOffers } =loadTsModule('src/lib/android-app-offer.ts');
const { offerAndroidApp, planOfferFor, ANDROID_APP_OFFER_KIND } = loadTsModule('src/lib/whatsapp/app-offer.ts');
const { lastBotKind } = loadTsModule('src/lib/whatsapp/store.ts');
const { APP_OFFER_COPY } = loadTsModule('src/lib/whatsapp/copy.ts');

const ANDROID = 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36';

test('each place has its own link, so Play Console tells the installs apart', () => {
  const site = new URL(storeAppUrl('site_plan'));
  assert.equal(site.searchParams.get('id'), 'com.qatlia.app');
  assert.equal(new URLSearchParams(site.searchParams.get('referrer')).get('utm_source'), 'site_plan');
  const bot = new URL(storeAppUrl('whatsapp_bot'));
  assert.equal(new URLSearchParams(bot.searchParams.get('referrer')).get('utm_source'), 'whatsapp_bot');
});

test('the banner: Android only, never inside the app, never once closed', () => {
  assert.equal(shouldOfferAndroidApp({ userAgent: ANDROID, storeApp: false, closed: false }), true);
  assert.equal(shouldOfferAndroidApp({ userAgent: IPHONE, storeApp: false, closed: false }), false);
  assert.equal(shouldOfferAndroidApp({ userAgent: WINDOWS, storeApp: false, closed: false }), false);
  assert.equal(shouldOfferAndroidApp({ userAgent: ANDROID, storeApp: true, closed: false }), false);
  assert.equal(shouldOfferAndroidApp({ userAgent: ANDROID, storeApp: false, closed: true }), false);
});

test('closing is remembered; a blocked storage never throws', () => {
  const kept = new Map();
  const storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  assert.equal(readOfferClosed(storage), false);
  closeOffer(storage);
  assert.equal(readOfferClosed(storage), true);
  const blocked = () => {
    throw new Error('blocked');
  };
  assert.equal(readOfferClosed(blocked), false);
  assert.doesNotThrow(() => closeOffer(blocked));
});

test('the banner has its link, its close button and its words in every language', () => {
  const words = {
    fr: ['Retrouvez vos plans plus vite', 'Installer', 'Fermer'],
    en: ['Open your plans faster', 'Install', 'Close'],
    ar: ['افتح مخططاتك بسرعة', 'تثبيت', 'إغلاق'],
  };
  for (const [locale, expected] of Object.entries(words)) {
    const html = renderComponent('src/components/AndroidAppBanner.tsx', 'AndroidAppBannerView', { onClose() {} }, locale);
    for (const word of expected) assert.ok(html.includes(word), `${locale}: ${word}`);
    assert.ok(html.includes('data-get-app=""'), locale);
    assert.match(html, /<a href="https:\/\/play\.google\.com[^"]*site_plan[^"]*" target="_blank" rel="noopener noreferrer"/);
  }
});

test('nothing is rendered on the server', () => {
  assert.equal(renderComponent('src/components/AndroidAppBanner.tsx', 'AndroidAppBanner', {}), '');
});

test('the atelier shows it under a plan just made by a signed-in customer', () => {
  const page = read('src/app/(site)/atelier/page.tsx');
  assert.match(page, /\{userCredits !== null && !manual && !restoredAt && !planIsStale && !planIsOutdatedHandle && !showPhotoBanner && \(\s*<>\s*<AndroidAppBanner \/>/);
  assert.ok(page.indexOf('<AndroidAppBanner />') > page.indexOf('data-testid="cut-plan-svg"'), 'below the plan');
});

// The same card as on an iPhone, on the home pages (owner, 29/12/2026): until
// then a visitor on Android had only a button to notice in the hero.
const CARD = 'src/components/AndroidInstallCard.tsx';
const memoryStorage = () => {
  const kept = new Map();
  return () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
};

test('the home card has its own link, its close button and its words in every language', () => {
  const words = {
    fr: ['Installez QatliA sur votre téléphone', 'Installer', 'Fermer'],
    en: ['Install QatliA on your phone', 'Install', 'Close'],
    ar: ['ثبّت QatliA على هاتفك', 'تثبيت', 'إغلاق'],
  };
  for (const [locale, expected] of Object.entries(words)) {
    const html = renderComponent(CARD, 'AndroidInstallCardView', { onClose() {}, onInstall() {} }, locale);
    for (const word of expected) assert.ok(html.includes(word), `${locale}: ${word}`);
    assert.ok(html.includes('data-get-app=""'), locale);
    assert.match(html, /<a href="https:\/\/play\.google\.com[^"]*site_home[^"]*" target="_blank" rel="noopener noreferrer"/);
  }
});

test('closing the home card leaves the banner under a plan; following it, or having the app, ends both', () => {
  const closed = memoryStorage();
  closeAndroidCard(closed);
  assert.equal(readAndroidCardClosed(closed), true);
  assert.equal(readOfferClosed(closed), false);

  const followed = memoryStorage();
  endAndroidOffers(followed);
  assert.equal(readAndroidCardClosed(followed), true);
  assert.equal(readOfferClosed(followed), true);
});

test('the home card is on the home pages only, and absent from the server page', () => {
  assert.equal(renderComponent(CARD, 'AndroidInstallCard', {}), '');
  assert.match(read(CARD), /isHomePage\(usePathname\(\) \?\? ''\)/);
  assert.match(read('src/components/ClientShell.tsx'), /<AndroidInstallCard \/>/);
});

// Orange is the page's main action (owner, 28/12/2026: « beaucoup d'orange pour les boutons »).
test('no install card or banner has an orange button', () => {
  for (const [file, name] of [
    [CARD, 'AndroidInstallCardView'],
    ['src/components/IphoneInstall.tsx', 'IphoneInstallCardView'],
    ['src/components/AndroidAppBanner.tsx', 'AndroidAppBannerView'],
    ['src/components/IphoneHomeScreenBanner.tsx', 'IphoneHomeScreenBannerView'],
  ]) {
    const html = renderComponent(file, name, { onClose() {}, onHow() {}, onInstall() {} });
    // The banners keep their pale orange background: only the controls are looked at.
    const controls = html.match(/<(?:a|button)\b[^>]*>/g) ?? [];
    assert.ok(controls.length >= 2, name);
    for (const control of controls) assert.doesNotMatch(control, /bg-brand-/, name);
    assert.ok(controls.some((control) => /bg-slate-900[^"]*dark:bg-white/.test(control)), name);
  }
});

const WA = '212600000001';
const NOW = new Date('2026-12-28T10:00:00Z');
function setup({ plans = 2, handoffUntil = null, linkResult = 'wamid.APP' } = {}) {
  Object.assign(state, { links: [], delivered: [], linkResult });
  const memory = createMemoryDb(
    {
      whatsapp_contacts: [{ wa_id: WA, handoff_until: handoffUntil }],
      whatsapp_photo_reads: [
        { id: 'failed', wa_id: WA, status: 'failed' },
        { id: 'other', wa_id: '212600000002', status: 'ok' },
        ...Array.from({ length: plans }, (_, i) => ({ id: `p${i}`, wa_id: WA, status: 'ok' })),
      ],
      whatsapp_messages: [],
    },
    { unique: { whatsapp_messages: 'wamid' }, numbered: ['whatsapp_messages'] },
  );
  const input = { db: memory.client, config: {}, waId: WA, lang: 'ar', now: NOW };
  return { memory, input };
}
const offers = (memory) => memory.rows('whatsapp_messages').filter((row) => row.kind === ANDROID_APP_OFFER_KIND);

test('the bot: nothing at the first plan, failed reads and other numbers left out', async () => {
  const { memory, input } = setup({ plans: 1 });
  await offerAndroidApp(input);
  assert.equal(state.links.length, 0);
  assert.equal(memory.rows('whatsapp_messages').length, 0);
});

test('the bot: one message at the second plan, never again', async () => {
  const { memory, input } = setup();
  await offerAndroidApp(input);
  await offerAndroidApp(input);
  assert.equal(state.links.length, 1);
  assert.deepEqual(state.links[0], {
    to: WA,
    body: APP_OFFER_COPY.text.ar,
    link: { text: APP_OFFER_COPY.button.ar, url: storeAppUrl('whatsapp_bot') },
  });
  assert.equal(offers(memory).length, 1);
});

test('two plans finished together: still one message', async () => {
  const { input } = setup();
  await Promise.all([offerAndroidApp(input), offerAndroidApp(input)]);
  assert.equal(state.links.length, 1);
});

test('the bot stays quiet while the advisor has the conversation, and offers it later', async () => {
  const { memory, input } = setup({ handoffUntil: '2026-12-28T12:00:00Z' });
  await offerAndroidApp(input);
  assert.equal(state.links.length, 0);
  await offerAndroidApp({ ...input, now: new Date('2026-12-28T13:00:00Z') });
  assert.equal(state.links.length, 1);
  assert.equal(offers(memory).length, 1);
});

test('a database failure never throws and sends nothing', async () => {
  const { input } = setup();
  const db = {
    from() {
      throw new Error('db down');
    },
  };
  await offerAndroidApp({ ...input, db });
  assert.equal(state.links.length, 0);
});

test('the offer follows the buttons under the plan', async () => {
  const { memory } = setup();
  const offer = planOfferFor(memory.client, {}, WA, 'fr');
  assert.equal(await offer('📂', [{ id: 'login', title: 'x' }]), true);
  assert.deepEqual(state.delivered.map((d) => d.kind), ['login_offer']);
  assert.equal(state.links[0].body, APP_OFFER_COPY.text.fr);
});

// comma-question.ts reads a size typed under the plan as its correction: the
// offer asks nothing, so the plan's buttons stay the last thing said.
test('the offer is not « the last thing the bot said », sent or refused', async () => {
  for (const linkResult of ['wamid.APP', null]) {
    const { memory, input } = setup({ linkResult });
    await memory.client.from('whatsapp_messages').insert({ wa_id: WA, wamid: 'w1', direction: 'bot', kind: 'login_offer', body: 'x' });
    await offerAndroidApp(input);
    assert.equal(state.links.length, 1);
    assert.equal(await lastBotKind(memory.client, WA), 'login_offer', String(linkResult));
  }
});

test('the bot copy, word for word', () => {
  assert.equal(APP_OFFER_COPY.text.ar, '📱 خويا، إلا كان التيليفون ديالك أندرويد، حمّل تطبيق QatliA: كتلقى فيه المشاريع ديالك كاملين.');
  assert.equal(APP_OFFER_COPY.text.fr, "📱 Si votre téléphone est un Android, installez l'application QatliA : vous y retrouvez tous vos projets.");
  for (const title of Object.values(APP_OFFER_COPY.button)) assert.ok([...title].length <= 20, title);
});

test('both routes send it after an account plan', () => {
  assert.equal(read('src/app/api/whatsapp/webhook/route.ts').match(/offerLogin: planOfferFor\(db, config, waId, lang\)/g).length, 5);
  assert.equal(read('src/app/api/whatsapp/photo-retry/route.ts').match(/offerLogin: planOfferFor\(db, config, waId, job\.lang\)/g).length, 2);
});
