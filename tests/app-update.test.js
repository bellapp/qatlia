const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent } = require('./helpers/render-component');

// An app left open keeps the version it was opened with. A banner offers the new
// one (owner, 28/12/2026): never a forced reload, and the job on screen is kept.

const ROOT = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const { isNewVersion, isUpdatePage, fetchLiveVersion, setWorkOnScreen, updateWaits, applyUpdate } = loadTsModule('src/lib/app-update.ts');

const answer = (body, ok = true) => async () => ({ ok, json: async () => body });

test('only another known version is a new one', () => {
  assert.equal(isNewVersion('aaa', 'bbb'), true);
  assert.equal(isNewVersion('aaa', 'aaa'), false);
  // Local build, or a failed check: nothing is offered.
  assert.equal(isNewVersion('', 'bbb'), false);
  assert.equal(isNewVersion('aaa', ''), false);
  assert.equal(isNewVersion('aaa', null), false);
});

test('offered on the pages of the app, not to a visitor, during a payment or a sign-in', () => {
  for (const page of ['/atelier', '/history', '/panels', '/account', '/account/credits']) assert.equal(isUpdatePage(page), true, page);
  for (const page of ['/', '/ar', '/blog', '/credits', '/signup', '/auth/login', '/w/abc', '/admin', '/ateliers']) assert.equal(isUpdatePage(page), false, page);
});

test('the check skips every cache and sends no cookie; a failure is no answer', async () => {
  const calls = [];
  const live = await fetchLiveVersion(async (url, init) => {
    calls.push([url, init.cache, init.credentials]);
    return { ok: true, json: async () => ({ version: 'bbb' }) };
  });
  assert.equal(live, 'bbb');
  assert.deepEqual(calls, [['/api/version', 'no-store', 'omit']]);
  assert.equal(await fetchLiveVersion(answer({ version: 'bbb' }, false)), null);
  assert.equal(await fetchLiveVersion(answer({ version: 3 })), null);
  assert.equal(await fetchLiveVersion(answer(null)), null);
  assert.equal(await fetchLiveVersion(async () => { throw new Error('offline'); }), null);
});

/** Applies the update with this job on screen; says what happened, in order. */
async function update({ work, fetchImpl = answer({ version: 'bbb' }) } = {}) {
  const steps = [];
  const release = work
    ? setWorkOnScreen({ isBusy: work.isBusy ?? (() => false), save: () => { steps.push('save'); return work.saved ?? 'full'; } })
    : () => {};
  const outcome = await applyUpdate({ fetchImpl, reload: () => steps.push('reload') });
  release();
  return { outcome, steps };
}

test('the job is kept, then the page is reloaded', async () => {
  assert.deepEqual(await update({ work: {} }), { outcome: 'reloading', steps: ['save', 'reload'] });
});

test('with no job on screen, the page is just reloaded', async () => {
  assert.deepEqual(await update(), { outcome: 'reloading', steps: ['reload'] });
});

test('a job that cannot be kept whole is never dropped by a reload', async () => {
  for (const saved of ['without-plan', 'dropped']) {
    assert.deepEqual(await update({ work: { saved } }), { outcome: 'not-kept', steps: ['save'] }, saved);
  }
});

test('without a connection the page stays: a reload would show the offline screen', async () => {
  const offline = async () => { throw new Error('offline'); };
  assert.deepEqual(await update({ work: {}, fetchImpl: offline }), { outcome: 'offline', steps: [] });
});

test('the update waits for a photo being read or a plan being computed', async () => {
  assert.deepEqual(await update({ work: { isBusy: () => true } }), { outcome: 'waiting', steps: [] });
  // Started while the connection was being checked.
  let busy = false;
  const fetchImpl = async () => { busy = true; return { ok: true, json: async () => ({ version: 'bbb' }) }; };
  assert.deepEqual(await update({ work: { isBusy: () => busy }, fetchImpl }), { outcome: 'waiting', steps: [] });
});

test('an atelier that closes takes only its own job away', () => {
  const first = setWorkOnScreen({ isBusy: () => true, save: () => 'full' });
  const second = setWorkOnScreen({ isBusy: () => true, save: () => 'full' });
  first();
  assert.equal(updateWaits(), true);
  second();
  assert.equal(updateWaits(), false);
});

