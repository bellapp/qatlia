const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// 13/12/2026 (owner decision): PostHog (EU) measures where visitors come from
// and where they stop before an account exists. Not in the Play app, no cookie,
// nothing from /admin, page views only in the workshop, replay on public pages.

const analytics = loadTsModule('src/lib/analytics.ts');
const read = (file) => fs.readFileSync(path.resolve(file), 'utf8');
const { translate } = loadTsModule('src/i18n/index.ts');

test('PostHog runs on our production hosts and on Vercel previews only', () => {
  for (const host of ['qatlia.ma', 'www.qatlia.ma', 'qatlia.com', 'WWW.QATLIA.COM']) {
    assert.equal(analytics.analyticsEnvironment(host), 'production', host);
  }
  assert.equal(analytics.analyticsEnvironment('qatlia-git-feat-x-bellapp.vercel.app'), 'preview');
  for (const host of ['localhost', '127.0.0.1', 'qatlia.ma.evil.com', 'example.com']) {
    assert.equal(analytics.analyticsEnvironment(host), null, host);
  }
  assert.match(analytics.POSTHOG_KEY, /^phc_/);
  assert.equal(analytics.POSTHOG_HOST, 'https://eu.i.posthog.com');
});

test('session replay runs on the public pages only', () => {
  for (const p of ['/', '/ar', '/en/', '/signup', '/auth/login', '/blog/x', '/ar/blog', '/privacy', '/en/cut-list-software-comparison']) {
    assert.equal(analytics.recordingAllowed(p), true, p);
  }
  for (const p of ['/atelier', '/history', '/panels', '/account', '/account/credits', '/admin', '/admin/clients/1', '/credits', '/w/ABC', '/arx', '/blogger']) {
    assert.equal(analytics.recordingAllowed(p), false, p);
  }
});

// The login link's page carries the one-time token in its address
// (spec 2026-12-19-whatsapp-connexion): nothing leaves it, not even a page view.
test('/auth/whatsapp is silent for PostHog', () => {
  for (const p of ['/auth/whatsapp', '/auth/whatsapp/']) {
    for (const event of ['$pageview', '$pageleave', '$identify', 'sign_up_completed']) {
      assert.equal(analytics.eventAllowed(event, p), false, `${event} ${p}`);
    }
  }
  assert.equal(analytics.eventAllowed('$pageview', '/auth/whatsapp'), false);
  assert.equal(analytics.eventAllowed('$pageview', '/auth/login'), true);
});

// Final review, 19/12: PostHog keeps the address it was loaded on (the entry
// page) and sends it later with the account; there that address holds the
// login token. It is not even loaded on that page.
test('PostHog is not loaded on the login link page', () => {
  assert.equal(analytics.analyticsLoadAllowed('/auth/whatsapp'), false);
  assert.equal(analytics.analyticsLoadAllowed('/auth/whatsapp/'), false);
  assert.equal(analytics.analyticsLoadAllowed('/auth/login'), true);
  assert.equal(analytics.analyticsLoadAllowed('/history'), true);
  assert.equal(analytics.analyticsLoadAllowed('/admin'), true, 'unchanged: events dropped there, as before');
});

test('/admin sends nothing; the workshop sends page views and our own events only', () => {
  for (const event of ['$pageview', '$autocapture', 'google_sign_in_started']) {
    assert.equal(analytics.eventAllowed(event, '/admin/clients/1'), false, event);
  }
  for (const p of ['/atelier', '/history', '/panels/', '/account/referral']) {
    assert.equal(analytics.eventAllowed('$pageview', p), true, p);
    assert.equal(analytics.eventAllowed('$identify', p), true, p);
    assert.equal(analytics.eventAllowed('sign_up_completed', p), true, p);
    for (const event of ['$autocapture', '$rageclick', '$dead_click', '$$heatmap', '$snapshot', '$exception']) {
      assert.equal(analytics.eventAllowed(event, p), false, `${event} ${p}`);
    }
  }
  assert.equal(analytics.eventAllowed('$autocapture', '/ar'), true);
  assert.equal(analytics.eventAllowed('$autocapture', '/credits'), true);
});

