const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// The read again of a photo (src/app/api/whatsapp/photo-retry/route.ts): only
// a job signed with the app secret is read, once, with the photo flow's
// `retry`, and its answers go out like the webhook's.

const APP_SECRET = 'wa_app_secret_9f3k';
const state = {};
function reset() {
  Object.assign(state, { photoCalls: [], unanswered: [], queueCalls: [], examples: [], delivered: [], pictures: [], outcome: 'handled', clientArgs: null, accounts: false });
}
reset();

stubModule('@/lib/whatsapp/account', {
  accountsEnabled: async () => state.accounts,
});

const DB = { __db: true };
stubModule('@supabase/supabase-js', {
  createClient: (...args) => {
    state.clientArgs = args;
    return DB;
  },
});
stubModule('@/lib/whatsapp/photo', {
  handlePhoto: async (input) => {
    state.photoCalls.push(input);
    return state.outcome;
  },
});
stubModule('@/lib/whatsapp/comma-question', {
  commaHold: (input) => Object.assign(async () => true, { input }),
  commaRemind: (input) => Object.assign(async () => true, { input }),
  sendUnansweredPlan: async (input) => {
    state.unanswered.push(input);
    return 'sent';
  },
});
stubModule('@/lib/whatsapp/photo-queue', {
  readQueuedPhoto: async (input) => {
    state.queueCalls.push(input);
    // The turn is taken by another photo, then the wait ends.
    await input.read(false);
    return input.read(true);
  },
});
stubModule('@/lib/whatsapp/deliver-example', {
  deliverExample: async (db, config, waId, caption, kind) => {
    state.examples.push({ waId, caption, kind });
    return true;
  },
});
stubModule('@/lib/whatsapp/deliver', {
  deliver: async (db, config, waId, body, kind) => {
    state.delivered.push({ db, waId, body, kind });
    return true;
  },
  deliverPicture: async (db, config, waId, link, kind, startedAt, card) => {
    state.pictures.push({ waId, link, kind, card });
    return true;
  },
  describeError: (error) => String(error),
});

const { POST, maxDuration } = loadTsModule('src/app/api/whatsapp/photo-retry/route.ts');
const { signRetry, RETRY_HEADER } = loadTsModule('src/lib/whatsapp/photo-retry.ts');

const ENV = {
  WHATSAPP_APP_SECRET: APP_SECRET,
  WHATSAPP_VERIFY_TOKEN: 'v',
  WHATSAPP_ACCESS_TOKEN: 'wa_access_token_5h1',
  WHATSAPP_PHONE_NUMBER_ID: '1055550001',
  WHATSAPP_BOT_ENABLED: 'true',
  NEXT_PUBLIC_SUPABASE_URL: 'https://real.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'sbsvc_real',
};

async function withEnv(fn) {
  const saved = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
  Object.assign(process.env, ENV);
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const job = (over = {}) => ({ waId: '212614119121', wamid: 'wamid.N1', mediaId: 'media-1', lang: 'ar', at: Date.now(), ...over });
function post(body, signature = signRetry(body, APP_SECRET)) {
  return new Request('https://qatlia.example/api/whatsapp/photo-retry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(signature ? { [RETRY_HEADER]: signature } : {}) },
    body,
  });
}

// حمدالله and D-EBRAHIM, 28/11/2026: the read again stopped at 46 s like the
// first. Fluid compute is on (project default 300 s, the most Hobby allows):
// the read again, a request of its own, gets 300 s.
test('the read again has 300 s, the most the platform gives a function', () => {
  assert.equal(maxDuration, 300);
});

