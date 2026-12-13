const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// Gulf boost, 12-13/12/2026: 2 Google sign-ins started from Facebook's own
// browser (Kuwait, Morocco), none came back from Google, which refuses that
// browser (« disallowed_useragent »). There, the email form opens, a note says
// why, and « Continuer avec Google » reopens the page in Chrome on Android.

const { isSocialAppBrowser, socialAppGoogleHandoff, isAndroidInAppBrowser } = loadTsModule('src/lib/open-in-chrome.ts');
const { withAcquisitionTags } = loadTsModule('src/lib/acquisition.ts');

const UA = {
  facebookAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/492.0.0.71.75;]',
  facebookIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.43.109;FBBV/668877201;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/3;FBID/phone;FBLC/ar_AR;FBOP/5]',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 13; RMX3363 Build/TP1A.220905.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 358.0.0.51.97 Android (33/13; 480dpi; 1080x2400; realme; RMX3363; RE54BFL1; qcom; ar_AE; 668010236)',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  safariIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  whatsappAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 WhatsApp/2.24.25.78',
};

test("Facebook's and Instagram's browsers are recognised, on Android and iPhone; Chrome, Safari and WhatsApp are not", () => {
  assert.equal(isSocialAppBrowser(UA.facebookAndroid), true);
  assert.equal(isSocialAppBrowser(UA.facebookIphone), true);
  assert.equal(isSocialAppBrowser(UA.instagramAndroid), true);
  assert.equal(isSocialAppBrowser(UA.chromeAndroid), false);
  assert.equal(isSocialAppBrowser(UA.safariIphone), false);
  assert.equal(isSocialAppBrowser(UA.whatsappAndroid), false);
  // WhatsApp keeps its own handoff (the plan link), unchanged.
  assert.equal(isAndroidInAppBrowser(UA.whatsappAndroid), true);
});

test('on Android, Google sign-in from Facebook first reopens this same page in Chrome', () => {
  const page = 'https://qatlia.ma/auth/login?mode=signup&utm_source=facebook';
  for (const userAgent of [UA.facebookAndroid, UA.instagramAndroid]) {
    assert.deepEqual(socialAppGoogleHandoff({ userAgent, pageUrl: page, storeApp: false }), {
      kind: 'chrome',
      url: 'intent://qatlia.ma/auth/login?mode=signup&utm_source=facebook#Intent;scheme=https;package=com.android.chrome;end',
    });
  }
});

test('on an iPhone no link opens Safari: the sign-in is refused at once, the email form is the way in', () => {
  assert.deepEqual(
    socialAppGoogleHandoff({ userAgent: UA.facebookIphone, pageUrl: 'https://qatlia.ma/ar', storeApp: false }),
    { kind: 'blocked' },
  );
});

test('anywhere else, and in the Play Store app, Google sign-in goes on as before', () => {
  for (const userAgent of [UA.chromeAndroid, UA.safariIphone, UA.whatsappAndroid]) {
    assert.equal(socialAppGoogleHandoff({ userAgent, pageUrl: 'https://qatlia.ma/ar', storeApp: false }), null);
  }
  assert.equal(socialAppGoogleHandoff({ userAgent: UA.facebookAndroid, pageUrl: 'https://qatlia.ma/ar', storeApp: true }), null);
});

// ClientShell takes the utm tags off the address once saved: the Chrome link
// carries them again, so the boost's sign-up keeps its source in Chrome.
test('the Chrome link carries the remembered ad tags again; the page own tags win', () => {
  const tags = { signup_source: 'facebook', signup_medium: 'paid', signup_campaign: 'boost1-golfe' };
  assert.equal(
    withAcquisitionTags('https://qatlia.ma/auth/login?mode=signup', tags),
    'https://qatlia.ma/auth/login?mode=signup&utm_source=facebook&utm_medium=paid&utm_campaign=boost1-golfe',
  );
  assert.equal(
    withAcquisitionTags('https://qatlia.ma/ar?utm_source=whatsapp', tags),
    'https://qatlia.ma/ar?utm_source=whatsapp&utm_medium=paid&utm_campaign=boost1-golfe',
  );
  assert.equal(withAcquisitionTags('https://qatlia.ma/ar', null), 'https://qatlia.ma/ar');
  assert.equal(withAcquisitionTags('https://qatlia.ma/ar', { signup_medium: 'paid' }), 'https://qatlia.ma/ar');
  assert.equal(withAcquisitionTags('not a url', tags), 'not a url');
});

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

test('the modal and the login page open the email form, say why, and try Chrome before Google', () => {
  for (const file of ['src/components/AuthModal.tsx', 'src/app/(site)/auth/login/page.tsx']) {
    const source = read(file);
    assert.match(source, /showEmailForm = isLogin \|\| emailOpen \|\| inSocialApp/, file);
    assert.match(source, /t\('auth\.inAppBrowser'\)/, file);
    assert.match(source, /!isLogin && !inSocialApp && <p[^>]*>\{t\('auth\.googleHint'\)\}/, file);
    const handoff = source.indexOf('handleSocialAppGoogle((refused)');
    assert.ok(handoff > 0, `${file}: Google sign-in checks the browser`);
    assert.ok(handoff < source.indexOf("provider: 'google'"), `${file}: before Google is called`);
  }
});

test('the note is written in the three languages, in Arabic script for Arabic', () => {
  const { catalogs: messages } = loadTsModule('src/i18n/index.ts');
  for (const locale of ['fr', 'en', 'ar']) {
    const text = messages[locale].auth.inAppBrowser;
    assert.ok(typeof text === 'string' && text.length > 40, locale);
    assert.match(text, /Facebook|فيسبوك/, locale);
    assert.match(text, /Chrome/, locale);
  }
  assert.match(messages.ar.auth.inAppBrowser, /[؀-ۿ]/);
});
