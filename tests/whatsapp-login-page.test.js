const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// The page of the login link (spec 2026-12-19-whatsapp-connexion §1): opening
// it does nothing, so a link preview or a phone's security scan never uses the
// one-time token; the tap on its button posts the token, which logs in and
// lands on the projects. Owner's choice, 19/12: a page with one button.

const ROOT = path.resolve(__dirname, '..');
const state = {};
function reset() {
  Object.assign(state, { verifyCalls: [], verifyError: null });
}
reset();

stubModule('@/lib/supabase/server', {
  createClient: () => ({
    auth: {
      verifyOtp: async (params) => {
        state.verifyCalls.push(params);
        return { data: {}, error: state.verifyError };
      },
    },
  }),
});

const { POST, GET } = loadTsModule(path.join(ROOT, 'src/app/(site)/auth/whatsapp/confirm/route.ts'));
const { loginPageView } = loadTsModule(path.join(ROOT, 'src/lib/whatsapp/login-page.ts'));

const PAGE = fs.readFileSync(path.join(ROOT, 'src/app/(site)/auth/whatsapp/page.tsx'), 'utf8');

function post(fields) {
  const body = new URLSearchParams(fields);
  return new Request('https://qatlia.ma/auth/whatsapp/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
}

test('opening the page verifies nothing: the token only goes out in a form posted by the tap', () => {
  assert.doesNotMatch(PAGE, /supabase|verifyOtp/i);
  assert.match(PAGE, /method="post"/);
  assert.match(PAGE, /action="\/auth\/whatsapp\/confirm"/);
  assert.match(PAGE, /name="t"/);
});

test('the page in the language of the chat, with one button', () => {
  assert.deepEqual(loginPageView({ t: 'hash-1', l: 'ar' }), {
    mode: 'open',
    lang: 'ar',
    token: 'hash-1',
    title: 'الحساب ديالك فـ QatliA',
    button: 'افتح الحساب ديالي',
  });
  const fr = loginPageView({ t: 'hash-1', l: 'fr' });
  assert.equal(fr.title, 'Votre compte QatliA');
  assert.equal(fr.button, 'Ouvrir mon compte');
  assert.equal(loginPageView({ t: 'hash-1' }).lang, 'ar', 'darija by default');
  assert.equal(loginPageView({ t: ['hash-1', 'x'], l: ['fr'] }).token, 'hash-1');
});

test('an expired link, or none: the way to ask for another', () => {
  for (const params of [{ t: 'hash-1', l: 'fr', expired: '1' }, { l: 'fr' }, { t: '', l: 'fr' }]) {
    assert.deepEqual(loginPageView(params), {
      mode: 'expired',
      lang: 'fr',
      token: null,
      title: 'Votre compte QatliA',
      text: 'Ce lien a expiré. Demandez-en un nouveau sur WhatsApp.',
      button: 'Ouvrir WhatsApp',
      href: 'https://wa.me/212726263686?text=connexion',
    });
  }
  const ar = loginPageView({ expired: '1', l: 'ar' });
  assert.equal(ar.text, 'هاد الرابط سالا. طلب رابط جديد فواتساب.');
  assert.equal(ar.button, 'حل واتساب');
  assert.equal(ar.href, `https://wa.me/212726263686?text=${encodeURIComponent('دخول')}`);
});

test('the tap logs in and lands on the projects', async () => {
  reset();
  const res = await POST(post({ t: 'hash-1', l: 'fr' }));
  assert.deepEqual(state.verifyCalls, [{ type: 'email', token_hash: 'hash-1' }]);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), 'https://qatlia.ma/history');
});

test('a used or expired link: the expired page, never another address', async () => {
  reset();
  state.verifyError = { message: 'Token has expired or is invalid' };
  const errors = test.mock.method(console, 'error', () => {});
  try {
    const res = await POST(post({ t: 'hash-1', l: 'fr', next: 'https://evil.example' }));
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), 'https://qatlia.ma/auth/whatsapp?expired=1&l=fr');
    const said = errors.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
    assert.doesNotMatch(said, /hash-1/);
  } finally {
    errors.mock.restore();
  }
  reset();
  const none = await POST(post({ l: 'zz' }));
  assert.equal(none.headers.get('location'), 'https://qatlia.ma/auth/whatsapp?expired=1&l=ar');
  assert.equal(state.verifyCalls.length, 0);
});

test('GET on confirm never verifies', async () => {
  reset();
  const res = await GET(new Request('https://qatlia.ma/auth/whatsapp/confirm?t=hash-1'));
  assert.equal(res.status, 405);
  assert.equal(state.verifyCalls.length, 0);
});