test('a signed job: the photo is read again, with retry, and its answers go to that number', async () => {
  reset();
  await withEnv(async () => {
    const response = await POST(post(JSON.stringify(job())));
    assert.equal(response.status, 200);
    assert.equal(state.photoCalls.length, 1);
    const call = state.photoCalls[0];
    assert.equal(call.retry, true);
    assert.equal(call.scheduleRetry, undefined, 'read again once only');
    assert.equal(call.db, DB);
    assert.equal(call.lang, 'ar');
    assert.deepEqual(
      { kind: call.event.kind, waId: call.event.waId, wamid: call.event.wamid, mediaId: call.event.mediaId },
      { kind: 'image', waId: '212614119121', wamid: 'wamid.N1', mediaId: 'media-1' },
    );
    assert.equal(await call.deliver('نص', 'photo_failed'), true);
    assert.deepEqual(state.delivered.map((d) => [d.waId, d.body, d.kind]), [['212614119121', 'نص', 'photo_failed']]);
    await call.deliverImage('https://qatlia.ma/w/k/plan.jpg', 'c', 'photo_result', { body: 'b' });
    assert.equal(state.pictures[0].waId, '212614119121');
  });
});

test('the photos sent with this one are counted from when it came, not from the read again', async () => {
  reset();
  await withEnv(async () => {
    const photoAt = Date.now() - 50_000;
    await POST(post(JSON.stringify(job({ photoAt }))));
    assert.equal(state.photoCalls[0].photosSince.getTime(), photoAt);
    // An older job without it: the read again's own time, as before.
    reset();
    await POST(post(JSON.stringify(job())));
    assert.equal(state.photoCalls[0].photosSince, undefined);
  });
});

// A photo sent after the plan, read again: it keeps the slot it took (follow-up.ts).
test('the slot of a photo sent after the plan is handed to the read again', async () => {
  reset();
  await withEnv(async () => {
    await POST(post(JSON.stringify(job({ followUp: 2 }))));
    assert.equal(state.photoCalls[0].followUpSlot, 2);
    assert.equal(state.photoCalls[0].retry, true);
    reset();
    await POST(post(JSON.stringify(job())));
    assert.equal(state.photoCalls[0].followUpSlot, undefined);
    assert.equal(state.photoCalls[0].urgentSlot, undefined);
    // One more sheet for someone in a hurry (urgent.ts).
    reset();
    await POST(post(JSON.stringify(job({ urgent: 1 }))));
    assert.equal(state.photoCalls[0].urgentSlot, 1);
    assert.equal(state.photoCalls[0].retry, true);
  });
});

// Account mode (spec 2026-12-19-whatsapp-comptes): the read again is charged
// to the account like the first; no slot of a plan or of a hurry there.
test('account mode: the read again goes through the account, without slots', async () => {
  reset();
  await withEnv(async () => {
    await POST(post(JSON.stringify(job())));
    assert.equal(state.photoCalls[0].accounts, false);
    reset();
    state.accounts = true;
    await POST(post(JSON.stringify(job({ followUp: 2 }))));
    assert.equal(state.photoCalls[0].accounts, true);
    assert.equal(state.photoCalls[0].followUpSlot, undefined);
    assert.equal(state.photoCalls[0].urgentSlot, undefined);
  });
});

// The button under the plan that asks for the login link (spec 2026-12-19-whatsapp-connexion).
test('the read again offers the login link under its plan too', async () => {
  reset();
  await withEnv(async () => {
    await POST(post(JSON.stringify(job())));
    const buttons = [{ id: 'login', title: '🔑 افتح الحساب ديالي' }];
    assert.equal(await state.photoCalls[0].offerLogin('📂 نص', buttons), true);
    assert.deepEqual(state.delivered.map((d) => [d.waId, d.body, d.kind]), [['212614119121', '📂 نص', 'login_offer']]);
  });
});