test('the page and the server get the same version, the commit of the deployment', async () => {
  const before = process.env.VERCEL_GIT_COMMIT_SHA;
  const url = pathToFileURL(path.join(ROOT, 'next.config.mjs')).href;
  try {
    process.env.VERCEL_GIT_COMMIT_SHA = 'abc123';
    assert.equal((await import(`${url}?deployed`)).default.env.NEXT_PUBLIC_APP_VERSION, 'abc123');
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    assert.equal((await import(`${url}?local`)).default.env.NEXT_PUBLIC_APP_VERSION, '');
  } finally {
    if (before === undefined) delete process.env.VERCEL_GIT_COMMIT_SHA;
    else process.env.VERCEL_GIT_COMMIT_SHA = before;
  }
  const route = read('src/app/api/version/route.ts');
  assert.match(route, /force-dynamic/);
  assert.match(route, /version: APP_VERSION/);
  assert.match(route, /no-store/);
});

const FILE = 'src/components/AppUpdateBanner.tsx';
const WORDS = {
  fr: ['Une nouvelle version de QatliA est disponible.', 'Mettre à jour', 'Vos pièces sont gardées.', 'Pas de connexion', 'Terminez-le', 'Fermer'],
  en: ['A new version of QatliA is available.', 'Update', 'Your pieces are kept.', 'No connection', 'Finish it', 'Close'],
  ar: ['تتوفر نسخة جديدة من QatliA.', 'تحديث', 'قطعك محفوظة.', 'لا يوجد اتصال', 'أكمله', 'إغلاق'],
};

test('the banner says it in every language, and can be closed', () => {
  for (const [locale, [text, cta, kept, offline, notKept, close]] of Object.entries(WORDS)) {
    const view = (props) => renderComponent(FILE, 'AppUpdateBannerView', { onUpdate() {}, onClose() {}, ...props }, locale);
    const html = view({ keepsWork: true });
    for (const word of [text, cta, kept, `aria-label="${close}"`]) assert.ok(html.includes(word), `${locale}: ${word}`);
    assert.ok(!view({}).includes(kept), `${locale}: no job, nothing said about it`);
    assert.ok(view({ problem: 'offline' }).includes(offline), `${locale} offline`);
    assert.ok(view({ problem: 'not-kept', keepsWork: true }).includes(notKept), `${locale} not kept`);
    assert.ok(!view({ problem: 'not-kept', keepsWork: true }).includes(kept), `${locale}: never both`);
  }
});

// Orange is the page's main action, « Optimiser le plan » (owner, 28/12/2026).
test('the banner leaves the orange to the main button of the page', () => {
  assert.doesNotMatch(renderComponent(FILE, 'AppUpdateBannerView', { onUpdate() {}, onClose() {} }), /bg-brand-/);
});

test('nothing is rendered on the server, and every page mounts it', () => {
  const stubs = { 'next/navigation': { usePathname: () => '/atelier' } };
  const { loadComponentModule } = require('./helpers/render-component');
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { AppUpdateBanner } = loadComponentModule(FILE, 'fr', stubs);
  assert.equal(renderToStaticMarkup(React.createElement(AppUpdateBanner)), '');
  assert.match(read('src/components/ClientShell.tsx'), /<AppUpdateBanner \/>/);
});

test('the atelier holds the update while anything would be lost, saves included', () => {
  const atelier = read('src/app/(site)/atelier/page.tsx');
  const start = atelier.indexOf('const updateMustWait = () =>');
  assert.ok(start > 0);
  const hold = atelier.slice(start, atelier.indexOf('useEffect(', start));
  for (const reason of ['isOptimizing', 'isProcessingVision', 'isDownloadingPdf', 'isSavingPreset', 'isQuotationDialogOpen', 'isAuthModalOpen', 'resumeOffer', 'resumeRequest', 'directionRequest !== null', "nameSaveState === 'saving'", 'savesRunningRef.current > 0']) {
    assert.ok(hold.includes(reason), reason);
  }
  // A photo read but not stored yet lives in this page only.
  assert.match(hold, /keeper\.freshImage\(\) !== null && sheet\.keeper\.knownPath\(\) === null/);
  assert.match(atelier, /save: \(\) => writeAtelierDraft\(window\.sessionStorage, leaveDraftRef\.current\(\)\)/);
  // Counted where every plan is saved: a run, and a direction put back from memory (« Sens des pièces »).
  const savePlan = atelier.slice(atelier.indexOf('const savePlan = '), atelier.indexOf('const handleRunOptimization = '));
  assert.match(savePlan, /savesRunningRef\.current \+= 1;[^]*persistProject\(plan, 'optimize'\)[^]*savesRunningRef\.current -= 1;/);
  assert.equal(atelier.match(/persistProject\([^)]*'optimize'\)/g).length, 1);
});
