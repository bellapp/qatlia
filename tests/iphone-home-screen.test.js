const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// No iPhone app: the site goes on the iPhone's home screen instead (owner,
// 28/12/2026). iOS has no install button, so a card, then a banner, show the taps.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const { shouldOfferHomeScreen, readHomeScreenClosed, closeHomeScreenOffer, readInstallCardClosed, closeInstallCard, isHomePage, isIphoneSafari } = loadTsModule('src/lib/iphone-home-screen.ts');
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

// The menu names are Apple's own (support.apple.com, iphea86e5236). Safari hides
// « Share » behind the page menu (owner's iPhone, 28/12/2026) unless its tabs are
// set to the bottom or the top: the guide covers both.
const GUIDE = {
  fr: ['Partager', 'Sur l’écran d’accueil', 'Modifier les actions', 'Ouvrir comme app web', 'Ajouter', 'Fermer'],
  en: ['Share', 'Add to Home Screen', 'Edit Actions', 'Open as Web App', 'Add', 'Close'],
  ar: ['مشاركة', 'إضافة إلى الشاشة الرئيسية', 'تعديل الإجراءات', 'فتح كتطبيق ويب', 'إضافة', 'إغلاق'],
};
const FILE = 'src/components/IphoneInstall.tsx';

test("the guide names Apple's own menu items in every language", () => {
  for (const [locale, expected] of Object.entries(GUIDE)) {
    const html = renderComponent(FILE, 'IphoneInstallSteps', { safari: true }, locale);
    for (const word of expected.slice(0, -1)) assert.ok(html.includes(word), `${locale}: ${word}`);
  }
});

test('Safari starts with the page menu; the other browsers have no such step', () => {
  const safari = renderComponent(FILE, 'IphoneInstallSteps', { safari: true });
  const other = renderComponent(FILE, 'IphoneInstallSteps', { safari: false });
  assert.equal(safari.match(/<li/g).length, 4);
  assert.equal(other.match(/<li/g).length, 3);
  assert.match(safari, /data-step="menu"/);
  assert.doesNotMatch(other, /data-step="menu"/);
  assert.equal(isIphoneSafari(SAFARI), true);
  assert.equal(isIphoneSafari(CHROME_IOS), false);
});

test('the card and the banner open the guide and can be closed', () => {
  const how = { fr: 'Voir comment installer', en: 'See how to install', ar: 'شاهد طريقة التثبيت' };
  for (const [locale, label] of Object.entries(how)) {
    for (const [file, name] of [[FILE, 'IphoneInstallCardView'], ['src/components/IphoneHomeScreenBanner.tsx', 'IphoneHomeScreenBannerView']]) {
      const html = renderComponent(file, name, { onClose() {}, onHow() {} }, locale);
      assert.ok(html.includes(label), `${locale} ${name}`);
      assert.ok(html.includes(`aria-label="${GUIDE[locale].at(-1)}"`), `${locale} ${name} close`);
    }
  }
});

test('the card floats on the home pages only; the atelier places its own', () => {
  for (const page of ['/', '/en', '/ar', '/ar-sa']) assert.equal(isHomePage(page), true, page);
  for (const page of ['/atelier', '/signup', '/credits', '/blog', '/w/abc']) assert.equal(isHomePage(page), false, page);
  assert.match(read('src/components/ClientShell.tsx'), /<IphoneInstallHomeCard \/>/);
  // Never over the plan bar, and the banner takes over once there is a plan.
  assert.match(read('src/app/(site)/atelier/page.tsx'), /\{!result && !shortcut\.bar && <IphoneInstallCard \/>\}/);
});

// The WhatsApp button is 1rem from the bottom and 3.5rem high.
test('on a home page the card sits above the WhatsApp button, under the dialogs', () => {
  const html = renderComponent(FILE, 'IphoneInstallCardView', { onClose() {}, onHow() {}, aboveWhatsApp: true });
  assert.match(html, /bottom-\[calc\(5\.25rem\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(html, /z-40/);
});

test('closing the card leaves the banner under a plan', () => {
  const kept = new Map();
  const storage = () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  closeInstallCard(storage);
  assert.equal(readInstallCardClosed(storage), true);
  assert.equal(readHomeScreenClosed(storage), false);
});

test('nothing is rendered on the server', () => {
  assert.equal(renderComponent('src/components/IphoneHomeScreenBanner.tsx', 'IphoneHomeScreenBanner', {}), '');
  assert.equal(renderComponent(FILE, 'IphoneInstallCard', {}), '');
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
    for (const words of ["l'icône de menu à côté de l'adresse", '« Partager »', "« Sur l'écran d'accueil »", '« مشاركة »', '« إضافة إلى الشاشة الرئيسية »']) {
      assert.ok(prompt.includes(words), `${mode}: ${words}`);
    }
    assert.ok(prompt.includes("n'annonce jamais d'application à venir"), mode);
  }
});