// Many photos sent at once (22/12/2026): this one waits here for its turn,
// then gets its first read, answered like the webhook's.
test('a photo waiting for its turn: a first read, not a read again', async () => {
  reset();
  state.accounts = true;
  await withEnv(async () => {
    const at = Date.now();
    await POST(post(JSON.stringify(job({ at, photoAt: at - 1000, together: { first: 'wamid.A1', since: at - 21_000 } }))));
    assert.equal(state.queueCalls.length, 1);
    assert.equal(state.queueCalls[0].waId, '212614119121');
    assert.equal(state.queueCalls[0].since.getTime(), at - 21_000);
    const [inTurn, afterTheWait] = state.photoCalls;
    assert.deepEqual([inTurn.unlimited, afterTheWait.unlimited], [false, true]);
    assert.equal(inTurn.retry, undefined);
    assert.equal(inTurn.accounts, true);
    assert.deepEqual(inTurn.queued, { first: 'wamid.A1', since: new Date(at - 21_000) });
    assert.equal(inTurn.photosSince.getTime(), at - 1000);
    assert.equal(await inTurn.deliverExample('مثال'), true);
    assert.deepEqual(state.examples, [{ waId: '212614119121', caption: 'مثال', kind: 'photo_failed' }]);
    await inTurn.deliverChoice('لائحة', [{ id: 'list_ok', title: '✅' }]);
    assert.equal(state.delivered[0].kind, 'drawing_proposal');

    // Stopped on our side: read again in one more request, as a plain read again.
    const posted = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      posted.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response('ok', { status: 200 });
    };
    try {
      assert.equal(await inTurn.scheduleRetry(), true);
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(posted[0].url, 'https://qatlia.example/api/whatsapp/photo-retry');
    assert.equal(posted[0].body.together, undefined);
    assert.equal(posted[0].body.mediaId, 'media-1');
  });
});

// « 195 or 19,5? » before the plan (comma-question.ts): it goes from here when no answer comes.
test('a plan waiting for an answer: sent after the wait, the photo never read again', async () => {
  reset();
  state.accounts = true;
  await withEnv(async () => {
    await POST(post(JSON.stringify(job({ held: { readId: 'read-1', code: 'abc' } }))));
    assert.equal(state.photoCalls.length, 0);
    assert.equal(state.queueCalls.length, 0);
    const [plan] = state.unanswered;
    assert.deepEqual([plan.waId, plan.lang, plan.readId, plan.code], ['212614119121', 'ar', 'read-1', 'abc']);
    await plan.offerLogin('📂', []);
    assert.equal(state.delivered[0].kind, 'login_offer');
  });
});

test('a photo read here, again or after its turn, asks about its doubtful sizes too', async () => {
  const at = Date.now();
  for (const over of [{}, { at, together: { first: 'wamid.A1', since: at - 21_000 } }]) {
    reset();
    state.accounts = true;
    await withEnv(async () => {
      await POST(post(JSON.stringify(job(over))));
      const { ask, startWait } = state.photoCalls[0].hold.input;
      await ask('؟', []);
      assert.equal(state.delivered[0].kind, 'comma_question');
      // The same photo sent again while its plan waits: the question again.
      await state.photoCalls[0].remind.input.askChoice('؟', [], 'comma_edit');
      assert.equal(state.delivered[1].kind, 'comma_edit');
      const posted = [];
      const original = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        posted.push(JSON.parse(init.body));
        return new Response('ok', { status: 200 });
      };
      try {
        assert.equal(await startWait({ readId: 'read-1', code: 'abc' }), true);
      } finally {
        globalThis.fetch = original;
      }
      assert.deepEqual(posted[0].held, { readId: 'read-1', code: 'abc' });
      assert.equal(posted[0].together, undefined);
    });
  }
});

test('no signature, a wrong one, or an old job: refused, nothing read', async () => {
  reset();
  await withEnv(async () => {
    const body = JSON.stringify(job());
    assert.equal((await POST(post(body, null))).status, 401);
    assert.equal((await POST(post(body, signRetry(body, 'other')))).status, 401);
    const old = JSON.stringify(job({ at: Date.now() - 10 * 60 * 1000 }));
    assert.equal((await POST(post(old))).status, 401);
    assert.equal(state.photoCalls.length, 0);
  });
});

test('the bot turned off meanwhile: nothing read', async () => {
  reset();
  await withEnv(async () => {
    process.env.WHATSAPP_BOT_ENABLED = 'false';
    const response = await POST(post(JSON.stringify(job())));
    assert.equal(response.status, 200);
    assert.equal(state.photoCalls.length, 0);
  });
});
