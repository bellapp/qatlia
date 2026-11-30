const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// 30/11/2026: the payment dialog said « en espèces (agence CashPlus / Wafacash) »
// but only showed a RIB, so a customer at the counter did not know what to give.
// The owner opens a Cash Plus and a Wafacash (Jibi) wallet on the customer line:
// a customer only needs that phone number to pay.

const support = loadTsModule('src/lib/support.ts');
const { translate } = loadTsModule('src/i18n/index.ts');

const LOCALES = ['fr', 'en', 'ar'];

test('the wallet block names both networks in every locale', () => {
  assert.match(translate('fr', 'creditsPage.manual.wallet.title'), /Cash Plus.*Wafacash/);
  assert.match(translate('en', 'creditsPage.manual.wallet.title'), /Cash Plus.*Wafacash/);
  assert.match(translate('ar', 'creditsPage.manual.wallet.title'), /كاش بلوس.*وفاكاش/);
});

test('the wallet line says the amount to send to the number, in plain words', () => {
  for (const locale of LOCALES) {
    const line = translate(locale, 'creditsPage.manual.wallet.send', { amount: '100' });
    assert.match(line, /100/, locale);
    assert.doesNotMatch(line, /[{}]/, locale);
    assert.ok(translate(locale, 'creditsPage.manual.wallet.number').length > 0, locale);
  }
  assert.match(translate('fr', 'creditsPage.manual.wallet.send'), /Cash Plus.*Wafacash/);
  assert.match(translate('ar', 'creditsPage.manual.wallet.send'), /كاش بلوس.*وفاكاش/);
});

test('the wallet number is the customer line, copied without spaces', () => {
  assert.equal(support.SUPPORT_WHATSAPP_DISPLAY.replace(/\s+/g, ''), '0600937523');
  const component = fs.readFileSync(path.resolve('src/components/BankTransferDetails.tsx'), 'utf8');
  assert.match(component, /export function WalletPaymentDetails/);
  assert.match(component, /SUPPORT_WHATSAPP_DISPLAY/);
});

test('the payment dialog shows the wallet block without waiting for the bank account', () => {
  const page = fs.readFileSync(path.resolve('src/app/(site)/credits/page.tsx'), 'utf8');
  const dialog = page.slice(page.indexOf('data-testid="existing-order-notice"'), page.indexOf('data-testid="send-proof-whatsapp"'));
  assert.match(dialog, /<WalletPaymentDetails amount=\{n\(manualOrder\.amount_mad\)\} \/>/);
  assert.ok(dialog.indexOf('<WalletPaymentDetails') < dialog.indexOf('<BankTransferDetails'), 'the wallet comes before the RIB');
  // The pending orders list shows it too, next to the RIB.
  const history = page.slice(page.indexOf("creditsPage.manual.historyTitle"));
  assert.match(history, /<WalletPaymentDetails/);
});
