const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// A signed-out buyer who picks a pack was sent to a sign-in page that said
// nothing of the pack, then back to the pack list to choose again (sales
// audit, 10/12/2026). The choice now rides through the sign-in: the page
// shows the pack and its price, and comes back to that pack's payment.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const intent = () => loadTsModule('src/lib/billing/purchase-intent.ts');

test('the sign-in link carries the pack and the way to pay', () => {
  const { signInToBuyHref } = intent();
  assert.equal(signInToBuyHref('standard', 'card'), '/auth/login?mode=signup&redirect=%2Fcredits%3Fpack%3Dstandard');
  assert.equal(signInToBuyHref('pro', 'manual'), '/auth/login?mode=signup&redirect=%2Fcredits%3Fpack%3Dpro%26pay%3Dmanual');
});

test('an unknown pack comes back to the pack list', () => {
  const { signInToBuyHref } = intent();
  for (const packId of ['unlimited', '', null, undefined, 42, 'standard&redirect=//evil.example']) {
    assert.equal(signInToBuyHref(packId, 'card'), '/auth/login?redirect=/credits');
  }
});

test('the sign-in page reads the purchase back from its destination', () => {
  const { signInToBuyHref, purchaseIntentFromRedirect } = intent();
  for (const [packId, method] of [['starter', 'card'], ['standard', 'manual'], ['atelier_max', 'card']]) {
    const redirect = new URLSearchParams(signInToBuyHref(packId, method).split('?')[1]).get('redirect');
    assert.deepEqual({ ...purchaseIntentFromRedirect(redirect) }, { packId, method });
  }
});

test('any other destination is not a purchase', () => {
  const { purchaseIntentFromRedirect } = intent();
  for (const redirect of [null, undefined, '', '/atelier', '/credits', '/credits?pack=unlimited', '/atelier?pack=standard', '//evil.example/credits?pack=standard', '/creditsx?pack=standard']) {
    assert.equal(purchaseIntentFromRedirect(redirect), null, String(redirect));
  }
});

test('the purchase page reads the purchase from its own address', () => {
  const { purchaseIntentFromQuery } = intent();
  assert.deepEqual({ ...purchaseIntentFromQuery('?pack=standard') }, { packId: 'standard', method: 'card' });
  assert.deepEqual({ ...purchaseIntentFromQuery('?pack=pro&pay=manual') }, { packId: 'pro', method: 'manual' });
  assert.deepEqual({ ...purchaseIntentFromQuery('?pay=anything&pack=starter') }, { packId: 'starter', method: 'card' });
  for (const query of ['', '?', '?pack=', '?pack=free', '?pay=manual', null, undefined]) {
    assert.equal(purchaseIntentFromQuery(query), null, String(query));
  }
});

test('a euro account is shown dollars until the euro products exist', () => {
  const { packPriceCurrency } = intent();
  assert.equal(packPriceCurrency('MAD', false), 'MAD');
  assert.equal(packPriceCurrency('MAD', true), 'MAD');
  assert.equal(packPriceCurrency('USD', true), 'USD');
  assert.equal(packPriceCurrency('EUR', true), 'EUR');
  assert.equal(packPriceCurrency('EUR', false), 'USD');
});

test('both ways to buy send a signed-out buyer to the sign-in with their pack', () => {
  const page = read('src/app/(site)/credits/page.tsx');
  assert.match(page, /router\.push\(signInToBuyHref\(packId, 'card'\)\);\s*return;/);
  assert.match(page, /router\.push\(signInToBuyHref\(packId, 'manual'\)\);\s*return;/);
  assert.doesNotMatch(page, /SIGN_IN_AND_BACK/);
});

test('the purchase page opens the chosen pack once, for a signed-in buyer only', () => {
  const page = read('src/app/(site)/credits/page.tsx');
  const from = page.indexOf('const resumedPurchase = useRef(false);');
  assert.ok(from > 0, 'the resume is guarded by a ref');
  const effect = page.slice(from, page.indexOf('}, [providerKnown, shownCurrency, cardShown]);', from));
  // It waits for the account currency: that decides whether the card is offered.
  assert.match(effect, /if \(resumedPurchase\.current \|\| !providerKnown \|\| shownCurrency === null\) return;/);
  assert.match(effect, /purchaseIntentFromQuery\(window\.location\.search\)/);
  // The address forgets the pack before anything opens: a reload or the Back
  // button from the card page must not start a second order.
  const forget = effect.indexOf("window.history.replaceState(null, '', window.location.pathname)");
  const signedIn = effect.indexOf('if (!user) return;');
  const open = effect.indexOf('handleManualOrder(intent.packId)');
  assert.ok(forget > 0 && signedIn > forget && open > signedIn, 'forget, then check the session, then open');
  assert.match(effect, /intent\.method === 'card' && cardShown/);
});

test('the sign-in page shows the pack and its price, and says where it leads', () => {
  const login = read('src/app/(site)/auth/login/page.tsx');
  assert.match(login, /const buying = purchaseIntentFromRedirect\(redirectTo\);/);
  assert.match(login, /data-testid="purchase-intent"/);
  assert.match(login, /formatPrice\(packPrice\(buyingPack, buyingCurrency\), buyingCurrency\)/);
  assert.match(login, /packPriceCurrency\(currency, euroCard\)/);
  assert.match(login, /t\('loginPage\.buyingNext'\)/);
  // The destination is still read the same way (tests/credits-sign-in.test.js).
  assert.match(login, /searchParams\?\.get\('redirect'\) \|\| '\/atelier'/);
});

test('the purchase copy of the sign-in page is written in every locale', () => {
  const ARABIC = /[؀-ۿ]/;
  const load = (locale) => loadTsModule(path.join(ROOT, `src/i18n/messages/${locale}.ts`))[locale].loginPage;
  const fr = load('fr');
  const en = load('en');
  const ar = load('ar');
  assert.equal(fr.buyingLabel, 'Vous achetez');
  assert.equal(fr.titleBuySignup, 'Créez votre compte pour payer');
  assert.equal(fr.titleBuyLogin, 'Connectez-vous pour payer');
  assert.equal(fr.buyingNext, 'Ensuite, vous revenez directement au paiement de ce pack.');
  assert.equal(en.buyingLabel, 'You are buying');
  assert.equal(en.titleBuySignup, 'Create your account to pay');
  assert.equal(en.titleBuyLogin, 'Sign in to pay');
  assert.equal(en.buyingNext, 'Then you go straight back to the payment for this pack.');
  for (const key of ['buyingLabel', 'titleBuySignup', 'titleBuyLogin', 'buyingNext']) assert.match(ar[key], ARABIC, key);
});

test('the refund policy is linked inside the payment instructions', () => {
  const page = read('src/app/(site)/credits/page.tsx');
  const dialog = page.slice(page.indexOf('{/* Manual payment confirmation */}'), page.indexOf('{/* My manual payment requests */}'));
  assert.match(dialog, /<LegalLinks\s+testId="order-legal"/);
  const links = page.slice(page.indexOf('function LegalLinks('), page.indexOf('export default function CreditsPage'));
  assert.match(links, /LEGAL_DOCS\.map\(/);
  assert.match(links, /href=\{LEGAL_ROUTES\[doc\]\}/);
  assert.ok(loadTsModule('src/lib/legal.ts').LEGAL_DOCS.includes('refund'));
});