test('the campaign tags of the arrival address are kept for PostHog', () => {
  assert.deepEqual(
    analytics.campaignProperties('?utm_source=facebook&utm_medium=paid&utm_campaign=boost1-golfe&x=1'),
    { utm_source: 'facebook', utm_medium: 'paid', utm_campaign: 'boost1-golfe' },
  );
  assert.deepEqual(analytics.campaignProperties(''), {});
  assert.deepEqual(analytics.campaignProperties('?utm_source=%20'), {});
});

test('an account counts as a sign-up during its first day only', () => {
  const now = Date.parse('2026-12-13T20:00:00Z');
  assert.equal(analytics.isFreshSignUp('2026-12-13T19:59:00Z', now), true);
  assert.equal(analytics.isFreshSignUp('2026-12-12T19:59:00Z', now), false);
  assert.equal(analytics.isFreshSignUp('2026-12-14T00:00:00Z', now), false);
  assert.equal(analytics.isFreshSignUp(undefined, now), false);
  assert.equal(analytics.isFreshSignUp('garbage', now), false);
});

test('the browser side: loaded on demand, no cookie, masked replay, not in the app', () => {
  const client = read('src/lib/analytics-client.ts');
  assert.match(client, /await import\('posthog-js'\)/);
  assert.doesNotMatch(client, /^import posthog/m);
  assert.match(client, /persistence: 'sessionStorage'/);
  assert.match(client, /disable_session_recording: true/);
  assert.match(client, /maskAllInputs: true/);
  assert.match(client, /capture_pageview: false/);
  assert.match(client, /if \(!env \|\| isStoreAppDocument\(\)\) return null;/);
  assert.match(client, /eventAllowed\(event\.event, window\.location\.pathname\)/);
  // The campaign tags reach PostHog before the first page view.
  assert.ok(client.indexOf('register_once(campaign)') < client.indexOf("capture('$pageview')"));
  // The account id only, never the email.
  assert.match(client, /client\.identify\(user\.id\);/);
  assert.doesNotMatch(client, /identify\([^)]*email/);
});

test('the address keeps its tags until PostHog has sent the first page view', () => {
  const shell = read('src/components/ClientShell.tsx');
  assert.match(shell, /Promise\.race\(\[startAnalytics\(\), waited\]\)\.then\(/);
  const race = shell.indexOf('Promise.race');
  assert.ok(race > 0 && shell.indexOf('window.history.replaceState(null', race) > race);
  assert.match(shell, /<AnalyticsTracker \/>/);
});

test('both sign-in screens report how a Google sign-in started and an email sign-up', () => {
  const modal = read('src/components/AuthModal.tsx');
  const login = read('src/app/(site)/auth/login/page.tsx');
  assert.match(modal, /trackGoogleStart\(social\.kind, surface\);/);
  assert.match(modal, /trackGoogleStart\('whatsapp_chrome', 'modal'\);/);
  assert.match(modal, /trackGoogleStart\('direct', 'modal'\);/);
  assert.match(modal, /trackEmailSignUp\('modal', data\.session !== null\);/);
  assert.match(login, /\}, 'login'\);/);
  assert.match(login, /trackGoogleStart\('direct', 'login'\);/);
  assert.match(login, /trackEmailSignUp\('login', true\);/);
  assert.match(login, /trackEmailSignUp\('login', false\);/);
});

test('the privacy policy names PostHog and no longer says there is no audience measurement', () => {
  for (const locale of ['fr', 'en', 'ar']) {
    const providers = translate(locale, 'legal.privacy.sections.s4.body', { email: 'x', whatsapp: 'y' });
    const storage = translate(locale, 'legal.privacy.sections.s5.body', { email: 'x', whatsapp: 'y' });
    assert.match(providers, /PostHog/, locale);
    assert.match(storage, /PostHog/, locale);
  }
  assert.doesNotMatch(translate('fr', 'legal.privacy.sections.s5.body'), /ni de mesure d’audience/);
  assert.doesNotMatch(translate('en', 'legal.privacy.sections.s5.body'), /audience-measurement cookies/);
  assert.doesNotMatch(translate('ar', 'legal.privacy.sections.s5.body'), /ولا لقياس الجمهور/);
});
