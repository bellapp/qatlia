const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// 30/11/2026: the payment dialog said « en espèces (agence CashPlus / Wafacash) »
// but only showed a RIB, so a customer at the counter did not know what to give.
// The owner holds a wallet on the customer line: the phone number is all a
// customer needs to pay.
// 02/12/2026 (user decision): Cash Plus and bank transfer. Wafacash is hidden
// (src/lib/billing/payment-methods.ts).
// 07/12/2026 (user decision): the card (Creem) is shown again.

const support = loadTsModule('src/lib/support.ts');
const methods = loadTsModule('src/lib/billing/payment-methods.ts');
const { translate } = loadTsModule('src/i18n/index.ts');

const LOCALES = ['fr', 'en', 'ar'];
const page = fs.readFileSync(path.resolve('src/app/(site)/credits/page.tsx'), 'utf8');

test('the wallet block names Cash Plus only, in every locale', () => {
  assert.equal(translate('fr', 'creditsPage.manual.wallet.title'), 'Cash Plus');
  assert.equal(translate('en', 'creditsPage.manual.wallet.title'), 'Cash Plus');
  assert.equal(translate('ar', 'creditsPage.manual.wallet.title'), 'كاش بلوس');
});

test('the wallet line says the amount to send to the number, in plain words', () => {
  for (const locale of LOCALES) {
    const line = translate(locale, 'creditsPage.manual.wallet.send', { amount: '100' });
    assert.match(line, /100/, locale);
    assert.doesNotMatch(line, /[{}]/, locale);
    assert.ok(translate(locale, 'creditsPage.manual.wallet.number').length > 0, locale);
  }
  assert.match(translate('fr', 'creditsPage.manual.wallet.send'), /Cash Plus/);
  assert.match(translate('ar', 'creditsPage.manual.wallet.send'), /كاش بلوس/);
});

test('no payment line on the credits page names Wafacash or a card', () => {
  const keys = [
    'creditsPage.manualPaymentOnly',
    'creditsPage.manual.step1',
    'creditsPage.manual.wallet.title',
    'creditsPage.manual.wallet.send',
    'creditsPage.manual.manualMadOnly',
  ];
  for (const locale of LOCALES) {
    for (const key of keys) {
      const line = translate(locale, key, { amount: '100', currency: 'MAD' });
      assert.doesNotMatch(line, /wafa|وفاكاش|carte|card|بطاقة/i, `${locale} ${key}`);
    }
  }
});

test('the banner and step 1 name both Cash Plus and the bank transfer', () => {
  const words = { fr: [/Cash Plus/, /virement/], en: [/Cash Plus/, /transfer/], ar: [/كاش بلوس/, /التحويل البنكي/] };
  for (const locale of LOCALES) {
    for (const key of ['creditsPage.manualPaymentOnly', 'creditsPage.manual.step1']) {
      const line = translate(locale, key, { amount: '100', currency: 'MAD' });
      for (const word of words[locale]) assert.match(line, word, `${locale} ${key}`);
    }
  }
});

test('the card is shown, and so is the RIB', () => {
  assert.equal(methods.CARD_PAYMENT_SHOWN, true);
  assert.equal(methods.RIB_SHOWN, true);
  // The pack button opens the card checkout; with the card off it would open the Cash Plus order.
  assert.match(page, /onClick=\{\(\) => \(CARD_PAYMENT_SHOWN \? handleCheckout\(p\.id\) : handleManualOrder\(p\.id\)\)\}/);
  // The card price, the second button and the card banner wait for the card.
  assert.match(page, /\{CARD_PAYMENT_SHOWN && showCardPrice && \(/);
  assert.match(page, /\{CARD_PAYMENT_SHOWN && manualOffered && \(/);
  assert.match(page, /\{CARD_PAYMENT_SHOWN && cardProvider \? \(/);
  // Every RIB block sits behind the switch.
  const ribs = page.match(/<BankTransferDetails bank=/g) || [];
  const gated = page.match(/\{RIB_SHOWN && bankDetails && <BankTransferDetails bank=/g) || [];
  assert.equal(ribs.length, 2);
  assert.equal(gated.length, ribs.length);
});

test('the wallet number is the customer line, copied without spaces', () => {
  assert.equal(support.SUPPORT_WHATSAPP_DISPLAY.replace(/\s+/g, ''), '0600937523');
  const component = fs.readFileSync(path.resolve('src/components/BankTransferDetails.tsx'), 'utf8');
  assert.match(component, /export function WalletPaymentDetails/);
  assert.match(component, /SUPPORT_WHATSAPP_DISPLAY/);
});

test('the wallet block shows the Cash Plus logo, a small PNG served from public/', () => {
  const component = fs.readFileSync(path.resolve('src/components/BankTransferDetails.tsx'), 'utf8');
  assert.match(component, /CASH_PLUS_LOGO_SRC = '\/payments\/cashplus\.png'/);
  assert.match(component, /<img src=\{CASH_PLUS_LOGO_SRC\}/);
  const logo = fs.readFileSync(path.resolve('public/payments/cashplus.png'));
  assert.equal(logo.subarray(1, 4).toString(), 'PNG');
  assert.ok(logo.length < 30_000, `logo is ${logo.length} bytes`);
});

test('the payment dialog shows the wallet block without waiting for the bank account', () => {
  const dialog = page.slice(page.indexOf('data-testid="existing-order-notice"'), page.indexOf('data-testid="send-proof-whatsapp"'));
  assert.match(dialog, /<WalletPaymentDetails amount=\{n\(manualOrder\.amount_mad\)\} \/>/);
  assert.ok(dialog.indexOf('<WalletPaymentDetails') < dialog.indexOf('<BankTransferDetails'), 'the wallet comes before the RIB');
  // The pending orders list shows it too.
  const history = page.slice(page.indexOf("creditsPage.manual.historyTitle"));
  assert.match(history, /<WalletPaymentDetails/);
});
