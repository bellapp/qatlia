const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// No iPhone app: the site goes on the iPhone's home screen instead (owner,
// 28/12/2026). iOS has no install button, so the banner names the two taps.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const { shouldOfferHomeScreen, readHomeScreenClosed, closeHomeScreenOffer } = loadTsModule('src/lib/iphone-home-screen.ts');
const { readOfferClosed } = loadTsModule('src/lib/android-app-offer.ts');
const { buildSystemPrompt } = loadTsModule('src/lib/whatsapp/assistant.ts');

const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const SAFARI = `${IOS} Version/18.1 Mobile/15E148 Safari/604.1`;
const CHROME_IOS = `${IOS} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`;
const WEBVIEW = `${IOS} Mobile/15E148`;
const FACEBOOK = `${IOS} Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.43.109]`;
const INSTAGRAM = `${IOS} Mobile/15E148 Safari/604.1 Instagram 360.0.0.30.109`;
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; SM-A135F) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36';

test('offered in Safari and Chrome on an iPhone, nowhere else', () => {
  const offer = (userAgent, more = {}) => shouldOfferHomeScreen({ userAgent, standalone: false, closed: false, ...more });
  assert.equal(offer(SAFARI), true);
  assert.equal(offer(CHROME_IOS), true);
  // An app's own browser has no « Add to Home Screen ».
  for (const userAgent of [WEBVIEW, FACEBOOK, INSTAGRAM, ANDROID]) assert.equal(offer(userAgent), false, userAgent);
  assert.equal(offer(SAFARI, { standalone: true }), false, 'already on the home screen');
  assert.equal(offer(SAFARI, { closed: true }), false, 'closed once');
});

test('closing is remembered apart from the Android offer; a blocked storage never throws', () => {
  const kept = new Map();
  const storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  assert.equal(readHomeScreenClosed(storage), false);
  closeHomeScreenOffer(storage);
  assert.equal(readHomeScreenClosed(storage), true);
  assert.equal(readOfferClosed(storage), false);
  const blocked = () => {
    throw new Error('blocked');
  };
  assert.equal(readHomeScreenClosed(blocked), false);
  assert.doesNotThrow(() => closeHomeScreenOffer(blocked));
});

// The menu names are Apple's own (support.apple.com, iphea86e5236).
test("the banner names Apple's two menu items in every language", () => {
  const words = {
    fr: ['Partager', 'Sur l’écran d’accueil', 'Fermer'],
    en: ['Share', 'Add to Home Screen', 'Close'],
    ar: ['مشاركة', 'إضافة إلى الشاشة الرئيسية', 'إغلاق'],
  };
  for (const [locale, expected] of Object.entries(words)) {
    const html = renderComponent('src/components/IphoneHomeScreenBanner.tsx', 'IphoneHomeScreenBannerView', { onClose() {} }, locale);
    for (const word of expected) assert.ok(html.includes(word), `${locale}: ${word}`);
  }
});

test('nothing is rendered on the server', () => {
  assert.equal(renderComponent('src/components/IphoneHomeScreenBanner.tsx', 'IphoneHomeScreenBanner', {}), '');
});

test('the atelier shows it where the Android banner goes', () => {
  assert.match(read('src/app/(site)/atelier/page.tsx'), /<AndroidAppBanner \/>\s*<IphoneHomeScreenBanner \/>/);
});

// « black-translucent » draws the page under a white clock: unreadable on the
// light theme, and the header has no top inset.
test('on the home screen, the page starts below the status bar', () => {
  assert.match(read('src/app/site-shell.ts'), /statusBarStyle: "default"/);
});

test('asked for an iPhone app, the bot explains the home screen and promises nothing', () => {
  for (const mode of ['redirect', 'coexistence']) {
    const prompt = buildSystemPrompt(mode);
    for (const words of ['« Partager »', "« Sur l'écran d'accueil »", '« مشاركة »', '« إضافة إلى الشاشة الرئيسية »']) {
      assert.ok(prompt.includes(words), `${mode}: ${words}`);
    }
    assert.ok(prompt.includes("n'annonce jamais d'application à venir"), mode);
  }
});
