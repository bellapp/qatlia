const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { loadTsModule } = require('./helpers/load-ts-module');
const { stubModule } = require('./helpers/stub-module');

// Route-level behaviour of the WhatsApp webhook: Meta verification handshake,
// signature check, routing of inbound messages and human-relay on echoes.
// The store, the Graph sender, the assistant and the Supabase client are stubs;
// the config, signature, payload, router and copy modules are the real ones.

const APP_SECRET = 'wa_app_secret_9f3k';
const VERIFY_TOKEN = 'wa_verify_token_7d2';
const PHONE_NUMBER_ID = '1055550001';
const WA_ID = '212600000001';
const WA_ID_2 = '212600000002';

class WhatsAppTablesMissingError extends Error {
  constructor() {
    super('[whatsapp] tables missing');
    this.name = 'WhatsAppTablesMissingError';
  }
}

const state = {};

function resetState() {
  Object.assign(state, {
    contacts: new Map(),
    sent: [],
    images: [],
    imageResult: () => 'wamid.IMG',
    cards: [],
    cardResult: () => 'wamid.CARD',
    sendResult: (n) => (n === 1 ? 'wamid.OUT' : `wamid.OUT.${n}`),
    outbound: [],
    storedWamids: new Set(),
    greetingWon: () => true,
    greetClaims: [],
    greetReleases: [],
    imageHintCount: 0,
    recordFailedError: null,
    countCalls: [],
    updates: [],
    claims: [],
    claimResult: () => true,
    upsertFailFor: null,
    claimError: null,
    assistantCalls: [],
    assistantResult: () => null,
    latestRead: () => null,
    latestId: () => null,
    followUp: () => null,
    refused: null,
    urgentOpen: false,
    urgentSlot: 1,
    urgentClaims: 0,
    readRunning: () => false,
    stored: [],
    storeResult: () => STORED,
    assistantCount: 0,
    historyCalls: [],
    clientArgs: null,
    photoCalls: [],
    photoOutcome: 'hint',
    voiceCalls: [],
    voiceResult: () => ({ status: 'heard', text: 'شحال الثمن؟' }),
    voiceCount: 1,
    inboundCounts: [],
    inboundBodies: [],
    setBodyError: null,
    updateError: null,
    budget: () => 15000,
    afterCalls: [],
    newer: () => [],
    redirectCount: 0,
    history: null,
    typedCalls: [],
    typedOutcome: 'fallback',
    drawingCalls: [],
    drawingOutcome: 'none',
    furnitureCalls: [],
    furnitureOutcome: 'fallback',
    panelCalls: [],
    panelOutcome: 'fallback',
    panelSize: null,
    askPanelCalls: [],
    askPanelResult: null,
    order: [],
    readWait: 'none',
    readWaitCalls: [],
    imageCount: 0,
    albumCount: 0,
    botCountError: null,
    inboundCountError: null,
    // Account mode (migration 032) off unless a test turns it on: the fake
    // tables would all look present otherwise.
    accounts: false,
    linked: () => null,
    balance: () => 20,
    noCreditsCount: 0,
    loginCalls: [],
    linkAsks: [],
    linkAnswers: [],
    linkAskResult: 'asked',
    // The first inbound row with this text lately (firstInboundWithBody): none unless a test says.
    firstSame: () => null,
    firstSameCalls: [],
    // The bot wrote to the number lately (botSpokeSince): no unless a test says.
    botSpoke: () => false,
    botSpokeCalls: [],
    // Taps on 📄 (sendPlanPdf): the real one is tested in whatsapp-plan-pdf.test.js.
    pdfCalls: [],
    commaCalls: [],
    // A message that is no tap: not an answer about a size unless a test says.
    commaAnswer: 'none',
    // A voice note under « write the right size » (handleCommaVoice): not one unless a test says.
    commaVoice: 'none',
    commaVoiceCalls: [],
  });
}
resetState();

// The login link (spec 2026-12-19-whatsapp-connexion): the real one is tested in whatsapp-login-link.test.js.
// Linking a site account (spec §3): the real one is tested in whatsapp-link-account.test.js.
stubModule('@/lib/whatsapp/link-account', {
  parseLinkRequest: (text) => (/^ربط ([A-Z2-9]{6})$/.exec((text ?? '').trim()) ?? [])[1] ?? null,
  askLinkConfirmation: async (input) => {
    state.linkAsks.push(input);
    return state.linkAskResult;
  },
  answerLinkConfirmation: async (input) => {
    state.linkAnswers.push(input);
    return 'linked';
  },
});
stubModule('@/lib/whatsapp/login-link', {
  isLoginRequest: (text) => ['login', 'دخول'].includes((text ?? '').trim()),
  sendLoginLink: async (input) => {
    state.loginCalls.push(input);
    return 'sent';
  },
});
// « 195 or 19,5? » before the plan: the real one is tested in whatsapp-comma-question.test.js.
stubModule('@/lib/whatsapp/comma-question', {
  commaHold: (input) => Object.assign(async () => true, { input }),
  handleCommaAnswer: async (input) => {
    state.commaCalls.push(input);
    return (input.text ?? '').startsWith('comma:') ? 'handled' : state.commaAnswer;
  },
  commaRemind: (input) => Object.assign(async () => true, { input }),
  handleCommaVoice: async (input) => {
    state.commaVoiceCalls.push(input);
    return state.commaVoice;
  },
});
stubModule('@/lib/whatsapp/plan-pdf', {
  PLAN_PDF_KIND: 'plan_pdf',
  sendPlanPdf: async (input) => {
    state.pdfCalls.push(input);
    return 'sent';
  },
});
stubModule('@/lib/whatsapp/account', {
  accountsEnabled: async () => state.accounts,
  linkedAccount: async (db, waId) => state.linked(waId),
  accountBalance: async (db, userId) => state.balance(userId),
});

const DB = { __db: true };

stubModule('@supabase/supabase-js', {
  createClient: (...args) => {
    state.clientArgs = args;
    return DB;
  },
});
stubModule('@/lib/whatsapp/store', {
  SEND_FAILED_KIND: 'send_failed',
  PANEL_NOTED_KIND: 'panel_noted',
  WhatsAppTablesMissingError,
  upsertContact: async (db, input) => {
    assert.equal(db, DB);
    if (state.upsertFailFor === input.waId) throw new Error('boom');
    if (!state.contacts.has(input.waId)) {
      state.contacts.set(input.waId, { waId: input.waId, lang: 'fr', greetedAt: null, handoffUntil: null });
    }
    // Like the real store: fromAd is true when a referral is stored or this event carries one.
    const stored = state.contacts.get(input.waId);
    const fromAd = stored.fromAd === true || input.referral !== null;
    stored.fromAd = fromAd;
    return { ...stored, fromAd };
  },
  claimInbound: async (db, input) => {
    if (state.claimError) throw state.claimError;
    state.claims.push(input);
    return state.claimResult(input);
  },
  recordOutbound: async (db, input) => {
    if (input.kind === 'send_failed' && state.recordFailedError) throw state.recordFailedError;
    if (input.wamid && state.storedWamids.has(input.wamid)) return false;
    if (input.wamid) state.storedWamids.add(input.wamid);
    state.outbound.push(input);
    return true;
  },
  claimGreeting: async (db, waId, at) => {
    state.greetClaims.push({ waId, at });
    const won = state.greetingWon(waId);
    const contact = state.contacts.get(waId);
    if (won && contact) contact.greetedAt = at;
    return won;
  },
  releaseGreeting: async (db, waId, at) => {
    state.greetReleases.push({ waId, at });
    const contact = state.contacts.get(waId);
    if (contact && contact.greetedAt === at) contact.greetedAt = null;
  },
  countBotMessages: async (db, waId, kind, since) => {
    state.countCalls.push({ waId, kind, since });
    if (state.botCountError) throw state.botCountError;
    // Like the real store: the messages this test already logged count too.
    const logged = state.outbound.filter((row) => row.waId === waId && row.direction === 'bot' && row.kind === kind).length;
    if (kind === 'redirect') return state.redirectCount + logged;
    if (kind === 'no_credits') return state.noCreditsCount + logged;
    if (kind === 'ack_nudge') return logged;
    if (kind === 'unsupported_reply') return since.getTime() < Date.now() ? logged : 0;
    return state.imageHintCount;
  },
  inboundAfter: async (db, waId, wamid) => {
    state.afterCalls.push({ waId, wamid });
    return state.newer(state.afterCalls.length, wamid);
  },
  updateContact: async (db, waId, patch) => {
    if (state.updateError) throw state.updateError;
    state.updates.push({ waId, patch });
    const contact = state.contacts.get(waId);
    if (contact) Object.assign(contact, patch);
  },
  recentHistory: async (db, waId, limit, excludeWamid) => {
    state.order.push('history');
    state.historyCalls.push({ waId, limit, excludeWamid });
    // The contact wrote once (the language is known: taps get one language), then the bot answered.
    return state.history ?? [{ direction: 'user', body: 'Salut, une question' }, { direction: 'bot', body: 'Bonjour' }];
  },
  countAssistantReplies: async () => state.assistantCount,
  countInboundMessages: async (db, waId, kind, since) => {
    state.inboundCounts.push({ waId, kind, since });
    if (state.inboundCountError) throw state.inboundCountError;
    if (kind === 'album') return state.albumCount;
    return kind === 'image' ? state.imageCount : state.voiceCount;
  },
  setInboundBody: async (db, wamid, body) => {
    assert.equal(db, DB);
    if (state.setBodyError) throw state.setBodyError;
    state.inboundBodies.push({ wamid, body });
  },
  firstInboundWithBody: async (db, waId, body, since) => {
    state.firstSameCalls.push({ waId, body, since });
    return state.firstSame(waId, body);
  },
  botSpokeSince: async (db, waId, since) => {
    state.botSpokeCalls.push({ waId, since });
    return state.botSpoke(waId, since);
  },
});
stubModule('@/lib/whatsapp/voice', {
  assistantBudgetMs: (elapsed) => {
    const budget = state.budget(elapsed, state.order.length);
    state.order.push(`budget:${budget}`);
    return budget;
  },
  hearVoice: async (input) => {
    state.voiceCalls.push(input);
    return state.voiceResult(input);
  },
});
stubModule('@/lib/whatsapp/send', {
  sendText: async (config, to, body) => {
    state.sent.push({ to, body, config });
    return state.sendResult(state.sent.length);
  },
  sendButtons: async (config, to, body, buttons) => {
    state.sent.push({ to, body, config, buttons });
    return state.sendResult(state.sent.length);
  },
  sendList: async (config, to, body, _label, list) => {
    state.sent.push({ to, body, config, list });
    return state.sendResult(state.sent.length);
  },
  sendImage: async (config, to, link, caption) => {
    state.images.push({ to, link, caption, afterTexts: state.sent.length });
    return state.imageResult();
  },
  sendPlanCard: async (config, to, card) => {
    state.cards.push({ to, card });
    return state.cardResult();
  },
});
stubModule('@/lib/whatsapp/plan-picture-store', {
  storePlanPicture: async (db, code, bytes) => {
    state.stored.push({ code, bytes: bytes.length });
    return state.storeResult();
  },
});
stubModule('@/lib/whatsapp/photo-store', {
  latestPhotoRead: async (db, waId, now) => state.latestRead(waId, now),
  latestReadId: async (db, waId) => state.latestId(waId),
  photoReadRunning: async (db, waId, now) => state.readRunning(waId, now),
});
stubModule('@/lib/whatsapp/follow-up', {
  followUpRead: async (db, waId, now) => state.followUp(waId, now),
});
// saysUrgent is pure: the real one; the rest is tested in whatsapp-urgent.test.js.
const { saysUrgent } = loadTsModule('src/lib/whatsapp/urgent.ts');
stubModule('@/lib/whatsapp/urgent', {
  saysUrgent,
  refusedPhoto: async () => state.refused,
  urgentRead: async () => (state.urgentOpen ? { id: 'read-1', code: null } : null),
  claimUrgent: async () => {
    state.urgentClaims += 1;
    return state.urgentSlot;
  },
});
stubModule('@/lib/whatsapp/photo', {
  handlePhoto: async (input) => {
    state.photoCalls.push(input);
    return state.photoOutcome;
  },
});
stubModule('@/lib/whatsapp/read-wait', {
  waitForPhotoRead: async (db, waId, receivedAt) => {
    state.order.push('wait');
    state.readWaitCalls.push({ waId, receivedAt });
    return state.readWait;
  },
});
stubModule('@/lib/whatsapp/typed-list', {
  handleTypedList: async (input) => {
    state.order.push('typed');
    state.typedCalls.push(input);
    return state.typedOutcome;
  },
});
// drawingReply is pure: the real one; the answer itself is tested in whatsapp-drawing-answer.test.js.
const { drawingReply } = loadTsModule('src/lib/whatsapp/drawing-answer.ts');
stubModule('@/lib/whatsapp/drawing-answer', {
  drawingReply,
  handleDrawingAnswer: async (input) => {
    state.drawingCalls.push(input);
    return state.drawingOutcome;
  },
});
// furnitureSize is pure: the real one; the handler is tested in whatsapp-typed-furniture.test.js.
const { furnitureSize } = loadTsModule('src/lib/whatsapp/typed-furniture.ts');
stubModule('@/lib/whatsapp/typed-furniture', {
  furnitureSize,
  handleTypedFurniture: async (input) => {
    state.order.push('furniture');
    state.furnitureCalls.push(input);
    return state.furnitureOutcome;
  },
});
stubModule('@/lib/whatsapp/panel-change', {
  handlePanelChange: async (input) => {
    state.panelCalls.push(input);
    return state.panelOutcome;
  },
  panelSizeInMessage: () => state.panelSize,
});
// Never the real model in these tests.
const askPanelSize = async (input) => {
  state.askPanelCalls.push(input);
  return state.askPanelResult;
};
stubModule('@/lib/whatsapp/panel-model', {
  askPanelSize,
  panelAsker: (config) =>
    config.openrouterKey ? (text) => askPanelSize({ text, apiKey: config.openrouterKey, model: config.model }) : undefined,
});
stubModule('@/lib/whatsapp/assistant', {
  HISTORY_MESSAGES: 10,
  askAssistant: async (input) => {
    state.assistantCalls.push(input);
    return state.assistantResult(input);
  },
});

const { COPY, MENU_BUTTONS, PRICING_TRY, greeting, siteQuestion, exampleCaption, EXAMPLE_FICHE_URL, panelNoted } = loadTsModule('src/lib/whatsapp/copy.ts');
// Arabic letters get the darija-only greeting; the ad (referral, pre-filled text) both languages, darija first.
// The text messages logged, without the example cut list sent after the greeting (tested at the end).
const textOutbound = () => state.outbound.filter((row) => row.kind !== 'example');
const GREETING_AR = greeting({ lang: 'ar', bilingual: false, voice: true }).text;
const GREETING_AD = greeting({ lang: 'ar', bilingual: true, voice: true }).text;
const { GET, POST, dynamic, maxDuration } = loadTsModule('src/app/api/whatsapp/webhook/route.ts');
const { supportWhatsAppUrl } = loadTsModule('src/lib/support.ts');

const ENV_KEYS = [
  'WHATSAPP_APP_SECRET',
  'WHATSAPP_VERIFY_TOKEN',
  'WHATSAPP_ACCESS_TOKEN',
  'WHATSAPP_PHONE_NUMBER_ID',
  'WHATSAPP_GRAPH_VERSION',
  'WHATSAPP_BOT_ENABLED',
  'WHATSAPP_HANDOFF_MODE',
  'WHATSAPP_BOT_SCOPE',
  'WHATSAPP_BOT_MODEL',
  'WHATSAPP_PHOTO_DAILY_CAP',
  'WHATSAPP_VOICE_ENABLED',
  'WHATSAPP_VOICE_MODEL',
  'OPENROUTER_API_KEY',
  'OPENROUTER_MODEL',
  'WHATSAPP_REPLY_SETTLE_MS',
  'WHATSAPP_ALBUM_WAIT_MS',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
];

// Scope 'all' keeps the routing tests independent of the ad gate; the gate has its own tests.
const CONFIGURED = {
  WHATSAPP_BOT_SCOPE: 'all',
  // No wait for a following message in the tests; the default has its own test.
  WHATSAPP_REPLY_SETTLE_MS: '0',
  // No wait for the photos of an album either; the default has its own test.
  WHATSAPP_ALBUM_WAIT_MS: '0',
  WHATSAPP_APP_SECRET: APP_SECRET,
  WHATSAPP_VERIFY_TOKEN: VERIFY_TOKEN,
  WHATSAPP_ACCESS_TOKEN: 'wa_access_token_5h1',
  WHATSAPP_PHONE_NUMBER_ID: PHONE_NUMBER_ID,
  WHATSAPP_BOT_ENABLED: 'true',
  OPENROUTER_API_KEY: 'sk-or-real-key',
  NEXT_PUBLIC_SUPABASE_URL: 'https://real.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'sbsvc_real',
};

function withEnv(overrides, fn) {
  const saved = {};
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) process.env[key] = value;
  }
  const restore = () => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  };
  return Promise.resolve().then(fn).finally(restore);
}

const textMessage = (id, from, body) => ({ from, id, type: 'text', text: { body } });

function messagesPayload(messages) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              contacts: messages.map((m) => ({ wa_id: m.from, profile: { name: 'Karim' } })),
              messages,
            },
          },
        ],
      },
    ],
  };
}

const imageMessage = (id, from) => ({ from, id, type: 'image', image: { id: `media-${id}` } });

function echoPayload(to, body, id) {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'smb_message_echoes',
            value: {
              metadata: { phone_number_id: PHONE_NUMBER_ID },
              message_echoes: [{ ...(id ? { id } : {}), to, type: 'text', text: { body } }],
            },
          },
        ],
      },
    ],
  };
}

const sign = (rawBody, secret = APP_SECRET) =>
  `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;

function signedPost(payload) {
  // Whitespace on purpose: the signature must be over the exact string sent.
  const rawBody = JSON.stringify(payload, null, 1);
  return new Request('https://qatlia.example/api/whatsapp/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': sign(rawBody) },
    body: rawBody,
  });
}

function verifyRequest(params) {
  const url = new URL('https://qatlia.example/api/whatsapp/webhook');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url);
}

const VERIFY_OK = { 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY_TOKEN, 'hub.challenge': 'CHALLENGE' };

/** Runs fn with console.error captured, so expected error logs stay out of the test output. */
async function quietly(fn) {
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(' '));
  try {
    return await fn(logged);
  } finally {
    console.error = original;
  }
}

const handoffUpdates = () => state.updates.filter((u) => u.patch.handoffUntil !== undefined);

// PR #268, 20/12/2026: an exported constant in the route failed the Vercel
// build (« "MENU_REPEAT_MS" is not a valid Route export field »); tsc alone passes.
test('the route exports only fields Next.js allows in a route file', () => {
  const allowed = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'dynamic', 'dynamicParams', 'revalidate', 'fetchCache', 'runtime', 'preferredRegion', 'maxDuration', 'generateStaticParams']);
  const route = loadTsModule('src/app/api/whatsapp/webhook/route.ts');
  for (const name of Object.keys(route)) assert.ok(allowed.has(name), `${name} is not a route field`);
});

test('the route declares dynamic rendering and a 60 s budget', () => {
  assert.equal(dynamic, 'force-dynamic');
  assert.equal(maxDuration, 60);
});

test('GET answers the Meta handshake with the challenge as text/plain', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const res = await GET(verifyRequest(VERIFY_OK));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'CHALLENGE');
    assert.match(res.headers.get('content-type'), /^text\/plain/);
  });
});

test('GET refuses a wrong verify token or mode with 403', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    assert.equal((await GET(verifyRequest({ ...VERIFY_OK, 'hub.verify_token': 'nope' }))).status, 403);
    assert.equal((await GET(verifyRequest({ ...VERIFY_OK, 'hub.mode': 'unsubscribe' }))).status, 403);
    assert.equal((await GET(verifyRequest({}))).status, 403);
  });
});

test('GET is a 404 when the bot is not configured, and says so in the logs without any value', async () => {
  resetState();
  await quietly(async (logged) => {
    await withEnv({ WHATSAPP_APP_SECRET: 'secret-that-must-not-leak' }, async () => {
      assert.equal((await GET(verifyRequest(VERIFY_OK))).status, 404);
      assert.deepEqual(logged, ['[whatsapp] configuration absente']);
    });
  });
});

test('POST without a signature header is a 401 and sends nothing', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const rawBody = JSON.stringify(messagesPayload([textMessage('wamid.1', WA_ID, 'مرحبا')]));
    const res = await POST(new Request('https://qatlia.example/api/whatsapp/webhook', { method: 'POST', body: rawBody }));
    assert.equal(res.status, 401);
    assert.equal(state.sent.length, 0);
    assert.equal(state.claims.length, 0);
  });
});

test('POST with a signature made for another body or secret is a 401', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const rawBody = JSON.stringify(messagesPayload([textMessage('wamid.1', WA_ID, 'salam')]));
    for (const header of [sign(rawBody + ' '), sign(rawBody, 'other-secret')]) {
      const res = await POST(
        new Request('https://qatlia.example/api/whatsapp/webhook', {
          method: 'POST',
          headers: { 'x-hub-signature-256': header },
          body: rawBody,
        })
      );
      assert.equal(res.status, 401);
    }
    assert.equal(state.sent.length, 0);
  });
});

test('POST is a 200 no-op when the bot is not configured', async () => {
  resetState();
  await quietly(async (logged) => {
    await withEnv({}, async () => {
      const res = await POST(new Request('https://qatlia.example/api/whatsapp/webhook', { method: 'POST', body: '{}' }));
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'ok');
      assert.equal(state.sent.length, 0);
      assert.ok(logged.some((line) => line.includes('[whatsapp]')));
    });
  });
});

test('POST with a valid signature but a body that is not JSON is a 200', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const rawBody = 'not json';
    const res = await POST(
      new Request('https://qatlia.example/api/whatsapp/webhook', {
        method: 'POST',
        headers: { 'x-hub-signature-256': sign(rawBody) },
        body: rawBody,
      })
    );
    assert.equal(res.status, 200);
    assert.equal(state.sent.length, 0);
  });
});

test('a new contact writing in Arabic gets the greeting once and is marked greeted', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.1', WA_ID, 'سلام، بغيت المعلومات')])));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), 'ok');

    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].to, WA_ID);
    assert.equal(state.sent[0].body, GREETING_AR);
    assert.equal(state.sent[0].config.phoneNumberId, PHONE_NUMBER_ID);

    assert.ok(
      state.updates.find((u) => u.patch.lang === 'ar'),
      'the detected language is saved'
    );
    assert.equal(state.greetClaims.length, 1, 'greeted_at is set by the conditional claim');
    assert.ok(state.contacts.get(WA_ID).greetedAt instanceof Date);
    assert.equal(handoffUpdates().length, 0);

    assert.deepEqual(textOutbound(), [
      { waId: WA_ID, wamid: 'wamid.OUT', direction: 'bot', kind: 'fixed', body: GREETING_AR },
    ]);
    assert.equal(state.claims[0].wamid, 'wamid.1');
    assert.deepEqual(state.clientArgs[2], { auth: { persistSession: false, autoRefreshToken: false } });
  });
});

test('a replayed delivery (claimInbound false) sends nothing and still answers 200', async () => {
  resetState();
  state.claimResult = () => false;
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.1', WA_ID, 'سلام')])));
    assert.equal(res.status, 200);
    assert.equal(state.sent.length, 0);
    assert.equal(state.outbound.length, 0);
    assert.equal(state.assistantCalls.length, 0);
  });
});

test('an echo opens a human handoff: the next text from that contact gets no reply', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const echoRes = await POST(signedPost(echoPayload(WA_ID, 'Bonjour, je suis Hamid')));
    assert.equal(echoRes.status, 200);
    assert.deepEqual(state.outbound, [
      { waId: WA_ID, wamid: null, direction: 'human', kind: 'echo', body: 'Bonjour, je suis Hamid' },
    ]);
    const handoff = handoffUpdates()[0];
    assert.ok(handoff && handoff.patch.handoffUntil.getTime() > Date.now() + 23 * 3600 * 1000);

    const res = await POST(signedPost(messagesPayload([textMessage('wamid.2', WA_ID, 'combien ça coûte ?')])));
    assert.equal(res.status, 200);
    assert.equal(state.sent.length, 0);
    assert.equal(state.claims.length, 1, 'the message is still recorded');
  });
});

test('an echo in redirect mode is recorded but opens no handoff', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(echoPayload(WA_ID, 'Bonjour')));
    assert.equal(state.outbound.length, 1);
    assert.equal(handoffUpdates().length, 0);
  });
});

test('free text with no assistant answer falls back and hands the chat to a human', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(Date.now() - 1000), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.3', WA_ID, 'Quelle épaisseur de chant ?')])));
    assert.equal(res.status, 200);
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, COPY.fallback.fr);
    assert.ok(handoffUpdates()[0].patch.handoffUntil instanceof Date, 'handoffUntil is set in coexistence mode');
    assert.equal(state.outbound[0].kind, 'fixed');
  });
});

test('free text without an OpenRouter key is treated as an assistant failure', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  await withEnv({ ...CONFIGURED, OPENROUTER_API_KEY: undefined }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.3', WA_ID, 'Quelle épaisseur de chant ?')])));
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent[0].body, COPY.fallback.fr);
  });
});

test('free text answered by the assistant is sent and recorded as an assistant reply', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'Salam', handoff: false });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.4', WA_ID, 'Vous livrez ?')])));

    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, 'Salam');
    assert.equal(state.outbound[0].kind, 'assistant');
    assert.equal(state.outbound[0].direction, 'bot');
    assert.equal(handoffUpdates().length, 0);

    assert.equal(state.assistantCalls.length, 1);
    assert.equal(state.assistantCalls[0].message, 'Vous livrez ?');
    assert.equal(state.assistantCalls[0].model, 'test/model');
    assert.equal(state.assistantCalls[0].apiKey, 'sk-or-real-key');
    assert.deepEqual(state.assistantCalls[0].history, [{ direction: 'user', body: 'Salut, une question' }, { direction: 'bot', body: 'Bonjour' }]);
    assert.deepEqual(state.historyCalls, [{ waId: WA_ID, limit: 10, excludeWamid: 'wamid.4' }]);
  });
});

// hassanbaaniz8, 07/12/2026: « 👍 » after his plan got a reply with 2 links.
test('a bare thumbs up or ok after the plan gets no answer at all', async () => {
  for (const body of ['👍', 'Ok merci']) {
    resetState();
    state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
    state.history = [
      { direction: 'user', body: '📷 photo' },
      { direction: 'bot', body: '✅ القطع اللي تقرات: 31 · اللوحات: 2\n📐 اللوحة ديالك فيها قياس آخر؟ كتبو ليا هنا\n👆 شوف المخطط كامل (صالح 24 ساعة).' },
    ];
    state.assistantResult = () => ({ reply: 'العفو خويا', handoff: false });
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.ACK', WA_ID, body)])));
      assert.equal(state.assistantCalls.length, 0, body);
      assert.equal(state.sent.length, 0, body);
      assert.equal(state.typedCalls.length, 0, body);
    });
  }
});

test('an ok that answers the bot question goes to the assistant', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.history = [
    { direction: 'user', body: 'نتا روبوت؟' },
    { direction: 'bot', body: 'نعم خويا، أنا روبوت كنحسب مخطط التقطيع. بغيتي تهضر مع مستشار؟' },
  ];
  state.assistantResult = () => ({ reply: 'مرحبا، كتب للمستشار فهاد الرابط.', handoff: true });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.YES', WA_ID, 'واخا')])));
    assert.equal(state.assistantCalls.length, 1);
    assert.equal(state.assistantCalls[0].message, 'واخا');
  });
});

// anas, 21/11/2026: the assistant asked again for a sheet the bot had read.
test('the assistant is told of the sheet this number sent, and gets nothing when none was read', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => ({ pieceCount: 44, code: 'k7m2qx9dab' });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.r1', WA_ID, 'فين المخطط؟')])));
    assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 44, link: 'https://qatlia.ma/w/k7m2qx9dab' });
  });

  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => ({ pieceCount: 44, code: null });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.r2', WA_ID, 'فين المخطط؟')])));
    assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 44, link: null });
  });

  // Brahim, 16/12/2026: the plan still takes a correction or its rest
  // (follow-up.ts), and the assistant is told so. Not once the link expired.
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => ({ pieceCount: 45, code: 'k7m2qx9dab' });
  state.followUp = (waId) => (waId === WA_ID ? { id: 'read-1', code: 'k7m2qx9dab' } : null);
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.r4', WA_ID, 'هادي التتمة ديال الشيت لي بقى')])));
    assert.deepEqual(state.assistantCalls[0].photoRead, {
      pieceCount: 45,
      link: 'https://qatlia.ma/w/k7m2qx9dab',
      followUp: true,
    });
  });

  // The reading turned off: the bot would not read what the assistant asks for.
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => ({ pieceCount: 45, code: 'k7m2qx9dab' });
  state.followUp = () => ({ id: 'read-1', code: 'k7m2qx9dab' });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model', WHATSAPP_PHOTO_DAILY_CAP: '0' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.r6', WA_ID, 'هادي التتمة ديال الشيت لي بقى')])));
    assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 45, link: 'https://qatlia.ma/w/k7m2qx9dab' });
  });

  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => ({ pieceCount: 45, code: null });
  state.followUp = () => {
    throw new Error('never asked once the link expired');
  };
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.r5', WA_ID, 'فين المخطط؟')])));
    assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 45, link: null });
  });

  // A failing lookup never stops the answer.
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => {
    throw new Error('db down');
  };
  const errors = test.mock.method(console, 'error', () => {});
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.r3', WA_ID, 'فين المخطط؟')])));
    assert.equal(state.assistantCalls[0].photoRead, null);
    assert.equal(state.sent[0].body, 'ok');
  });
  errors.mock.restore();
});

test('an assistant reply that asks for a human sets the handoff in coexistence mode', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'Je passe la main.', handoff: true });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.5', WA_ID, 'Je veux un devis')])));
    assert.equal(state.sent.length, 1);
    assert.ok(handoffUpdates()[0].patch.handoffUntil instanceof Date);
  });
});

test('in redirect mode an assistant handoff adds the redirect message and no handoffUntil', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'Je passe la main.', handoff: true });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.6', WA_ID, 'Je veux un devis')])));
    assert.deepEqual(
      state.sent.map((m) => m.body),
      ['Je passe la main.', COPY.redirect.fr]
    );
    assert.deepEqual(
      state.outbound.map((o) => o.kind),
      ['assistant', 'redirect']
    );
    assert.equal(handoffUpdates().length, 0);
  });
});

test('in redirect mode the fallback carries the redirect text and no handoffUntil', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.7', WA_ID, 'Une question ?')])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, `${COPY.fallback.fr}\n\n${COPY.redirect.fr}`);
    assert.equal(state.outbound[0].kind, 'redirect');
    assert.equal(handoffUpdates().length, 0);
  });
});

test('a failed send is recorded as send_failed and leaves the contact un-greeted', async () => {
  resetState();
  state.sendResult = () => null;
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.8', WA_ID, 'bonjour')])));
    assert.equal(res.status, 200);
    // The button greeting, then its plain-text fallback: both fail.
    assert.deepEqual(
      state.sent.map((m) => m.body),
      [COPY.greeting, COPY.greetingPlain],
    );
    // What the prospect never received stays visible in the log, without a wamid.
    assert.deepEqual(state.outbound, [
      { waId: WA_ID, wamid: null, direction: 'bot', kind: 'send_failed', body: COPY.greeting },
      { waId: WA_ID, wamid: null, direction: 'bot', kind: 'send_failed', body: COPY.greetingPlain },
    ]);
    assert.equal(state.updates.filter((u) => u.patch.greetedAt !== undefined).length, 0);
  });
});

test('a failure to record a failed send does not stop the plain-text fallback', async () => {
  resetState();
  state.sendResult = (n) => (n === 1 ? null : 'wamid.PLAIN');
  state.recordFailedError = new Error('db down');
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.8b', WA_ID, 'bonjour')])));
    assert.equal(res.status, 200);
    assert.deepEqual(
      state.sent.map((m) => m.body),
      [COPY.greeting, COPY.greetingPlain],
    );
    assert.deepEqual(textOutbound(), [
      { waId: WA_ID, wamid: 'wamid.PLAIN', direction: 'bot', kind: 'fixed', body: COPY.greetingPlain },
    ]);
  });
});

test('with the bot disabled the message is recorded but nothing is sent', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_ENABLED: undefined }, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.9', WA_ID, 'salam')])));
    assert.equal(res.status, 200);
    assert.equal(state.claims.length, 1);
    assert.equal(state.sent.length, 0);
    assert.equal(state.outbound.length, 0);
  });
});

test('missing WhatsApp tables: 200, nothing sent, the rest of the batch is skipped', async () => {
  resetState();
  state.claimError = new WhatsAppTablesMissingError();
  await quietly(async (logged) => {
    await withEnv(CONFIGURED, async () => {
      const res = await POST(
        signedPost(messagesPayload([textMessage('wamid.10', WA_ID, 'salam'), textMessage('wamid.11', WA_ID_2, 'salam')]))
      );
      assert.equal(res.status, 200);
      assert.equal(await res.text(), 'ok');
      assert.equal(state.sent.length, 0);
      assert.equal(state.claims.length, 0);
      assert.equal(state.contacts.size, 1, 'the second event was never processed');
      assert.ok(logged.some((line) => line.includes('[whatsapp] migration 016 non appliquée')));
    });
  });
});

test('one failing event does not stop the next one from being answered', async () => {
  resetState();
  state.upsertFailFor = WA_ID;
  await quietly(async (logged) => {
    await withEnv(CONFIGURED, async () => {
      const res = await POST(
        signedPost(messagesPayload([textMessage('wamid.12', WA_ID, 'salam'), textMessage('wamid.13', WA_ID_2, 'salam')]))
      );
      assert.equal(res.status, 200);
      assert.equal(state.sent.length, 1);
      assert.equal(state.sent[0].to, WA_ID_2);
      assert.ok(logged.some((line) => line.includes('[whatsapp] event failed')));
      assert.ok(
        !logged.some((line) => line.includes(WA_ID) || line.includes('salam')),
        'logs carry no phone number or message text'
      );
    });
  });
});

test('a missing Supabase admin config is a logged 200 no-op', async () => {
  resetState();
  await quietly(async (logged) => {
    await withEnv({ ...CONFIGURED, SUPABASE_SERVICE_ROLE_KEY: undefined }, async () => {
      const res = await POST(signedPost(messagesPayload([textMessage('wamid.14', WA_ID, 'salam')])));
      assert.equal(res.status, 200);
      assert.equal(state.sent.length, 0);
      assert.ok(logged.some((line) => line.includes('[whatsapp] supabase admin non configuré')));
    });
  });
});

// --- I1: audience gate (coexistence only) ----------------------------------

const AD_REFERRAL = { source_type: 'ad', source_id: 'ad-1' };
const withReferral = (message, referral = AD_REFERRAL) => ({ ...message, referral });

test('coexistence + scope ads: a new contact whose first message carries the ad referral gets the greeting', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: 'ads' }, async () => {
    await POST(signedPost(messagesPayload([withReferral(textMessage('wamid.a1', WA_ID, 'Bonjour'))])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, GREETING_AD);
  });
});

test('coexistence + scope ads: a contact with a stored referral is answered later on', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null, fromAd: true });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: 'ads' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.a2', WA_ID, '2')])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, `${COPY.pricing.fr}\n${PRICING_TRY.fr}`);
  });
});

test('coexistence + scope ads (also the default): a contact without a referral is recorded and gets no answer at all', async () => {
  for (const scope of ['ads', undefined]) {
    resetState();
    await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: scope }, async () => {
      for (const message of [
        textMessage('wamid.b1', WA_ID, 'Bonjour'),
        textMessage('wamid.b2', WA_ID, '3'),
        imageMessage('wamid.b3', WA_ID),
      ]) {
        const res = await POST(signedPost(messagesPayload([message])));
        assert.equal(res.status, 200);
      }
      assert.equal(state.claims.length, 3, 'the messages are still recorded');
      assert.equal(state.sent.length, 0);
      assert.equal(state.outbound.length, 0);
      assert.equal(state.greetClaims.length, 0);
      assert.equal(state.assistantCalls.length, 0);
      assert.equal(
        state.updates.filter((u) => u.patch.greetedAt !== undefined || u.patch.handoffUntil !== undefined).length,
        0
      );
    });
  }
});

test('the gate still lets echoes through: the owner writing to a non-ad contact opens a handoff', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: 'ads' }, async () => {
    await POST(signedPost(echoPayload(WA_ID, 'Bonjour, ici Hamid', 'wamid.echo1')));
    assert.equal(handoffUpdates().length, 1);
  });
});

test('scope all: a contact without a referral gets the greeting', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: 'all' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.c1', WA_ID, 'Bonjour')])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, COPY.greeting);
  });
});

test('redirect mode answers everyone, referral or not, even with scope ads', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect', WHATSAPP_BOT_SCOPE: 'ads' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.d1', WA_ID, 'Bonjour')])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, COPY.greeting);
  });
});

// --- I4: bursts ------------------------------------------------------------

test('the greeting is claimed before it is sent, and not set a second time through updateContact', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.e1', WA_ID, 'Bonjour')])));
    assert.equal(state.greetClaims.length, 1);
    assert.equal(state.greetClaims[0].waId, WA_ID);
    assert.ok(state.greetClaims[0].at instanceof Date);
    assert.equal(state.sent.length, 1);
    assert.equal(state.updates.filter((u) => u.patch.greetedAt !== undefined).length, 0);
    assert.equal(state.greetReleases.length, 0);
  });
});

test('a concurrent delivery that loses the greeting claim is handled as a follow-up: the assistant answers', async () => {
  resetState();
  state.greetingWon = () => false;
  state.assistantResult = () => ({ reply: 'Le pack Artisan coûte 100 DH.', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.f1', WA_ID, "c'est combien ?")])));
    assert.equal(state.greetClaims.length, 1);
    assert.deepEqual(
      state.sent.map((m) => m.body),
      ['Le pack Artisan coûte 100 DH.']
    );
    assert.ok(!state.sent.some((m) => m.body === COPY.greeting), 'no second greeting');
    assert.equal(state.assistantCalls.length, 1);
  });
});

test('a first photo the reading cannot take gets the image hint, and the contact is marked greeted', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.f2', WA_ID)])));
    assert.deepEqual(
      state.sent.map((m) => m.body),
      [COPY.imageHint.fr]
    );
    assert.equal(state.greetClaims.length, 0);
    assert.equal(state.updates.filter((u) => u.patch.greetedAt instanceof Date).length, 1);
  });
});

test('a failed greeting send releases the claim so the next message can greet again', async () => {
  resetState();
  state.sendResult = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.g1', WA_ID, 'Bonjour')])));
    assert.equal(state.greetClaims.length, 1);
    assert.equal(state.greetReleases.length, 1);
    assert.equal(state.greetReleases[0].waId, WA_ID);
    assert.equal(state.greetReleases[0].at, state.greetClaims[0].at, 'releases exactly what it claimed');
    assert.equal(state.contacts.get(WA_ID).greetedAt, null);
    assert.ok(state.outbound.every((o) => o.kind === 'send_failed' && o.wamid === null));
  });
});

test('menu choices keep marking the contact greeted through updateContact, without a greeting claim', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.h1', WA_ID, '2')])));
    assert.equal(state.greetClaims.length, 0);
    assert.equal(state.updates.filter((u) => u.patch.greetedAt instanceof Date).length, 1);
  });
});

test('two photos in a row get one image hint, recorded under its own kind', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.i1', WA_ID)])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, COPY.imageHint.fr);
    assert.equal(state.outbound[0].kind, 'image_hint');
    assert.equal(state.countCalls[0].kind, 'image_hint');
    const windowMs = Date.now() - state.countCalls[0].since.getTime();
    assert.ok(windowMs >= 10 * 60 * 1000 - 2000 && windowMs <= 10 * 60 * 1000 + 2000, 'a 10 minute cooldown');

    // The second photo now sees the recorded hint.
    state.imageHintCount = state.outbound.filter((o) => o.kind === 'image_hint').length;
    await POST(signedPost(messagesPayload([imageMessage('wamid.i2', WA_ID)])));
    assert.equal(state.sent.length, 1, 'no second hint');
    assert.equal(state.claims.length, 2, 'the second photo is still recorded');
  });
});

test('a photo goes to the photo reading with the event, the language and the photo cap', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  await withEnv({ ...CONFIGURED, WHATSAPP_PHOTO_DAILY_CAP: '50' }, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p1', WA_ID)])));
    assert.equal(state.photoCalls.length, 1);
    const call = state.photoCalls[0];
    assert.equal(call.event.mediaId, 'media-wamid.p1');
    assert.equal(call.lang, 'ar');
    assert.equal(call.config.photoDailyCap, 50);
    assert.equal(call.db, DB);
    assert.equal(state.sent.length, 0, 'the photo flow sends its own messages');
  });
});

test('the photo flow delivers and records under its own kinds', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p2', WA_ID)])));
    assert.equal(await state.photoCalls[0].deliver('📸 …', 'photo_reading'), true);
    assert.deepEqual(state.sent.map((m) => m.body), ['📸 …']);
    assert.equal(state.outbound[0].kind, 'photo_reading');
  });
});

// The plan picture: YCloud downloads the link after accepting the message, so
// the route fetches it first and lets the text answer go when it fails.
async function withFetch(respond, fn) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push(String(url));
    return respond(url, init);
  };
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = original;
  }
}
const PICTURE = 'https://qatlia.ma/w/k7m2qx9dab/plan.jpg';
const STORED = 'https://ref.supabase.co/storage/v1/object/public/whatsapp-plans/k7m2qx9dab.jpg';
const CARD = { image: PICTURE, body: '👆 carte', button: 'Voir le plan complet', url: 'https://qatlia.ma/w/k7m2qx9dab' };

// The bytes of the check are stored, and the card points at the stored file:
// WhatsApp gave up on a big list drawn on the fly (22/11/2026).
test('the plan picture is checked, stored, then sent as a card pointing at the stored file', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  state.cardResult = () => 'wamid.card';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p3', WA_ID)])));
    await withFetch(
      () => new Response(new Uint8Array([0xff, 0xd8]), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }),
      async (calls) => {
        assert.equal(await state.photoCalls[0].deliverImage(PICTURE, '👆 légende', 'photo_result', CARD), true);
        assert.deepEqual(calls, [PICTURE]);
      },
    );
    assert.deepEqual(state.stored, [{ code: 'k7m2qx9dab', bytes: 2 }]);
    assert.deepEqual(state.cards.map((m) => [m.to, m.card]), [[WA_ID, { ...CARD, image: STORED }]]);
    assert.equal(state.images.length, 0);
    assert.deepEqual(state.outbound.map((m) => [m.kind, m.wamid, m.body]), [['photo_result', 'wamid.card', '👆 carte']]);
  });
});

// A refused card ("(#131053) Media upload error": WhatsApp could not fetch the
// picture in time, 21/11/2026) must not fall back on the bare picture: YCloud
// accepts it at once, WhatsApp fails it later, and the text never went.
test('a picture that cannot be stored keeps the site link in the card', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  state.storeResult = () => null;
  state.cardResult = () => 'wamid.card';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p7', WA_ID)])));
    await withFetch(
      () => new Response(new Uint8Array([0xff, 0xd8]), { status: 200, headers: { 'Content-Type': 'image/jpeg' } }),
      async () => {
        assert.equal(await state.photoCalls[0].deliverImage(PICTURE, 'c', 'photo_result', CARD), true);
      },
    );
    assert.deepEqual(state.cards.map((m) => m.card), [CARD]);
  });
});

test('a card WhatsApp refuses lets the text answer go, never the bare picture', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  state.cardResult = () => null;
  state.imageResult = () => 'wamid.plan';
  const errors = test.mock.method(console, 'error', () => {});
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p6', WA_ID)])));
    await withFetch(
      () => new Response(new Uint8Array([0x89, 0x50]), { status: 200, headers: { 'Content-Type': 'image/png' } }),
      async () => {
        assert.equal(await state.photoCalls[0].deliverImage(PICTURE, '👆 légende', 'photo_result', CARD), false);
      },
    );
    assert.equal(state.cards.length, 1);
    assert.equal(state.images.length, 0, 'no bare picture');
    assert.deepEqual(state.outbound.map((m) => [m.kind, m.wamid]), [['send_failed', null]]);
  });
  errors.mock.restore();
});

test('a plan picture the site cannot draw is not sent: the text answer goes instead', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  const errors = test.mock.method(console, 'error', () => {});
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p4', WA_ID)])));
    for (const respond of [
      () => new Response('down', { status: 503 }),
      () => new Response('<html>', { status: 200, headers: { 'Content-Type': 'text/html' } }),
      () => {
        throw new TypeError('fetch failed');
      },
    ]) {
      await withFetch(respond, async () => {
        assert.equal(await state.photoCalls[0].deliverImage(PICTURE, 'c', 'photo_result', CARD), false);
      });
    }
    assert.equal(state.images.length, 0);
    assert.equal(state.cards.length, 0);
  });
  errors.mock.restore();
});

test('a plan picture refused by the provider is recorded as a failed send', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  state.cardResult = () => null;
  state.imageResult = () => null;
  const errors = test.mock.method(console, 'error', () => {});
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p5', WA_ID)])));
    await withFetch(
      () => new Response(new Uint8Array([0x89]), { status: 200, headers: { 'Content-Type': 'image/png' } }),
      async () => {
        assert.equal(await state.photoCalls[0].deliverImage(PICTURE, 'c', 'photo_result', CARD), false);
      },
    );
    assert.deepEqual(state.outbound.map((m) => m.kind), ['send_failed']);
  });
  errors.mock.restore();
});

test('a photo as the very first message is read: no greeting, the contact is marked greeted', async () => {
  resetState();
  state.photoOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p3', WA_ID)])));
    assert.equal(state.photoCalls.length, 1);
    assert.equal(state.greetClaims.length, 0);
    assert.ok(!state.sent.some((m) => m.body === COPY.greeting));
    assert.equal(state.updates.filter((u) => u.patch.greetedAt instanceof Date).length, 1);
  });
});

test('a silent photo outcome sends nothing and greets nobody', async () => {
  resetState();
  state.photoOutcome = 'silent';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.p4', WA_ID)])));
    assert.equal(state.sent.length, 0);
    assert.equal(state.updates.filter((u) => u.patch.greetedAt !== undefined).length, 0);
  });
});

test('the photo cap defaults to 300, and a bad value falls back to it', async () => {
  for (const value of [undefined, 'abc', '-3']) {
    resetState();
    state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
    await withEnv({ ...CONFIGURED, WHATSAPP_PHOTO_DAILY_CAP: value }, async () => {
      await POST(signedPost(messagesPayload([imageMessage(`wamid.c${value}`, WA_ID)])));
      assert.equal(state.photoCalls[0].config.photoDailyCap, 300, String(value));
    });
  }
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
  await withEnv({ ...CONFIGURED, WHATSAPP_PHOTO_DAILY_CAP: '0' }, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.c0', WA_ID)])));
    assert.equal(state.photoCalls[0].config.photoDailyCap, 0, '0 turns the reading off');
  });
});

// --- M2: echo dedupe -------------------------------------------------------

test('an echo passes its own id to recordOutbound', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(echoPayload(WA_ID, 'Bonjour', 'wamid.echoA')));
    assert.deepEqual(state.outbound, [
      { waId: WA_ID, wamid: 'wamid.echoA', direction: 'human', kind: 'echo', body: 'Bonjour' },
    ]);
  });
});

test('a redelivered echo starts the handoff only once', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(echoPayload(WA_ID, 'Bonjour', 'wamid.echoB')));
    await POST(signedPost(echoPayload(WA_ID, 'Bonjour', 'wamid.echoB')));
    assert.equal(state.outbound.length, 1);
    assert.equal(handoffUpdates().length, 1);
  });
});

test('the echo of a message the bot itself sent (same wamid) opens no handoff', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.j1', WA_ID, 'Bonjour')])));
    assert.equal(state.sent.length, 1);
    await POST(signedPost(echoPayload(WA_ID, COPY.greeting, 'wamid.OUT')));
    assert.equal(handoffUpdates().length, 0);
    assert.equal(state.outbound.filter((o) => o.direction === 'human').length, 0);
  });
});

// --- M5: the assistant gets the handoff mode -------------------------------

test('the route tells the assistant which handoff mode is active', async () => {
  for (const mode of [undefined, 'redirect']) {
    resetState();
    state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: null });
    state.assistantResult = () => ({ reply: 'ok', handoff: false });
    await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: mode }, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.k1', WA_ID, 'Vous livrez ?')])));
      assert.equal(state.assistantCalls[0].handoffMode, mode ?? 'coexistence');
    });
  }
});

// --- reply buttons -----------------------------------------------------------

const buttonTap = (id, from, buttonId) => ({
  from,
  id,
  type: 'interactive',
  interactive: { type: 'button_reply', button_reply: { id: buttonId, title: 'x' } },
});

test('the greeting is sent with the menu buttons; later replies are plain text', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.btn1', WA_ID, 'Bonjour')])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, COPY.greeting);
    assert.deepEqual(state.sent[0].buttons, MENU_BUTTONS);
    assert.deepEqual(textOutbound(), [
      { waId: WA_ID, wamid: 'wamid.OUT', direction: 'bot', kind: 'fixed', body: COPY.greeting },
    ]);

    await POST(signedPost(messagesPayload([textMessage('wamid.btn2', WA_ID, '2')])));
    assert.equal(state.sent.length, 2);
    assert.equal(state.sent[1].body, `${COPY.pricing.fr}\n${PRICING_TRY.fr}`);
    assert.equal(state.sent[1].buttons, undefined);
  });
});

test('when the button greeting cannot be sent, the plain-text greeting goes instead and the claim is kept', async () => {
  resetState();
  state.sendResult = (n) => (n === 1 ? null : 'wamid.PLAIN');
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.btn3', WA_ID, 'Bonjour')])));
    assert.deepEqual(
      state.sent.map((m) => [m.body, m.buttons]),
      [
        [COPY.greeting, MENU_BUTTONS],
        [COPY.greetingPlain, undefined],
      ],
    );
    assert.deepEqual(textOutbound(), [
      { waId: WA_ID, wamid: null, direction: 'bot', kind: 'send_failed', body: COPY.greeting },
      { waId: WA_ID, wamid: 'wamid.PLAIN', direction: 'bot', kind: 'fixed', body: COPY.greetingPlain },
    ]);
    assert.equal(state.greetReleases.length, 0);
    assert.ok(state.contacts.get(WA_ID).greetedAt instanceof Date);
  });
});

test('tapping a menu button answers like the typed digit, in the contact language', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.btn4', WA_ID, '1')])));
    assert.deepEqual(
      state.sent.map((m) => m.body),
      [COPY.howItWorks.ar],
    );
    assert.equal(state.claims[0].kind, 'text');
    assert.equal(state.claims[0].body, '1');
    assert.equal(state.assistantCalls.length, 0);
  });
});

// Dar Moudeco, 20/12/2026: « Tarifs » tapped twice 3 s apart, the prices twice.
// The same menu choice from this number in MENU_REPEAT_MS: the first tap
// answers, the others say nothing.
test('a menu button tapped twice in a row: one answer, from the first tap', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.firstSame = () => 'wamid.tap1';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.tap2', WA_ID, '2')])));
    assert.deepEqual(state.sent, []);
    assert.equal(state.firstSameCalls[0].body, '2');
    assert.equal(state.firstSameCalls[0].waId, WA_ID);
  });
});

test('the first tap, or the same choice long after: answered', async () => {
  for (const first of ['wamid.tap1', null]) {
    resetState();
    state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
    state.firstSame = () => first;
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([buttonTap('wamid.tap1', WA_ID, '2')])));
      assert.equal(state.sent.length, 1, String(first));
      assert.ok(state.sent[0].body.startsWith(COPY.pricing.ar));
    });
  }
});

test('the same menu choice is looked for since MENU_REPEAT_MS before the tap', async () => {
  const { MENU_REPEAT_MS } = loadTsModule('src/lib/whatsapp/repeats.ts');
  assert.equal(MENU_REPEAT_MS, 15_000);
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  const before = Date.now();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.tap1', WA_ID, '2')])));
  });
  const since = state.firstSameCalls[0].since.getTime();
  assert.ok(since <= Date.now() - MENU_REPEAT_MS + 1000 && since >= before - MENU_REPEAT_MS - 5000, String(since));
});

// Abd, 20/12/2026: the ad's message, then « Slm » 3 s later; the greeting, then
// « وعليكم السلام خويا! » on its own. A bare greeting right after the bot wrote
// gets nothing: the greeting already answered it.
test('a bare « Slm » while the bot just wrote: no assistant, nothing sent', async () => {
  for (const text of ['Slm', 'سلام', 'السلام عليكم', 'Bonjour 👋']) {
    resetState();
    greetedAr();
    state.botSpoke = () => true;
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage(`wamid.slm.${text}`, WA_ID, text)])));
      assert.equal(state.assistantCalls.length, 0, text);
      assert.deepEqual(state.sent, [], text);
    });
  }
});

test('a bare greeting when the bot has been quiet, or a greeting with a question: the assistant answers', async () => {
  for (const [text, spoke] of [['سلام', false], ['سلام، شحال الثمن ديال الكريدي؟', true], ['Slm, vous êtes où ?', true]]) {
    resetState();
    greetedAr();
    state.botSpoke = () => spoke;
    state.assistantResult = () => ({ reply: 'مرحبا خويا', handoff: false });
    await withEnv(CONFIGURED, async () => {
      await quietly(() => POST(signedPost(messagesPayload([textMessage('wamid.slm2', WA_ID, text)]))));
      assert.ok(state.sent.length > 0, text);
    });
  }
});

test('the bot is asked whether it wrote in the GREETED_REPLY_MS before the greeting', async () => {
  const { GREETED_REPLY_MS } = loadTsModule('src/lib/whatsapp/repeats.ts');
  assert.equal(GREETED_REPLY_MS, 2 * 60_000);
  resetState();
  greetedAr();
  const before = Date.now();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.slm3', WA_ID, 'Slm')])));
  });
  const since = state.botSpokeCalls[0].since.getTime();
  assert.ok(since <= Date.now() - GREETED_REPLY_MS + 1000 && since >= before - GREETED_REPLY_MS - 5000, String(since));
});

// --- the prices end on the free try (24/11/2026) -------------------------------
// dmcz, Amine, #polpo#: the prices read, not a word after. A number that had
// its free read would have its photo refused: it only gets the prices.

async function tapPrices(env = CONFIGURED, lang = 'ar') {
  state.contacts.set(WA_ID, { waId: WA_ID, lang, greetedAt: new Date(), handoffUntil: null });
  await withEnv(env, () => POST(signedPost(messagesPayload([buttonTap('wamid.prices', WA_ID, '2')]))));
}

test('the prices end on the free try, logged as sent, with the site link still the first URL', async () => {
  for (const lang of ['ar', 'fr']) {
    resetState();
    await tapPrices(CONFIGURED, lang);
    const body = `${COPY.pricing[lang]}\n${PRICING_TRY[lang]}`;
    assert.deepEqual(state.sent.map((m) => m.body), [body]);
    assert.equal(state.outbound[0].body, body);
    assert.doesNotMatch(PRICING_TRY[lang], /https?:/);
  }
});

test('a number whose sheet was already read gets the prices alone, link still valid or not', async () => {
  for (const code of ['k7m2qx9dab', null]) {
    resetState();
    state.latestRead = (waId) => (waId === WA_ID ? { pieceCount: 97, code } : null);
    await tapPrices();
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.pricing.ar]);
  }
});

test('no free try while a sheet of this number is being read', async () => {
  resetState();
  state.readRunning = (waId) => waId === WA_ID;
  await tapPrices();
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.pricing.ar]);
});

test('no free try when the photo reading is off', async () => {
  resetState();
  await tapPrices({ ...CONFIGURED, WHATSAPP_PHOTO_DAILY_CAP: '0' });
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.pricing.ar]);
});

test('a failing lookup sends the prices alone, never nothing', async () => {
  for (const broken of ['latestRead', 'readRunning']) {
    resetState();
    state[broken] = () => {
      throw new Error('boom');
    };
    await quietly(() => tapPrices());
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.pricing.ar], broken);
  }
});

test('the assistant may offer the free try to a number that can have it, and to no other', async () => {
  const typePrice = async (env = CONFIGURED) => {
    state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
    state.assistantResult = () => ({ reply: 'ok', handoff: false });
    await withEnv({ ...env, WHATSAPP_BOT_MODEL: 'test/model' }, () =>
      POST(signedPost(messagesPayload([textMessage('wamid.typedprice', WA_ID, 'الثمن')]))));
    return state.assistantCalls[0].freeTry;
  };
  resetState();
  assert.equal(await typePrice(), true);

  resetState();
  state.latestRead = () => ({ pieceCount: 97, code: null });
  assert.equal(await typePrice(), false, 'already read');

  resetState();
  state.readRunning = () => true;
  assert.equal(await typePrice(), false, 'being read');

  resetState();
  assert.equal(await typePrice({ ...CONFIGURED, WHATSAPP_PHOTO_DAILY_CAP: '0' }), false, 'reading off');

  resetState();
  state.readRunning = () => {
    throw new Error('boom');
  };
  await quietly(async () => assert.equal(await typePrice(), false, 'lookup failed'));
});

test('"how it works" does not carry the free try', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  await withEnv(CONFIGURED, () => POST(signedPost(messagesPayload([buttonTap('wamid.how', WA_ID, '1')]))));
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.howItWorks.ar]);
});

// --- ad pre-filled messages ----------------------------------------------------
// WhatsApp pre-fills the first message of an ad tap in the phone's language,
// which says nothing about the person: the ad speaks darija.

const adPrefill = (id, from, body = 'Bonjour ! Puis-je en savoir plus à ce sujet ?') =>
  withReferral(textMessage(id, from, body));
const langUpdates = () => state.updates.filter((u) => u.patch.lang !== undefined).map((u) => u.patch.lang);

test('a first contact through the ad is answered in darija, whatever the pre-filled text language', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    // A Moroccan number with only the ad's text: darija alone (whatsapp-greeting.test.js).
    await POST(signedPost(messagesPayload([adPrefill('wamid.ad1', WA_ID)])));
    assert.equal(state.sent[0].body, GREETING_AR);
    assert.deepEqual(langUpdates(), ['ar']);

    await POST(signedPost(messagesPayload([buttonTap('wamid.ad2', WA_ID, '2')])));
    assert.equal(state.sent[1].body, `${COPY.pricing.ar}\n${PRICING_TRY.ar}`);
  });
});

test('a contact who types French after the ad greeting gets French', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([adPrefill('wamid.ad3', WA_ID)])));
    await POST(signedPost(messagesPayload([textMessage('wamid.ad4', WA_ID, 'je veux les tarifs svp')])));
    assert.deepEqual(langUpdates(), ['ar', 'fr']);
  });
});

test('a contact greeted earlier who comes back through the ad gets the menu again, not the assistant', async () => {
  resetState();
  state.contacts.set(WA_ID, {
    waId: WA_ID,
    lang: 'fr',
    greetedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    handoffUntil: null,
  });
  state.assistantResult = () => ({ reply: 'Bonjour ! QatliA vous permet…', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([adPrefill('wamid.ad5', WA_ID)])));
    assert.equal(state.assistantCalls.length, 0);
    assert.deepEqual(
      state.sent.map((m) => [m.body, m.buttons]),
      [[COPY.menuAgain, MENU_BUTTONS]],
    );
    // A known contact keeps its language.
    assert.deepEqual(langUpdates(), []);
    assert.equal(state.greetClaims.length, 0);
  });
});

test('the pre-filled text that loses the greeting race gets no answer of its own', async () => {
  resetState();
  // Another delivery of the same burst (a typed "salam") already greeted the contact.
  state.greetingWon = () => false;
  state.assistantResult = () => ({ reply: 'Bonjour ! QatliA vous permet…', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([adPrefill('wamid.ad6', WA_ID)])));
    assert.equal(state.sent.length, 0);
    assert.equal(state.assistantCalls.length, 0);
  });
});

// --- voice notes (plan 2026-11-20-whatsapp-vocal) ------------------------------

const voiceMessage = (id, from) => ({ from, id, type: 'audio', audio: { id: `media-${id}`, mime_type: 'audio/ogg; codecs=opus', voice: true } });
const greetedFr = () => state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(Date.now() - 60 * 1000), handoffUntil: null });

test('a voice note is heard, its transcript stored on the inbound row, and answered by the assistant like a text', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'Salam, combien coûte un crédit ?' });
  state.assistantResult = () => ({ reply: 'Un crédit par analyse.', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V1', WA_ID)])));
    assert.equal(state.claims[0].kind, 'audio');
    assert.equal(state.voiceCalls.length, 1);
    const call = state.voiceCalls[0];
    assert.equal(call.event.mediaId, 'media-wamid.V1');
    assert.equal(call.config.voiceModel, 'google/gemini-3.7-flash');
    // The cap counts this number's voice notes.
    await call.countVoices(new Date('2026-11-19T12:00:00Z'));
    assert.deepEqual(state.inboundCounts.filter((c) => c.kind === 'audio').map((c) => [c.waId, c.kind]), [[WA_ID, 'audio']]);

    assert.deepEqual(state.inboundBodies, [{ wamid: 'wamid.V1', body: 'Salam, combien coûte un crédit ?' }]);
    assert.equal(state.assistantCalls.length, 1);
    assert.equal(state.assistantCalls[0].message, 'Salam, combien coûte un crédit ?');
    assert.deepEqual(state.historyCalls, [{ waId: WA_ID, limit: 10, excludeWamid: 'wamid.V1' }]);
    assert.deepEqual(state.sent.map((m) => m.body), ['Un crédit par analyse.']);
    assert.equal(state.outbound[0].kind, 'assistant');
    assert.equal(handoffUpdates().length, 0);
  });
});

test('a darija voice note switches the contact to Arabic before the answer', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'شحال الثمن ديال الكريدي؟' });
  await withEnv(CONFIGURED, async () => {
    await quietly(() => POST(signedPost(messagesPayload([voiceMessage('wamid.V2', WA_ID)]))));
    assert.ok(state.updates.some((u) => u.patch.lang === 'ar'), 'lang stored as ar');
    // No assistant answer here: a price question gets the prices, in the new language.
    assert.ok(state.sent[0].body.startsWith(COPY.pricing.ar));
  });
});

test('a voice note the bot could not hear gets voiceUnclear and the advisor hand-off, nothing sent to the assistant', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'unheard', reason: 'empty' });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V3', WA_ID)])));
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.inboundBodies.length, 0);
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.voiceUnclear.fr]);
    assert.equal(state.outbound[0].kind, 'fixed');
    assert.ok(handoffUpdates()[0].patch.handoffUntil instanceof Date, 'coexistence : a human takes over');
  });
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'unheard', reason: 'daily_cap' });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V4', WA_ID)])));
    assert.deepEqual(state.sent.map((m) => m.body), [`${COPY.voiceUnclear.fr}\n\n${COPY.redirect.fr}`]);
    assert.equal(state.outbound[0].kind, 'redirect');
    assert.equal(handoffUpdates().length, 0);
  });
});

test('voice off (WHATSAPP_VOICE_ENABLED=false) or no OpenRouter key : the old mediaHandoff, nothing heard', async () => {
  for (const env of [{ ...CONFIGURED, WHATSAPP_VOICE_ENABLED: 'false' }, { ...CONFIGURED, OPENROUTER_API_KEY: undefined }]) {
    resetState();
    greetedFr();
    await withEnv(env, async () => {
      await POST(signedPost(messagesPayload([voiceMessage('wamid.V5', WA_ID)])));
      assert.equal(state.voiceCalls.length, 0);
      assert.deepEqual(state.sent.map((m) => m.body), [COPY.mediaHandoff.fr]);
    });
  }
});

test('a replayed voice note is not heard twice', async () => {
  resetState();
  greetedFr();
  state.claimResult = () => false;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V6', WA_ID)])));
    assert.equal(state.voiceCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('a voice note while a human has the conversation : silent, not heard', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(), handoffUntil: new Date(Date.now() + 3600 * 1000) });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V7', WA_ID)])));
    assert.equal(state.voiceCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('a store error after a heard note does not leave the prospect without an answer', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'شحال الثمن؟' });
  state.assistantResult = () => ({ reply: 'جواب', handoff: false });
  state.setBodyError = new Error('db down');
  state.updateError = new Error('db down');
  await withEnv(CONFIGURED, async () => {
    await quietly(() => POST(signedPost(messagesPayload([voiceMessage('wamid.V8', WA_ID)]))));
    assert.deepEqual(state.sent.map((m) => m.body), ['جواب']);
    assert.equal(state.assistantCalls[0].message, 'شحال الثمن؟');
  });
});

test('the assistant gets the time left after hearing; with too little left, the fallback goes out', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'Combien ?' });
  state.assistantResult = () => ({ reply: 'Réponse', handoff: false });
  state.budget = () => 9000;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V9', WA_ID)])));
    assert.equal(state.assistantCalls[0].timeoutMs, 9000);
  });
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'Combien ?' });
  state.budget = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.V10', WA_ID)])));
    assert.equal(state.assistantCalls.length, 0);
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.fallback.fr]);
  });
});

test('typed text keeps the assistant default deadline', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.T1', WA_ID, 'Vous livrez ?')])));
    assert.equal(state.assistantCalls[0].timeoutMs, undefined);
  });
});

// --- the example cut list after the greeting --------------------------------------

test('after the greeting, a new contact gets the example cut list, captioned in the greeting language', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.ex1', WA_ID, 'سلام')])));
    assert.equal(res.status, 200);
    assert.deepEqual(state.images, [
      { to: WA_ID, link: EXAMPLE_FICHE_URL, caption: exampleCaption('ar', false), afterTexts: 1 },
    ]);
    assert.deepEqual(state.outbound.map((row) => [row.kind, row.body]), [
      ['fixed', GREETING_AR],
      ['example', exampleCaption('ar', false)],
    ]);
    assert.equal(state.outbound[1].wamid, 'wamid.IMG');
  });
});

test('the ad message from a Moroccan number gets the darija caption alone', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([adPrefill('wamid.ex2', WA_ID)])));
    assert.equal(state.images[0].caption, exampleCaption('ar', false));
  });
});

test('the ad message from a foreign number gets the bilingual welcome and caption, darija first', async () => {
  resetState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([adPrefill('wamid.ex2b', '966533000000')])));
    assert.equal(state.sent[0].body, GREETING_AD);
    assert.equal(state.images[0].caption, exampleCaption('ar', true));
  });
});

test('no example when the greeting could not be sent', async () => {
  resetState();
  state.sendResult = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.ex3', WA_ID, 'سلام')])));
    assert.equal(state.images.length, 0);
  });
});

test('an example that fails is logged as send_failed; the contact stays greeted', async () => {
  resetState();
  state.imageResult = () => null;
  await withEnv(CONFIGURED, async () => {
    const res = await POST(signedPost(messagesPayload([textMessage('wamid.ex4', WA_ID, 'سلام')])));
    assert.equal(res.status, 200);
    assert.deepEqual(state.outbound.at(-1), {
      waId: WA_ID,
      wamid: null,
      direction: 'bot',
      kind: 'send_failed',
      body: exampleCaption('ar', false),
    });
    assert.ok(state.contacts.get(WA_ID).greetedAt instanceof Date);
  });
});

test('a greeted contact tapping a button gets no example', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(Date.now() - 60000), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.ex5', WA_ID, '1')])));
    assert.equal(state.images.length, 0);
  });
});


// Two messages close together got two near-identical answers (22/11/2026:
// « هدا دابا ديبيتاج » + « ياك »). The earlier one leaves the answer to the
// newer message, whose history holds both.
test('a text followed by a newer question is not answered: the newer one answers both', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.newer = () => [{ kind: 'text', body: 'et le prix ?' }];
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.b1', WA_ID, 'Vous livrez ?')])));
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
    assert.deepEqual(state.afterCalls[0], { waId: WA_ID, wamid: 'wamid.b1' });
  });
});

test('a newer photo, voice note or button tap also takes over the answer', async () => {
  for (const row of [{ kind: 'image', body: null }, { kind: 'audio', body: null }, { kind: 'text', body: '2' }]) {
    resetState();
    greetedFr();
    state.assistantResult = () => ({ reply: 'ok', handoff: false });
    state.newer = () => [row];
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.b2', WA_ID, 'Vous livrez ?')])));
      assert.equal(state.sent.length, 0, row.kind);
    });
  }
});

test('a newer reaction, sticker or ad text does not silence the answer: they get none of their own', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.newer = () => [
    { kind: 'reaction', body: null },
    { kind: 'sticker', body: null },
    { kind: 'text', body: 'Bonjour ! Puis-je en savoir plus à ce sujet ?' },
    { kind: 'text', body: null },
  ];
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.b3', WA_ID, 'Vous livrez ?')])));
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('a question arriving while the assistant writes drops the first answer', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.newer = (call) => (call === 1 ? [] : [{ kind: 'text', body: 'et le prix ?' }]);
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.b4', WA_ID, 'Vous livrez ?')])));
    assert.equal(state.assistantCalls.length, 1);
    assert.equal(state.afterCalls.length, 2);
    assert.equal(state.sent.length, 0);
  });
});

// Said, 05/12/2026: « Wch gratuit » then « Wla hta nbda nkhdm biha… » 11 s
// later got two answers, the first one 3 s after his second message: that
// message reached us after the last check. The answer waits a moment and
// checks once more before it goes out.
test('a question reaching us just after the answer was written still takes it over', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.newer = (call) => (call <= 2 ? [] : [{ kind: 'text', body: 'et le prix ?' }]);
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.b9', WA_ID, 'Vous livrez ?')])));
    assert.equal(state.assistantCalls.length, 1);
    assert.equal(state.afterCalls.length, 3);
    assert.equal(state.sent.length, 0);
  });
});

test('the last check waits half the settle time, at most 2 s', () => {
  const { lateCheckMs } = loadTsModule('src/lib/whatsapp/config.ts');
  assert.equal(lateCheckMs(4000), 2000);
  assert.equal(lateCheckMs(10_000), 2000);
  assert.equal(lateCheckMs(1000), 500);
  assert.equal(lateCheckMs(0), 0);
});

test('two texts in one delivery: only the last is answered', async () => {
  resetState();
  greetedFr();
  state.assistantResult = (input) => ({ reply: `re: ${input.message}`, handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(
      signedPost(messagesPayload([textMessage('wamid.b5', WA_ID, 'هدا دابا ديبيتاج'), textMessage('wamid.b6', WA_ID, 'ياك')])),
    );
    assert.deepEqual(state.sent.map((m) => m.body), ['re: ياك']);
    assert.equal(state.claims.length, 2, 'both are stored, so the answer sees both');
  });
});

test('a failing check for newer messages never costs the answer', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.newer = () => {
    throw new Error('db down');
  };
  await quietly(async () => {
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.b7', WA_ID, 'Vous livrez ?')])));
      assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
    });
  });
});

test('a heard voice note followed by a newer message is not answered either', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.newer = () => [{ kind: 'audio', body: null }];
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.b8', WA_ID)])));
    assert.equal(state.inboundBodies.length, 1, 'the transcript is stored for the next answer');
    assert.equal(state.sent.length, 0);
  });
});

test('the wait for a following message defaults to 4 s and reads WHATSAPP_REPLY_SETTLE_MS', () => {
  const { getWhatsAppConfig } = loadTsModule('src/lib/whatsapp/config.ts');
  const env = {
    WHATSAPP_APP_SECRET: APP_SECRET,
    WHATSAPP_VERIFY_TOKEN: VERIFY_TOKEN,
    WHATSAPP_ACCESS_TOKEN: 'tok',
    WHATSAPP_PHONE_NUMBER_ID: PHONE_NUMBER_ID,
  };
  assert.equal(getWhatsAppConfig(env).replySettleMs, 4000);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_REPLY_SETTLE_MS: '0' }).replySettleMs, 0);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_REPLY_SETTLE_MS: '2500' }).replySettleMs, 2500);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_REPLY_SETTLE_MS: 'abc' }).replySettleMs, 4000);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_REPLY_SETTLE_MS: '60000' }).replySettleMs, 4000, 'never more than 10 s');
});

// « بسم الله », 23/11/2026: the advisor's link seven times in 13 minutes.
test('redirect mode: once the advisor link went out, the assistant is told and the link is not sent again', async () => {
  resetState();
  greetedFr();
  state.redirectCount = 1;
  state.assistantResult = () => ({ reply: 'Je ne sais pas.', handoff: true });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    const before = Date.now();
    await POST(signedPost(messagesPayload([textMessage('wamid.l1', WA_ID, 'Les signes à droite ?')])));
    assert.equal(state.assistantCalls[0].advisorLinkSent, true);
    assert.deepEqual(state.sent.map((m) => m.body), ['Je ne sais pas.']);
    const count = state.countCalls.find((c) => c.kind === 'redirect');
    assert.ok(Math.abs(before - 24 * 60 * 60 * 1000 - count.since.getTime()) < 5000, 'over the last 24 h');
  });

  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'Je passe la main.', handoff: true });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.l2', WA_ID, 'Je veux un devis')])));
    assert.equal(state.assistantCalls[0].advisorLinkSent, false);
    assert.deepEqual(state.sent.map((m) => m.body), ['Je passe la main.', COPY.redirect.fr]);
  });
});

// Pelé Grosso, 04/12/2026: « Ma3raftlaxi », the assistant wrote the advisor's
// link in its own reply (handoff true), and the route sent it again 2 s later.
test('redirect mode: an assistant reply that carries the advisor link is the only message, logged as the link', async () => {
  resetState();
  greetedFr();
  const withLink = `Écrivez à notre conseiller ici : ${supportWhatsAppUrl()}`;
  state.assistantResult = () => ({ reply: withLink, handoff: true });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.l6', WA_ID, "Je n'ai rien compris")])));
    assert.deepEqual(state.sent.map((m) => m.body), [withLink]);
    assert.deepEqual(state.outbound.map((o) => o.kind), ['redirect']);
  });

  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: withLink, handoff: false });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.l7', WA_ID, 'Un autre numéro ?')])));
    assert.deepEqual(state.sent.map((m) => m.body), [withLink]);
    assert.deepEqual(state.outbound.map((o) => o.kind), ['redirect'], 'counted, so the next handoff does not send it again');
  });
});

test('coexistence mode never counts advisor links: the advisor is in this chat', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.l3', WA_ID, 'Vous livrez ?')])));
    assert.equal(state.assistantCalls[0].advisorLinkSent, false);
    assert.equal(state.countCalls.filter((c) => c.kind === 'redirect').length, 0);
  });
});

test('redirect mode: the fallback after the link went out does not repeat it', async () => {
  resetState();
  greetedFr();
  state.redirectCount = 1;
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.l4', WA_ID, 'Une question ?')])));
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.fallback.fr]);
    assert.equal(state.outbound[0].kind, 'fixed');
  });
});

test('redirect mode: the advisor button always gives the number, logged as the advisor link', async () => {
  resetState();
  greetedFr();
  state.redirectCount = 1;
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.l5', WA_ID, '3')])));
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.advisorRedirect.fr]);
    assert.equal(state.outbound[0].kind, 'redirect');
  });
});

// 22/11/2026: « Chhal fi chhar » as a first message got the greeting, and no price.
test('a first contact asking something gets the greeting, then the answer, and no example', async () => {
  resetState();
  state.assistantResult = (input) => ({ reply: `re: ${input.message}`, handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.q1', WA_ID, 'Chhal fi chhar')])));
    assert.equal(state.sent.length, 2);
    assert.equal(state.sent[0].body, greeting({ lang: 'ar', bilingual: false, voice: true }).text);
    assert.ok(state.sent[0].buttons, 'the greeting keeps its buttons');
    assert.equal(state.sent[1].body, 're: Chhal fi chhar');
    assert.equal(state.images.length, 0);
    assert.equal(state.contacts.get(WA_ID).lang, 'ar');
    assert.deepEqual(state.historyCalls[0], { waId: WA_ID, limit: 10, excludeWamid: 'wamid.q1' });
  });
});

test('a first contact only saying hello gets the greeting and the example, no assistant', async () => {
  resetState();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.q2', WA_ID, 'Slm')])));
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.images.length, 1);
  });
});

// A panel size typed after the plan (A, 07/12/2026: « Paneau 130/280 », then
// « بدليه نتا »): the plan is made again on it, before any other reading.
test('a text goes first to the panel change; when it re-plans, neither the typed list nor the assistant answers', async () => {
  resetState();
  greetedFr();
  state.contacts.get(WA_ID).lang = 'ar';
  state.panelOutcome = 'handled';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p1', WA_ID, 'الوحات ديال 280 على122')])));
    assert.equal(state.panelCalls.length, 1);
    const call = state.panelCalls[0];
    assert.equal(call.waId, WA_ID);
    assert.equal(call.text, 'الوحات ديال 280 على122');
    assert.equal(call.lang, 'ar');
    assert.equal(typeof call.deliver, 'function');
    assert.equal(typeof call.deliverImage, 'function');
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('the panel change stays silent (another one on the way): nothing else answers', async () => {
  resetState();
  greetedFr();
  state.panelOutcome = 'silent';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p2', WA_ID, '305*185')])));
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('no plan changed: the message goes on to the typed list and the assistant as before', async () => {
  resetState();
  greetedFr();
  state.panelOutcome = 'fallback';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p3', WA_ID, '244*122')])));
    assert.equal(state.panelCalls.length, 1);
    assert.equal(state.typedCalls.length, 1);
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

// J, 11/12/2026: his 280 × 210 said twice in voice notes, twice asked to type it.
test('a panel said in a voice note goes to the panel change like a typed one; when it re-plans, the assistant stays quiet', async () => {
  resetState();
  greetedFr();
  state.contacts.get(WA_ID).lang = 'ar';
  state.voiceResult = () => ({ status: 'heard', text: 'بغيت اللوحة 280 فـ 210' });
  state.panelOutcome = 'handled';
  state.assistantResult = () => ({ reply: 'كتب ليا قياس اللوحة', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.p5', WA_ID)])));
    assert.equal(state.panelCalls.length, 1);
    assert.equal(state.panelCalls[0].text, 'بغيت اللوحة 280 فـ 210');
    assert.equal(state.panelCalls[0].lang, 'ar');
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('a photo still being read: its plan is not changed under it', async () => {
  resetState();
  greetedFr();
  state.readWait = 'running';
  state.panelOutcome = 'handled';
  state.assistantResult = () => ({ reply: '', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p4', WA_ID, '305*185')])));
    assert.equal(state.panelCalls.length, 0);
  });
});

// عمر, 08/12/2026: his panel typed while his photo was read went unanswered,
// and the plan came on 278 × 208. The photo's plan now takes it (photo.ts).
test('a panel typed while a photo is read: told it is noted, nothing else answers', async () => {
  resetState();
  greetedFr();
  state.contacts.get(WA_ID).lang = 'ar';
  state.readWait = 'running';
  state.panelSize = { height: 280, width: 122 };
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p5', WA_ID, 'اللوحة 280 على 122')])));
    assert.deepEqual(state.sent.map((m) => m.body), [panelNoted('ar', { height: 280, width: 122 })]);
    assert.equal(state.panelCalls.length, 0);
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
  });
});

// askorelhsn, 13/12/2026: « 210 280 » typed while his photo was read got no answer.
test('a panel the rule misses while a photo is read: the model finds it, told it is noted', async () => {
  resetState();
  greetedFr();
  state.contacts.get(WA_ID).lang = 'ar';
  state.readWait = 'running';
  state.askPanelResult = { height: 280, width: 210 };
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p5m', WA_ID, 'طول 280 عرض 210')])));
    assert.deepEqual(state.askPanelCalls.map((call) => [call.text, call.apiKey]), [['طول 280 عرض 210', 'sk-or-real-key']]);
    assert.deepEqual(state.sent.map((m) => m.body), [panelNoted('ar', { height: 280, width: 210 })]);
    assert.equal(state.assistantCalls.length, 0);
    // Stored as its own kind: the photo's plan reads it back (photo.ts typedPanel).
    assert.deepEqual(state.outbound.filter((row) => row.direction === 'bot').map((row) => row.kind), ['panel_noted']);
  });
});

test('after a plan the panel change can ask the model; a question with no number never asks it', async () => {
  resetState();
  greetedFr();
  state.readWait = 'none';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p5n', WA_ID, 'شحال الثمن؟')])));
    assert.equal(typeof state.panelCalls[0].askModel, 'function');
    assert.equal(state.askPanelCalls.length, 0);
  });
});

test('« panel noted » names the panel, in both languages, without « دابا »', () => {
  assert.match(panelNoted('ar', { height: 280, width: 122 }), /280×122/);
  assert.match(panelNoted('fr', { height: 280, width: 122 }), /280 × 122/);
  assert.match(panelNoted('fr', { height: 244.00000000000003, width: 122 }), /244 × 122/);
  for (const lang of ['ar', 'fr']) assert.doesNotMatch(panelNoted(lang, { height: 280, width: 122 }), /دابا/);
});

test('a photo being read and no panel in the message: the assistant answers as before', async () => {
  resetState();
  greetedFr();
  state.readWait = 'running';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p6', WA_ID, 'شحال الثمن؟')])));
    assert.equal(state.assistantCalls.length, 1);
  });
});

test('a photo just read, already planned on the panel typed: its card says so, nothing more', async () => {
  resetState();
  greetedFr();
  state.readWait = 'done';
  state.panelOutcome = 'unchanged';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p7', WA_ID, '280 على 122')])));
    assert.equal(state.panelCalls.length, 1);
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('the same panel typed long after the plan, with no read waited for: the assistant answers as before', async () => {
  resetState();
  greetedFr();
  state.readWait = 'none';
  state.panelOutcome = 'unchanged';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.p8', WA_ID, '280 على 122')])));
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

// Measurements typed instead of a photo (22/11/2026): read like a sheet, the plan card goes out.
test('typed measurements go to the typed-list reading; when it answers, the assistant does not', async () => {
  resetState();
  greetedFr();
  state.contacts.get(WA_ID).lang = 'ar';
  state.typedOutcome = 'handled';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t1', WA_ID, '180x160/140x120/260x60')])));
    assert.equal(state.typedCalls.length, 1);
    const call = state.typedCalls[0];
    assert.equal(call.waId, WA_ID);
    assert.equal(call.text, '180x160/140x120/260x60');
    assert.equal(call.lang, 'ar');
    assert.equal(call.config.photoDailyCap, 300);
    assert.equal(typeof call.deliver, 'function');
    assert.equal(typeof call.deliverImage, 'function');
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('typed measurements the reading cannot take are answered by the assistant', async () => {
  resetState();
  greetedFr();
  state.typedOutcome = 'fallback';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t2', WA_ID, '244*122')])));
    assert.equal(state.typedCalls.length, 1);
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('another read running: the typed list stays silent, no assistant either', async () => {
  resetState();
  greetedFr();
  state.typedOutcome = 'silent';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t3', WA_ID, '90x45x2')])));
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('measurements given over several messages are read together, the newest last', async () => {
  resetState();
  greetedFr();
  state.history = [
    { direction: 'user', body: 'avant' },
    { direction: 'bot', body: 'Bonjour' },
    { direction: 'user', body: 'ذيال تحت 45' },
    { direction: 'user', body: '📷 photo' },
    { direction: 'user', body: 'في عرض' },
  ];
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t4', WA_ID, 'طوال 195')])));
    assert.equal(state.typedCalls[0].text, 'ذيال تحت 45\nفي عرض\nطوال 195');
  });
});

// ismailamhih96, 05/12/2026: « 120x244 » alone (his panel), answered, then
// « 75x58 manom 6 »: the plan was made on the default 278×208 panel.
test('a panel size typed alone earlier goes with the measurements typed after an answer', async () => {
  resetState();
  greetedFr();
  state.history = [
    { direction: 'user', body: '120x244' },
    { direction: 'bot', body: 'Tapez les pièces : longueur x largeur x nombre' },
  ];
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t9', WA_ID, '75x58 manom 6')])));
    assert.equal(state.typedCalls[0].text, 'panneau 244x120\n75x58 manom 6');
  });
});

test('a question after a panel size is never read as measurements', async () => {
  resetState();
  greetedFr();
  state.history = [
    { direction: 'user', body: '120x244' },
    { direction: 'bot', body: 'Tapez les pièces' },
  ];
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t11', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.typedCalls.length, 0);
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('a panel size typed just before the pieces is named as the panel', async () => {
  resetState();
  greetedFr();
  state.history = [{ direction: 'user', body: '244x122' }];
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t12', WA_ID, '60x40x2')])));
    assert.equal(state.typedCalls[0].text, 'panneau 244x122\n60x40x2');
  });
});

test('no panel size before: the measurements are read alone', async () => {
  resetState();
  greetedFr();
  state.history = [
    { direction: 'user', body: '75x40' },
    { direction: 'bot', body: 'ok' },
  ];
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t10', WA_ID, '75x58 manom 6')])));
    assert.equal(state.typedCalls[0].text, '75x58 manom 6');
  });
});

test('a question without measurements never reaches the typed reading', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t5', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.typedCalls.length, 0);
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('measurements said in a voice note are read the same way', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'جوج بيبان 195 على 45' });
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.t6', WA_ID)])));
    assert.equal(state.typedCalls[0].text, 'جوج بيبان 195 على 45');
    assert.equal(state.assistantCalls.length, 0);
  });
});

test('a first contact typing measurements gets the greeting, then the typed-list reading', async () => {
  resetState();
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t7', WA_ID, '220 / 67')])));
    assert.equal(state.sent.length, 1, 'the greeting');
    assert.equal(state.typedCalls.length, 1);
    assert.equal(state.typedCalls[0].text, '220 / 67');
  });
});

// Hearing, then up to 20 s of typed reading: the assistant's time is what is
// left after both, or the route's 60 s run out and nothing goes out.
test('a voice note with sizes: the typed read gets the time left, then the assistant what remains after it', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'جوج بيبان 195 على 45' });
  state.typedOutcome = 'fallback';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  // Enough before the typed read, too little after it (the wait and the history come first).
  state.budget = (elapsed, calls) => (calls === 2 ? 12000 : null);
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.t8', WA_ID)])));
    assert.deepEqual(state.order, ['wait', 'history', 'budget:12000', 'typed', 'budget:null']);
    assert.equal(state.typedCalls[0].readTimeoutMs, 12000);
    assert.equal(state.assistantCalls.length, 0);
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.fallback.ar], 'darija heard: darija fallback');
  });
});

test('a voice note with sizes and no time left skips the typed read', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'heard', text: 'جوج بيبان 195 على 45' });
  state.budget = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.t9', WA_ID)])));
    assert.equal(state.typedCalls.length, 0);
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.fallback.ar], 'darija heard: darija fallback');
  });
});

test('a typed text message gives the typed read its own 20 s', async () => {
  resetState();
  greetedFr();
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.t10', WA_ID, '90x45x2')])));
    assert.equal(state.typedCalls[0].readTimeoutMs, undefined);
    assert.equal(state.order.filter((o) => o.startsWith('budget')).length, 0);
  });
});

// --- The site's WhatsApp button (spec 2026-11-23) ---------------------------

const { siteMessage } = loadTsModule('src/lib/whatsapp/site-contact.ts');

test('coexistence + scope ads: a new contact writing through the site button is asked their question, in French', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: 'ads' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.s1', WA_ID, siteMessage('atelier', 'fr'))])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, siteQuestion({ lang: 'fr', voice: true }).text);
    assert.equal(state.images.length, 0, 'no example sheet');
    assert.equal(state.contacts.get(WA_ID).fromAd, true, 'the site referral is stored: the next messages are answered too');
  });
});

test('coexistence + scope ads: the site message without its marker is an ordinary message, left to the owner', async () => {
  resetState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_SCOPE: 'ads' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.s2', WA_ID, "Bonjour, j'ai besoin d'aide dans l'atelier.")])));
    assert.equal(state.sent.length, 0);
  });
});

// Minuisr Aluminium, 23/11/2026: a voice note sent while his photo was read
// was answered « صوّر الورقة… وصيفطها ليا هنا », one second after his plan.
// The assistant waits for the read; the read lookup and the history come after the wait.
test('a message sent while a photo is read waits for it, then the read and the history are looked up', async () => {
  resetState();
  greetedFr();
  state.readWait = 'done';
  // The read stored while the message waited: the assistant is told of it.
  state.latestRead = () => (state.order.includes('wait') ? { pieceCount: 30, code: 'k7m2qx9dab' } : null);
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.budget = () => 9000;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw1', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.readWaitCalls.length, 1);
    assert.equal(state.readWaitCalls[0].waId, WA_ID);
    assert.ok(state.readWaitCalls[0].receivedAt instanceof Date);
    assert.equal(state.order[0], 'wait');
    assert.equal(state.order[1], 'history');
    const call = state.assistantCalls[0];
    assert.equal(call.photoReading, false);
    assert.equal(call.photoRead.pieceCount, 30);
    assert.equal(call.timeoutMs, 9000, 'after a wait, the assistant gets what is left of the time');
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('a photo still being read at the end of the wait: the assistant is told, the typed read is skipped', async () => {
  resetState();
  greetedFr();
  state.readWait = 'running';
  state.typedOutcome = 'handled';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw2', WA_ID, '90x45x2')])));
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls[0].photoReading, true);
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('no photo being read: no wait, the timing is unchanged', async () => {
  resetState();
  greetedFr();
  state.readWait = 'none';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw3', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.assistantCalls[0].photoReading, false);
    assert.equal(state.assistantCalls[0].timeoutMs, undefined);
    assert.equal(state.order.filter((o) => o.startsWith('budget')).length, 0);
  });
});

test('a newer message during the wait takes the answer over: no typed read, no assistant', async () => {
  resetState();
  greetedFr();
  state.readWait = 'done';
  state.newer = () => (state.order.includes('wait') ? [{ kind: 'text', body: 'Et le prix ?' }] : []);
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw4', WA_ID, '90x45x2')])));
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

// --- N, 28/11/2026: the read ran out of time, then « صيفط ليا نفس التصويرة » -----

const { readRetryJob } = loadTsModule('src/lib/whatsapp/photo-retry.ts');

test('a photo: the read can start again in its own request, signed, on this deployment', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.photoOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.rt1', WA_ID)])));
    const call = state.photoCalls[0];
    assert.equal(typeof call.scheduleRetry, 'function');
    assert.notEqual(call.retry, true);
    const posted = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      posted.push({ url: String(url), init });
      return new Response('ok', { status: 200 });
    };
    try {
      assert.equal(await call.scheduleRetry(), true);
      // A photo sent after the plan: the slot it took goes with the job (follow-up.ts).
      assert.equal(await call.scheduleRetry(2), true);
      // One more sheet for someone in a hurry: the try it took (urgent.ts).
      assert.equal(await call.scheduleRetry(1, true), true);
      // Many photos at once: this one waits for its turn there (photo-queue.ts).
      const since = new Date(call.now.getTime() - 20_000);
      assert.equal(await call.scheduleQueue({ first: 'wamid.rt0', since }), true);
      const waiting = readRetryJob(posted[3].init.body, posted[3].init.headers['x-qatlia-photo-retry'], APP_SECRET, Date.now());
      assert.deepEqual(waiting.together, { first: 'wamid.rt0', since: since.getTime() });
      assert.equal(waiting.photoAt, call.now.getTime());
      // « 195 or 19,5? » (comma-question.ts): the plan goes from there when no answer comes.
      assert.equal(await call.hold.input.startWait({ readId: 'read-1', code: 'abc' }), true);
      const held = readRetryJob(posted[4].init.body, posted[4].init.headers['x-qatlia-photo-retry'], APP_SECRET, Date.now());
      assert.deepEqual(held.held, { readId: 'read-1', code: 'abc' });
    } finally {
      globalThis.fetch = original;
    }
    const again = readRetryJob(posted[1].init.body, posted[1].init.headers['x-qatlia-photo-retry'], APP_SECRET, Date.now());
    assert.equal(again.followUp, 2);
    const urgent = readRetryJob(posted[2].init.body, posted[2].init.headers['x-qatlia-photo-retry'], APP_SECRET, Date.now());
    assert.deepEqual([urgent.urgent, urgent.followUp], [1, undefined]);
    // How much of the request's 60 s went before this photo: none to speak of here.
    assert.ok(call.spentMs >= 0 && call.spentMs < 10_000, String(call.spentMs));
    assert.equal(posted[0].url, 'https://qatlia.example/api/whatsapp/photo-retry');
    const job = readRetryJob(posted[0].init.body, posted[0].init.headers['x-qatlia-photo-retry'], APP_SECRET, Date.now());
    assert.deepEqual(
      { ...job, at: 0, photoAt: 0 },
      { waId: WA_ID, wamid: 'wamid.rt1', mediaId: 'media-wamid.rt1', lang: 'ar', at: 0, photoAt: 0 },
    );
    // When the photo came: the read again counts the photos sent with it from then (abdellah, 08/12/2026).
    assert.equal(job.photoAt, call.now.getTime());
    assert.ok(job.photoAt <= job.at);
  });
});

// عصام أمير, 17/12/2026: his second sheet sent to the atelier at 15:04:22, then by
// voice at 15:04:50 and 15:05:40 that his client was with him.
async function postWithFetch(message, answer = () => new Response('ok', { status: 200 })) {
  const posted = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    posted.push({ url: String(url), init });
    return answer();
  };
  try {
    await withEnv(CONFIGURED, () => POST(signedPost(messagesPayload([message]))));
  } finally {
    globalThis.fetch = original;
  }
  return posted;
}
const URGENT_TEXT = 'معايا واحد كليان ضروري خاصني نوريه débitage';
const urgentState = () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  state.latestRead = () => ({ pieceCount: 13, code: null });
  state.refused = 'media-2';
  state.urgentOpen = true;
};

test('« my client is with me » after a refused photo : that photo is read, the assistant says nothing', async () => {
  urgentState();
  const posted = await postWithFetch(textMessage('wamid.u1', WA_ID, URGENT_TEXT));
  assert.equal(posted.length, 1);
  const job = readRetryJob(posted[0].init.body, posted[0].init.headers['x-qatlia-photo-retry'], APP_SECRET, Date.now());
  assert.deepEqual({ ...job, at: 0 }, { waId: WA_ID, wamid: 'wamid.u1', mediaId: 'media-2', lang: 'ar', at: 0, urgent: 1 });
  assert.equal(state.sent.length, 1);
  assert.match(state.sent[0].body, /كنقرا الورقة/);
  assert.equal(state.assistantCalls.length, 0);
});

test('the same by voice', async () => {
  urgentState();
  state.voiceResult = () => ({ status: 'heard', text: URGENT_TEXT });
  const posted = await postWithFetch({ from: WA_ID, id: 'wamid.u2', type: 'audio', audio: { id: 'voice-1' } });
  assert.equal(posted.length, 1);
  assert.equal(state.assistantCalls.length, 0);
});

test('the read cannot start : the pieces can be typed, never silence after « je lis »', async () => {
  urgentState();
  await quietly(() => postWithFetch(textMessage('wamid.u3', WA_ID, URGENT_TEXT), () => new Response('no', { status: 500 })));
  assert.equal(state.sent.length, 2);
  assert.match(state.sent[1].body, /60x40x2/);
});

test('no refused photo, the exception used, or no hurry : the assistant answers, and knows when one more sheet can come', async () => {
  urgentState();
  state.refused = null;
  assert.equal((await postWithFetch(textMessage('wamid.u4', WA_ID, URGENT_TEXT))).length, 0);
  assert.equal(state.urgentClaims, 0, 'nothing taken for a sheet that is not there');
  assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 13, link: null, urgent: true });

  urgentState();
  state.urgentOpen = false;
  assert.equal((await postWithFetch(textMessage('wamid.u5', WA_ID, URGENT_TEXT))).length, 0);
  assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 13, link: null });

  urgentState();
  assert.equal((await postWithFetch(textMessage('wamid.u6', WA_ID, 'شحال الثمن ديال الرصيد عافاك؟'))).length, 0);
  assert.equal(state.assistantCalls.length, 1);
});

// « اوا » 25 s after the photo was answered « غايوصلك المخطط فالميساج الجاي »,
// five seconds after the read had failed: no plan came.
test('a photo still being read: the assistant may stay silent, and never offers a free try', async () => {
  resetState();
  greetedFr();
  state.readWait = 'running';
  state.assistantResult = () => ({ reply: '', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw5', WA_ID, 'اوا')])));
    const call = state.assistantCalls[0];
    assert.equal(call.photoReading, true);
    assert.equal(call.allowSilence, true);
    assert.equal(call.freeTry, false);
    assert.equal(state.sent.length, 0, 'an empty reply sends nothing, not the fallback');
  });
});

test('a read that ended without a plan while the message waited: handled as still pending', async () => {
  resetState();
  greetedFr();
  state.readWait = 'done';
  state.latestRead = () => null;
  state.assistantResult = () => ({ reply: '', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw6', WA_ID, 'Alors ?')])));
    const call = state.assistantCalls[0];
    assert.equal(call.photoReading, true);
    assert.equal(call.allowSilence, true);
    assert.equal(state.sent.length, 0);
  });
});

test('no photo being read: an empty reply is not allowed, the fallback still goes', async () => {
  resetState();
  greetedFr();
  state.readWait = 'none';
  state.assistantResult = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.rw7', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.assistantCalls[0].allowSilence, false);
    assert.equal(state.sent.length, 1);
  });
});

// --- alihfhug1468, 28/11/2026: the French ad text, then Tarifs in darija only ---

const { inBothLangs } = loadTsModule('src/lib/whatsapp/copy.ts');

// A foreign number: nothing says the language. (A Moroccan number is answered
// in darija since 12/12/2026, like its greeting: see whatsapp-darija-menus.test.js.)
test('a tap from a contact whose language nothing says: Tarifs in both languages, theirs first', async () => {
  resetState();
  const foreign = '33612345678';
  state.contacts.set(foreign, { waId: foreign, lang: 'ar', greetedAt: new Date(Date.now() - 60 * 60 * 1000), handoffUntil: null });
  state.history = [{ direction: 'user', body: 'Bonjour ! Puis-je en savoir plus à ce sujet ?' }, { direction: 'bot', body: 'مرحبا بيك' }];
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.bl1', foreign, '2')])));
    assert.equal(state.historyCalls[0].excludeWamid, 'wamid.bl1');
    assert.ok(state.sent[0].body.startsWith(inBothLangs(COPY.pricing, 'ar')));
  });
});

// 12/12/2026: the darija-only greeting (PR #239), then Tarifs in French and darija.
test('a tap from a Moroccan number that only sent the ad text: Tarifs in darija only, like its greeting', async () => {
  for (const waId of [WA_ID, 'MA.1163870366035687']) {
    resetState();
    state.contacts.set(waId, { waId, lang: 'ar', greetedAt: new Date(Date.now() - 60 * 60 * 1000), handoffUntil: null });
    state.history = [{ direction: 'user', body: 'Bonjour ! Puis-je en savoir plus à ce sujet ?' }, { direction: 'bot', body: 'مرحبا بيك' }];
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.bl1m', waId, '2')])));
      const body = state.sent[0].body;
      assert.ok(body === COPY.pricing.ar || body === `${COPY.pricing.ar}\n${PRICING_TRY.ar}`, `${waId}: ${body}`);
    });
  }
});

test('a Moroccan number greeted earlier, back through the ad: « Re-bonjour » in darija only', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(Date.now() - 2 * 60 * 60 * 1000), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([adPrefill('wamid.bl1r', WA_ID)])));
    assert.deepEqual(state.sent.map((m) => [m.body, m.buttons]), [[COPY.menuAgainAr, MENU_BUTTONS]]);
  });
});

test('a tap from a contact who wrote in French: Tarifs in French only', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(Date.now() - 60 * 60 * 1000), handoffUntil: null });
  state.history = [{ direction: 'user', body: 'Combien ça coûte ?' }];
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.bl2', WA_ID, '1')])));
    assert.equal(state.sent[0].body, COPY.howItWorks.fr);
  });
});

test('a typed question is not slowed by the language lookup: no history read before the answer path', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(Date.now() - 60 * 60 * 1000), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.bl3', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.historyCalls.length, 1, 'only the assistant reads the history');
  });
});

test('the language lookup fails: one language, as before', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(Date.now() - 60 * 60 * 1000), handoffUntil: null });
  Object.defineProperty(state, 'history', { configurable: true, get: () => { throw new Error('db down'); } });
  const original = console.error;
  console.error = () => {};
  try {
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.bl4', WA_ID, '1')])));
      assert.equal(state.sent[0].body, COPY.howItWorks.ar);
    });
  } finally {
    console.error = original;
    Object.defineProperty(state, 'history', { configurable: true, writable: true, enumerable: true, value: null });
  }
});

// --- ismail, 28/11/2026: a photo (its answer « الورقة الأولى ديالك تقرات ») and
// « ديبيتي. ليا » three seconds later: the assistant answered the same thing again.

test('a short text right after a photo: the assistant may stay silent, and offers no free try', async () => {
  resetState();
  greetedFr();
  state.imageCount = 1;
  state.assistantResult = () => ({ reply: '', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.ps1', WA_ID, 'ديبيتي. ليا')])));
    const call = state.assistantCalls[0];
    assert.equal(call.photoJustSent, true);
    assert.equal(call.allowSilence, true);
    assert.equal(call.freeTry, false);
    assert.equal(state.sent.length, 0);
    const look = state.inboundCounts.find((c) => c.kind === 'image');
    assert.ok(look, 'the recent photos are counted');
    assert.ok(Date.now() - look.since.getTime() <= 31_000 && Date.now() - look.since.getTime() >= 29_000);
  });
});

test('a real question right after a photo still gets its answer', async () => {
  resetState();
  greetedFr();
  state.imageCount = 1;
  state.assistantResult = () => ({ reply: 'Oui, partout au Maroc.', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.ps2', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.sent.length, 1);
    assert.equal(state.sent[0].body, 'Oui, partout au Maroc.');
  });
});

test('no photo just before: not told about one, an empty reply is not allowed', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.ps3', WA_ID, 'Bonjour, une question')])));
    assert.equal(state.assistantCalls[0].photoJustSent, false);
    assert.equal(state.assistantCalls[0].allowSilence, false);
  });
});

// --- BADR LEKHAL, 28/11/2026: « Salam prix », the assistant failed, only the
// advisor's fallback came: a price question gets the prices.

test('the assistant fails on a price question: the prices go out, not the fallback', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.pq1', WA_ID, 'Quel est le prix ?')])));
    assert.equal(state.sent.length, 1);
    assert.ok(state.sent[0].body.startsWith(COPY.pricing.fr), state.sent[0].body);
    assert.ok(!state.sent[0].body.includes(COPY.fallback.fr));
  });
  // « Salam prix » is darija in Latin letters: the prices in darija.
  resetState();
  greetedFr();
  state.assistantResult = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.pq1b', WA_ID, 'Salam prix')])));
    assert.ok(state.sent[0].body.startsWith(COPY.pricing.ar));
  });
});

test('the assistant fails on another question: the fallback, as before', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => null;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.pq2', WA_ID, 'Vous livrez à Fès ?')])));
    assert.equal(state.sent.length, 1);
    assert.ok(state.sent[0].body.startsWith(COPY.fallback.fr));
  });
});

// Imad (+212603906353), 14/12/2026 13:05: « كفاش ندير حساب فابور », the
// assistant failed, and only « the advisor will answer you » came, with his number.
test('the assistant fails on a sign-up question: how to sign up, not the fallback', async () => {
  for (const [lang, text] of [
    ['ar', 'كفاش ندير حساب فابور'],
    ['fr', 'Comment créer un compte ?'],
  ]) {
    resetState();
    greetedFr();
    state.assistantResult = () => null;
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage(`wamid.su-${lang}`, WA_ID, text)])));
      assert.equal(state.sent.length, 1);
      assert.equal(state.sent[0].body, COPY.signup[lang]);
      assert.equal(state.outbound.at(-1).kind, 'fixed');
    });
  }
});

// --- Mohsine (+212650147018), 28/11/2026: Démo tapped 18 s after his photo,
// « Prenez en photo votre fiche… » while his plan came 9 s later.

test('Démo tapped while a photo is being read: a short "your plan comes here", not the photo explanation', async () => {
  resetState();
  greetedFr();
  state.readRunning = () => true;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.dm1', WA_ID, '1')])));
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.planComing.fr]);
  });
});

test('Démo tapped with no read running: the photo explanation, as before', async () => {
  resetState();
  greetedFr();
  state.readRunning = () => false;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.dm2', WA_ID, '1')])));
    assert.equal(state.sent[0].body, COPY.howItWorks.fr);
  });
});

test('the "your plan comes here" text promises no delay', () => {
  for (const text of Object.values(COPY.planComing)) {
    assert.ok(!/دابا|secondes|ثواني|tout de suite|très vite|فالحين/.test(text), text);
  }
});

// « الحمد لله », 01/12/2026 22:09: an album of photos came as one unsupported
// message, no photo followed, and the bot stayed silent for hours. ismail,
// 01/12/2026 00:10: the same album marker, then his three photos one by one.
const albumMessage = (id, from) => ({
  from,
  id,
  type: 'unsupported',
  errors: [{ code: 131051, title: 'Message type unknown' }],
  unsupported: { type: 'album' },
});

test('an album whose photos never come gets one reply asking for the sheets one by one', async () => {
  resetState();
  greetedFr();
  await withEnv(CONFIGURED, async () => {
    const before = Date.now();
    await POST(signedPost(messagesPayload([albumMessage('wamid.al1', WA_ID)])));
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.albumMissing.fr]);
    assert.equal(state.outbound.at(-1).kind, 'album_missing');
    // The photos looked for: the ones sent with the album, just before it or after it.
    const lookup = state.inboundCounts.find((c) => c.kind === 'image');
    assert.ok(lookup, 'photos looked up');
    assert.ok(lookup.since.getTime() <= before - 20_000, 'photos sent just before the album count');
  });
});

test('an album whose photos came after it gets no reply of its own: the photos are answered', async () => {
  resetState();
  greetedFr();
  state.imageCount = 1;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([albumMessage('wamid.al2', WA_ID)])));
    assert.equal(state.sent.length, 0);
  });
});

test('an album delivered with its photos is left to the photos, without even looking', async () => {
  resetState();
  greetedFr();
  state.photoOutcome = 'silent';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([albumMessage('wamid.al3', WA_ID), imageMessage('wamid.al3p', WA_ID)])));
    assert.equal(state.sent.length, 0);
    assert.equal(state.photoCalls.length, 1);
    assert.equal(state.inboundCounts.filter((c) => c.kind === 'image').length, 0);
  });
});

test('an album as the very first message gets the reply in darija, and the contact counts as greeted', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: null, handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([albumMessage('wamid.al4', WA_ID)])));
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.albumMissing.ar]);
    assert.equal(state.updates.filter((u) => u.patch.greetedAt instanceof Date).length, 1);
  });
});

test('the wait for the photos of an album defaults to 20 s and reads WHATSAPP_ALBUM_WAIT_MS', () => {
  const { getWhatsAppConfig } = loadTsModule('src/lib/whatsapp/config.ts');
  const env = {
    WHATSAPP_APP_SECRET: APP_SECRET,
    WHATSAPP_VERIFY_TOKEN: VERIFY_TOKEN,
    WHATSAPP_ACCESS_TOKEN: 'tok',
    WHATSAPP_PHONE_NUMBER_ID: PHONE_NUMBER_ID,
  };
  assert.equal(getWhatsAppConfig(env).albumWaitMs, 20_000);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_ALBUM_WAIT_MS: '0' }).albumWaitMs, 0);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_ALBUM_WAIT_MS: '15000' }).albumWaitMs, 15_000);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_ALBUM_WAIT_MS: 'abc' }).albumWaitMs, 20_000);
  assert.equal(getWhatsAppConfig({ ...env, WHATSAPP_ALBUM_WAIT_MS: '50000' }).albumWaitMs, 20_000, 'never more than 30 s');
});

// Youness Bouzbaira (+212704334016), 14/12/2026 12:14: a message WhatsApp does
// not deliver (unsupported, error 131051, not an album) got no answer at all.
// ✌️✌️✌️✌️ (+212669266259), 13/12/2026 11:16: the same marker came with two
// photos: those are answered, the marker gets nothing of its own.
const unknownMessage = (id, from) => ({
  from,
  id,
  type: 'unsupported',
  errors: [{ code: 131051, title: 'Message type unknown' }],
});

test('a message WhatsApp does not deliver, alone: one short reply asking to send it again', async () => {
  for (const lang of ['fr', 'ar']) {
    resetState();
    greetedFr();
    state.contacts.get(WA_ID).lang = lang;
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([unknownMessage(`wamid.un-${lang}`, WA_ID)])));
      assert.deepEqual(state.sent.map((m) => m.body), [COPY.unsupported[lang]]);
      assert.equal(state.outbound.at(-1).kind, 'unsupported_reply');
    });
  }
});

test('several messages WhatsApp does not deliver, one after the other: one reply in the hour', async () => {
  resetState();
  greetedFr();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([unknownMessage('wamid.un5a', WA_ID)])));
    await POST(signedPost(messagesPayload([unknownMessage('wamid.un5b', WA_ID)])));
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.unsupported.fr]);
    const lookup = state.countCalls.find((c) => c.kind === 'unsupported_reply');
    assert.ok(Date.now() - lookup.since.getTime() >= 60 * 60 * 1000, 'looked up over the last hour');
  });
});

test('a message WhatsApp does not deliver, with photos around it: the photos are answered, nothing else', async () => {
  resetState();
  greetedFr();
  state.imageCount = 1;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([unknownMessage('wamid.un2', WA_ID)])));
    assert.equal(state.sent.length, 0);
  });
  resetState();
  greetedFr();
  state.photoOutcome = 'silent';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([unknownMessage('wamid.un3', WA_ID), imageMessage('wamid.un3p', WA_ID)])));
    assert.equal(state.sent.length, 0);
    assert.equal(state.photoCalls.length, 1);
  });
});

test('a message WhatsApp does not deliver, then a text: the text is answered, nothing for the marker', async () => {
  resetState();
  greetedFr();
  state.newer = () => [{ kind: 'text', body: 'Bonjour, vous êtes là ?' }];
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([unknownMessage('wamid.un4', WA_ID)])));
    assert.equal(state.sent.length, 0);
  });
});

test('the reply to a message WhatsApp does not deliver promises nothing and names no advisor', () => {
  for (const text of Object.values(COPY.unsupported)) {
    assert.ok(!/دابا|très vite|tout de suite|conseiller|المستشار|مستشار|https?:/.test(text), text);
  }
});

test('an album delivered with a text but no photo still asks for the sheets', async () => {
  resetState();
  greetedFr();
  state.assistantResult = () => ({ reply: 'Merci !', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([albumMessage('wamid.al5', WA_ID), textMessage('wamid.al5t', WA_ID, 'voilà mes fiches')])));
    assert.equal(state.sent[0].body, COPY.albumMissing.fr);
  });
});

// 11/12/2026: « ✅ صحيح » under the piece list of a drawing makes its plan;
// without a list waiting, the same word is routed as before.
test('the drawing list button is answered by the drawing answer, before any menu', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.drawingOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.dr1', WA_ID, 'list_ok')])));
  });
  assert.equal(state.drawingCalls.length, 1);
  assert.equal(state.drawingCalls[0].reply, 'ok');
  assert.equal(state.drawingCalls[0].lang, 'ar');
  assert.equal(state.sent.length, 0);
  assert.equal(state.assistantCalls.length, 0);
});

test('« صحيح » with no list waiting goes on as before', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.dr2', WA_ID, 'صحيح')])));
  });
  assert.equal(state.drawingCalls.length, 1);
  assert.equal(state.assistantCalls.length, 1);
});

test('a message that is not a yes never asks for a drawing list', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.dr3', WA_ID, 'شحال الثمن؟')])));
  });
  assert.equal(state.drawingCalls.length, 0);
});

// --- A bare « ok » right after the greeting: one reminder ---------------------
// Abd Rafik « Ok », 🥰🥰 « Oki », Abou adam « شكرا » (11-12/12/2026): greeted,
// shown the example, they acknowledged and never sent a photo; the bot stayed silent.

const GREETED_AR_HISTORY = [
  { direction: 'user', body: 'سلام، بغيت المعلومات' },
  { direction: 'bot', body: GREETING_AR },
  { direction: 'bot', body: exampleCaption('ar', false) },
];
const GREETED_AD_HISTORY = [
  { direction: 'user', body: 'Bonjour ! Puis-je en savoir plus à ce sujet ?' },
  { direction: 'bot', body: GREETING_AD },
  { direction: 'bot', body: exampleCaption('ar', true) },
];

const greetedAr = () => state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(Date.now() - 60 * 1000), handoffUntil: null });

test('a bare ok after the greeting, before any photo, gets one reminder to send the sheet or type the measures', async () => {
  for (const body of ['Ok', 'Oki', 'شكرا', 'واخا']) {
    resetState();
    greetedAr();
    state.history = GREETED_AR_HISTORY;
    state.assistantResult = () => ({ reply: 'العفو', handoff: false });
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage('wamid.n1', WA_ID, body)])));
    });
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.ackNudge.ar], body);
    assert.deepEqual(state.outbound.map((o) => o.kind), ['ack_nudge'], body);
    assert.equal(state.assistantCalls.length, 0, body);
    assert.equal(state.typedCalls.length, 0, body);
  }
});

test('the reminder goes once per contact: the next ok stays unanswered', async () => {
  resetState();
  greetedAr();
  state.history = GREETED_AR_HISTORY;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.n2', WA_ID, 'Ok')])));
    await POST(signedPost(messagesPayload([textMessage('wamid.n3', WA_ID, 'شكرا')])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.ackNudge.ar]);
  const count = state.countCalls.find((c) => c.kind === 'ack_nudge');
  assert.equal(count.since.getTime(), 0, 'ever, not over a window');
});

test('a reminder after a bilingual greeting comes in both languages, the contact\'s first, unless the ok says the language', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'fr', greetedAt: new Date(Date.now() - 60 * 1000), handoffUntil: null });
  state.history = GREETED_AD_HISTORY;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.n4', WA_ID, 'Ok')])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [inBothLangs(COPY.ackNudge, 'fr')]);

  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(Date.now() - 60 * 1000), handoffUntil: null });
  state.history = GREETED_AD_HISTORY;
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.n5', WA_ID, 'شكرا')])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.ackNudge.ar], 'Arabic letters: darija only');
});

test('no reminder after a photo, a plan, a read under way, a reminder already sent, or a failed lookup', async () => {
  const cases = {
    'a photo sent earlier': () => (state.imageCount = 1),
    'an album sent earlier': () => (state.albumCount = 1),
    'a photo in the history': () => (state.history = [...GREETED_AR_HISTORY, { direction: 'user', body: '📷 photo' }, { direction: 'bot', body: 'ما قدرتش نقرا هاد الورقة' }]),
    'a plan already made (typed measures)': () => (state.latestRead = () => ({ pieceCount: 3, code: 'k7m2qx9dab' })),
    'a read under way': () => (state.readWait = 'running'),
    'a read just done': () => (state.readWait = 'done'),
    'a reminder already sent': () => state.outbound.push({ waId: WA_ID, wamid: 'wamid.OLD', direction: 'bot', kind: 'ack_nudge', body: COPY.ackNudge.ar }),
    'the photo count failing': () => (state.inboundCountError = new Error('db down')),
    'the reminder count failing': () => (state.botCountError = new Error('db down')),
  };
  for (const [name, arrange] of Object.entries(cases)) {
    resetState();
    greetedAr();
    state.history = GREETED_AR_HISTORY;
    arrange();
    await quietly(() =>
      withEnv(CONFIGURED, async () => {
        await POST(signedPost(messagesPayload([textMessage('wamid.n6', WA_ID, 'Ok')])));
      }),
    );
    assert.equal(state.sent.length, 0, name);
    assert.equal(state.assistantCalls.length, 0, name);
  }
});

test('no reminder when photos are not read here (WHATSAPP_PHOTO_DAILY_CAP=0)', async () => {
  resetState();
  greetedAr();
  state.history = GREETED_AR_HISTORY;
  await withEnv({ ...CONFIGURED, WHATSAPP_PHOTO_DAILY_CAP: '0' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.n7', WA_ID, 'Ok')])));
  });
  assert.equal(state.sent.length, 0);
});

test('the measures the reminder shows, typed as they are, go to the typed read', async () => {
  resetState();
  greetedAr();
  state.history = [...GREETED_AR_HISTORY, { direction: 'user', body: 'Ok' }, { direction: 'bot', body: COPY.ackNudge.ar }];
  state.typedOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.n8', WA_ID, '60x40x2')])));
  });
  assert.equal(state.typedCalls.length, 1);
  assert.equal(state.typedCalls[0].text, '60x40x2');
  assert.equal(state.assistantCalls.length, 0);
});

// --- The advisor's number at most once per 24 h, on every path -----------------
// ahmadbao299, 11/12/2026: a video at 21:13 got mediaHandoff and the number,
// an audio not heard at 21:16 got voiceUnclear and the number again.

const videoMessage = (id, from) => ({ from, id, type: 'video', video: { id: `media-${id}` } });
const REDIRECT = { ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' };

test('redirect mode: a video then an audio not heard give the advisor number once', async () => {
  resetState();
  greetedFr();
  state.voiceResult = () => ({ status: 'unheard', reason: 'empty' });
  await withEnv(REDIRECT, async () => {
    await POST(signedPost(messagesPayload([videoMessage('wamid.b1', WA_ID)])));
    await POST(signedPost(messagesPayload([voiceMessage('wamid.b2', WA_ID)])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [`${COPY.mediaHandoff.fr}\n\n${COPY.redirect.fr}`, COPY.voiceUnclear.fr]);
  assert.deepEqual(state.outbound.map((o) => o.kind), ['redirect', 'fixed']);
});

test('redirect mode: media the bot cannot open, once the number went out, gets the text without it', async () => {
  resetState();
  greetedFr();
  state.redirectCount = 1;
  await withEnv(REDIRECT, async () => {
    await POST(signedPost(messagesPayload([videoMessage('wamid.b3', WA_ID)])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.mediaHandoff.fr]);
  assert.equal(state.outbound[0].kind, 'fixed');
  const count = state.countCalls.find((c) => c.kind === 'redirect');
  assert.ok(Math.abs(Date.now() - 24 * 60 * 60 * 1000 - count.since.getTime()) < 5000, 'over the last 24 h');
});

test('redirect mode: an audio not heard, once the number went out, gets voiceUnclear alone', async () => {
  resetState();
  greetedFr();
  state.redirectCount = 1;
  state.voiceResult = () => ({ status: 'unheard', reason: 'daily_cap' });
  await withEnv(REDIRECT, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.b4', WA_ID)])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.voiceUnclear.fr]);
  assert.equal(state.outbound[0].kind, 'fixed');
  assert.equal(handoffUpdates().length, 0);
});

test('redirect mode: the daily cap, once the number went out, answers without it', async () => {
  for (const message of [textMessage('wamid.b5', WA_ID, 'Encore une question'), voiceMessage('wamid.b6', WA_ID)]) {
    resetState();
    greetedFr();
    state.assistantCount = 20;
    state.redirectCount = 1;
    await withEnv(REDIRECT, async () => {
      await POST(signedPost(messagesPayload([message])));
    });
    assert.deepEqual(state.sent.map((m) => m.body), [COPY.fallback.fr], message.type);
    assert.equal(state.outbound[0].kind, 'fixed', message.type);
  }
  // Not given yet: the cap still gives it.
  resetState();
  greetedFr();
  state.assistantCount = 20;
  await withEnv(REDIRECT, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.b7', WA_ID, 'Encore une question')])));
  });
  assert.deepEqual(state.sent.map((m) => m.body), [COPY.advisorRedirect.fr]);
  assert.equal(state.outbound[0].kind, 'redirect');
});

// 11/12/2026: Salah and Lahrizi typed the overall sizes of their furniture and
// got « حساب البياسات خدمتك نتا » from the assistant. The drawing's proposal goes first.
const SALAH = 'إرتفاع. 1.95》العرض. 2.63》profondeur 48';
const LAHRIZI = 'بغيت يكون فيه فالطول 200 والعرض 210 ولغرق 60 بغيتو كوليس اول';

test('furniture sizes typed: the proposal goes out, before the typed list and the assistant', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.furnitureOutcome = 'handled';
  state.assistantResult = () => ({ reply: 'حساب البياسات خدمتك نتا', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.fu1', WA_ID, SALAH)])));
    assert.equal(state.furnitureCalls.length, 1);
    const call = state.furnitureCalls[0];
    assert.deepEqual(call.size, { height: 195, width: 263, depth: 48, sliding: false });
    assert.equal(call.waId, WA_ID);
    assert.equal(call.lang, 'ar');
    assert.equal(call.config.photoDailyCap, 300);
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
    // The list goes with « ✅ / ✏️ » as a drawing_proposal: a typed « واخا » right under it says yes (drawing-answer.ts).
    const { DRAWING_BUTTONS } = loadTsModule('src/lib/whatsapp/copy.ts');
    assert.equal(await call.deliverChoice('القائمة', DRAWING_BUTTONS.ar), true);
    assert.deepEqual(state.sent[0].buttons, DRAWING_BUTTONS.ar);
    assert.equal(state.outbound.at(-1).kind, 'drawing_proposal');
  });
});

test('furniture sizes the proposal cannot take (plan already had, no read): typed list, then the assistant as before', async () => {
  resetState();
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.furnitureOutcome = 'fallback';
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.fu2', WA_ID, LAHRIZI)])));
    assert.deepEqual(state.furnitureCalls[0].size, { height: 200, width: 210, depth: 60, sliding: true });
    assert.deepEqual(state.order.filter((step) => step === 'furniture' || step === 'typed'), ['furniture', 'typed']);
    assert.deepEqual(state.sent.map((m) => m.body), ['ok']);
  });
});

test('another read running: the furniture proposal stays silent, nothing else answers', async () => {
  resetState();
  greetedFr();
  state.furnitureOutcome = 'silent';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.fu3', WA_ID, 'Hauteur 200 largeur 120 profondeur 60')])));
    assert.equal(state.typedCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
  });
});

test('a piece list or a panel size never reaches the furniture proposal', async () => {
  for (const text of ['200x60x2\n100x50x4', '280x207', 'الطول 200 والعرض 100']) {
    resetState();
    greetedFr();
    state.typedOutcome = 'handled';
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([textMessage(`wamid.fu4.${text.length}`, WA_ID, text)])));
    });
    assert.equal(state.furnitureCalls.length, 0, text);
  }
});

test('a photo still being read: no furniture proposal', async () => {
  resetState();
  greetedFr();
  state.readWait = 'running';
  state.assistantResult = () => ({ reply: '', handoff: false });
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.fu5', WA_ID, SALAH)])));
  });
  assert.equal(state.furnitureCalls.length, 0);
});

// Account mode (migration 032, spec 2026-12-19-whatsapp-comptes): the four
// entry points read on the number's account; the assistant knows its balance.
const accountState = () => {
  resetState();
  state.accounts = true;
  state.contacts.set(WA_ID, { waId: WA_ID, lang: 'ar', greetedAt: new Date(), handoffUntil: null });
  state.assistantResult = () => ({ reply: 'ok', handoff: false });
};

test('account mode reaches the photo, the typed list, « ✅ » and the typed furniture', async () => {
  accountState();
  state.photoOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.ac1', WA_ID)])));
    await POST(signedPost(messagesPayload([textMessage('wamid.ac2', WA_ID, '180x60x2')])));
    await POST(signedPost(messagesPayload([textMessage('wamid.ac3', WA_ID, '✅ صحيح')])));
    await POST(signedPost(messagesPayload([textMessage('wamid.ac4', WA_ID, SALAH)])));
  });
  assert.equal(state.photoCalls[0].accounts, true);
  assert.equal(state.typedCalls[0].accounts, true);
  assert.equal(state.drawingCalls[0].accounts, true);
  assert.equal(state.furnitureCalls[0].accounts, true);

  resetState();
  greetedFr();
  state.photoOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.ac5', WA_ID)])));
  });
  assert.equal(state.photoCalls[0].accounts, false, 'off without migration 032');
});

test('account mode: the assistant has the balance and no plan slot nor hurry; « my client is waiting » reads nothing', async () => {
  accountState();
  state.linked = () => 'user-1';
  state.balance = () => 7;
  state.latestRead = () => ({ pieceCount: 13, code: 'k7m2qx9dab' });
  state.followUp = () => {
    throw new Error('no plan slot in account mode');
  };
  state.refused = 'media-2';
  state.urgentOpen = true;
  const posted = await postWithFetch(textMessage('wamid.ac6', WA_ID, URGENT_TEXT));
  assert.equal(posted.length, 0, 'a refused photo does not happen with an account');
  assert.equal(state.urgentClaims, 0);
  assert.deepEqual(state.assistantCalls[0].account, { balance: 7 });
  assert.deepEqual(state.assistantCalls[0].photoRead, { pieceCount: 13, link: 'https://qatlia.ma/w/k7m2qx9dab' });
});

test('account mode: a number without an account yet may get the free try; one with an account, none', async () => {
  accountState();
  await postWithFetch(textMessage('wamid.ac7', WA_ID, 'الثمن'));
  assert.equal(state.assistantCalls[0].freeTry, true);
  assert.deepEqual(state.assistantCalls[0].account, { balance: null });

  accountState();
  state.linked = () => 'user-1';
  state.balance = () => 0;
  await postWithFetch(textMessage('wamid.ac8', WA_ID, 'الثمن'));
  assert.equal(state.assistantCalls[0].freeTry, false);
  assert.deepEqual(state.assistantCalls[0].account, { balance: 0 });
});

test('account mode: a failing account lookup leaves the balance unknown, the answer still goes', async () => {
  accountState();
  state.linked = () => {
    throw new Error('db down');
  };
  await quietly(() => postWithFetch(textMessage('wamid.ac9', WA_ID, 'الثمن')));
  assert.deepEqual(state.assistantCalls[0].account, { balance: null });
  assert.equal(state.assistantCalls[0].freeTry, false);
  assert.equal(state.sent[0].body, 'ok');
});

// The « recharge » text gives the advisor's number: the next handoff does not give it again.
test('the advisor link inside the « recharge » text counts as sent', async () => {
  accountState();
  state.noCreditsCount = 1;
  state.assistantResult = () => ({ reply: 'كتب للمستشار', handoff: true });
  await withEnv({ ...CONFIGURED, WHATSAPP_HANDOFF_MODE: 'redirect' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.ac10', WA_ID, 'بغيت نشارجي')])));
  });
  assert.equal(state.assistantCalls[0].advisorLinkSent, true);
  assert.deepEqual(state.sent.map((m) => m.body), ['كتب للمستشار']);
});

// The login link (spec 2026-12-19-whatsapp-connexion): nobody types a word, they tap.
// Linking a site account and this number (spec 2026-12-19-whatsapp-connexion §3).
test('« ربط CODE » asks ✅ / ❌, and the taps answer it', async () => {
  accountState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.lk1', WA_ID, 'ربط ABC234')])));
    assert.equal(state.linkAsks.length, 1);
    assert.equal(state.linkAsks[0].code, 'ABC234');
    assert.equal(state.linkAsks[0].waId, WA_ID);
    assert.equal(await state.linkAsks[0].deliverChoice('🔗 ?', [{ id: 'link_yes', title: '✅ واخا' }]), true);
    assert.equal(state.outbound.at(-1).kind, 'link_confirm');
    await POST(signedPost(messagesPayload([buttonTap('wamid.lk2', WA_ID, 'link_yes')])));
    await POST(signedPost(messagesPayload([buttonTap('wamid.lk3', WA_ID, 'link_no')])));
  });
  assert.deepEqual(state.linkAnswers.map((a) => a.yes), [true, false]);
  assert.equal(state.assistantCalls.length, 0);
});

test('linking before migration 033, or account mode off: the usual path', async () => {
  accountState();
  state.linkAskResult = 'unavailable';
  await postWithFetch(textMessage('wamid.lk4', WA_ID, 'ربط ABC234'));
  assert.equal(state.assistantCalls.length, 1, 'not 033: the assistant answers');

  accountState();
  state.accounts = false;
  await postWithFetch(textMessage('wamid.lk5', WA_ID, 'ربط ABC234'));
  assert.equal(state.linkAsks.length, 0);
});

test('a tap on « 🔑 » sends the login link at once', async () => {
  accountState();
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.lg1', WA_ID, 'login')])));
  });
  assert.equal(state.loginCalls.length, 1);
  assert.equal(state.loginCalls[0].waId, WA_ID);
  assert.equal(state.loginCalls[0].lang, 'ar');
  assert.equal(state.assistantCalls.length, 0);
  assert.equal(state.sent.length, 0);
});

// The plan to print (spec 2026-12-20-whatsapp-pdf): a tap on « 📄 » comes back
// as `pdf:<readId>` and sends that read's plan, like « 🔑 », even while the
// advisor talks: it is a button, never a word of the talk.
const PDF_READ_ID = '0fe7a3a6-28fe-4603-a77f-6f0508fb1eda';

test("a tap on 📄 sends that read's plan, even while the advisor talks, with no assistant", async () => {
  for (const withHuman of [false, true]) {
    accountState();
    if (withHuman) state.contacts.get(WA_ID).handoffUntil = new Date(Date.now() + 60 * 60 * 1000);
    await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
      await POST(signedPost(messagesPayload([buttonTap(`wamid.pdf${withHuman}`, WA_ID, `pdf:${PDF_READ_ID}`)])));
    });
    assert.equal(state.pdfCalls.length, 1, `withHuman ${withHuman}`);
    assert.equal(state.pdfCalls[0].waId, WA_ID);
    assert.equal(state.pdfCalls[0].readId, PDF_READ_ID);
    assert.equal(state.pdfCalls[0].lang, 'ar');
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.sent.length, 0);
    assert.equal(state.loginCalls.length, 0);
  }
});

// « 195 or 19,5? » (comma-question.ts): the plan waits for this answer.
test('an answer about a doubtful size is taken before the assistant, even while the advisor talks', async () => {
  for (const withHuman of [false, true]) {
    accountState();
    if (withHuman) state.contacts.get(WA_ID).handoffUntil = new Date(Date.now() + 60 * 60 * 1000);
    const text = `comma:${PDF_READ_ID}:198>19.8`;
    await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
      await POST(signedPost(messagesPayload([buttonTap(`wamid.cq${withHuman}`, WA_ID, text)])));
      assert.deepEqual(state.commaCalls.map((c) => [c.waId, c.lang, c.text]), [[WA_ID, 'ar', text]]);
      assert.equal(state.assistantCalls.length, 0);
      await state.commaCalls[0].deliver('نص', 'comma_edit');
      assert.equal(state.outbound.at(-1).kind, 'comma_edit');
    });
  }
});

test('outside account mode no size is asked about, nor any answer looked for', async () => {
  accountState();
  state.accounts = false;
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.cq9', WA_ID, '19,5')])));
    await POST(signedPost(messagesPayload([voiceMessage('wamid.cq10', WA_ID)])));
  });
  assert.equal(state.commaCalls.length, 0);
  assert.equal(state.commaVoiceCalls.length, 0);
  assert.equal(state.voiceCalls.length, 1);
});

// champions soualem de boxe, 26/12/2026 10:25: his voice note in answer to
// « write the right size » was heard and answered by the assistant.
test('a voice note in answer to « write the right size » is not heard: the size is asked in writing', async () => {
  accountState();
  state.commaVoice = 'handled';
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.cv1', WA_ID)])));
    assert.deepEqual(state.commaVoiceCalls.map((c) => [c.waId, c.lang]), [[WA_ID, 'ar']]);
    assert.equal(state.voiceCalls.length, 0);
    assert.equal(state.assistantCalls.length, 0);
    await state.commaVoiceCalls[0].deliver('نص', 'comma_edit_voice');
    assert.equal(state.outbound.at(-1).kind, 'comma_edit_voice');
  });
});

test('any other voice note of an account is heard as before', async () => {
  accountState();
  state.voiceResult = () => ({ status: 'heard', text: 'شحال من لوحة خاصني؟' });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.cv2', WA_ID)])));
  });
  assert.equal(state.commaVoiceCalls.length, 1);
  assert.equal(state.voiceCalls.length, 1);
  assert.equal(state.assistantCalls.length, 1);
  // What was said may answer the question about the sizes: asked first, marked as said.
  assert.deepEqual(state.commaCalls.map((c) => [c.waId, c.text, c.spoken]), [[WA_ID, 'شحال من لوحة خاصني؟', true]]);
});

// جواد العماري, 29/12/2026 09:38: a voice note under the question about the sizes.
test('a voice note that answers the question about the sizes is not given to the assistant', async () => {
  accountState();
  state.commaAnswer = 'handled';
  state.voiceResult = () => ({ status: 'heard', text: 'اه صحيحين' });
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([voiceMessage('wamid.cv3', WA_ID)])));
  });
  assert.equal(state.commaCalls.length, 1);
  assert.equal(state.assistantCalls.length, 0);
});

test('the sizes to choose from: buttons up to three, a list above', async () => {
  accountState();
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([textMessage('wamid.cq11', WA_ID, 'سلام')])));
    const rows = (n) => Array.from({ length: n }, (_, i) => ({ id: `comma:${PDF_READ_ID}:line:${i}h`, title: `19${i} × 40` }));
    const { askChoice } = state.commaCalls[0];
    assert.equal(await askChoice('شكون الغالطة؟', rows(3), 'comma_edit'), true);
    assert.deepEqual(state.sent.at(-1).buttons, rows(3));
    assert.equal(await askChoice('شكون الغالطة؟', rows(5), 'comma_edit'), true);
    assert.deepEqual(state.sent.at(-1).list, rows(5));
    assert.equal(state.outbound.at(-1).kind, 'comma_edit');
  });
});

test('outside account mode a pdf: text is not taken as a tap', async () => {
  accountState();
  state.accounts = false;
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.pdf9', WA_ID, `pdf:${PDF_READ_ID}`)])));
  });
  assert.equal(state.pdfCalls.length, 0);
  assert.equal(state.assistantCalls.length, 1, 'the usual answer');
});

// Final review, 19/12: while the advisor talks with the person, a typed
// « حسابي » is a word of that talk; only the « 🔑 » button still asks for the link.
test('during a human handoff, a typed word is left to the human; the button still works', async () => {
  for (const [message, expected] of [
    [textMessage('wamid.lg9', WA_ID, 'دخول'), 0],
    [buttonTap('wamid.lg10', WA_ID, 'login'), 1],
  ]) {
    accountState();
    state.contacts.get(WA_ID).handoffUntil = new Date(Date.now() + 60 * 60 * 1000);
    await withEnv(CONFIGURED, async () => {
      await POST(signedPost(messagesPayload([message])));
    });
    assert.equal(state.loginCalls.length, expected, message.id);
  }
});

test('account mode off: « login » goes on as before', async () => {
  accountState();
  state.accounts = false;
  await withEnv({ ...CONFIGURED, WHATSAPP_BOT_MODEL: 'test/model' }, async () => {
    await POST(signedPost(messagesPayload([buttonTap('wamid.lg2', WA_ID, 'login')])));
  });
  assert.equal(state.loginCalls.length, 0);
  assert.equal(state.assistantCalls.length, 1);
});

test('a voice note saying « دخول » sends the link', async () => {
  accountState();
  state.voiceResult = () => ({ status: 'heard', text: 'دخول' });
  await postWithFetch({ from: WA_ID, id: 'wamid.lg3', type: 'audio', audio: { id: 'voice-1' } });
  assert.equal(state.loginCalls.length, 1);
  assert.equal(state.assistantCalls.length, 0);
});

// الرزاق, 21/12/2026: « Pdf » typed got the login link; the bot has the plan to print.
test('« Pdf » typed or said sends the plan of the last sheet, with no assistant', async () => {
  for (const [message, heard] of [
    [textMessage('wamid.pr1', WA_ID, 'Pdf'), null],
    [{ from: WA_ID, id: 'wamid.pr2', type: 'audio', audio: { id: 'voice-1' } }, 'بغيت ورقة المخطط'],
  ]) {
    accountState();
    state.latestId = () => PDF_READ_ID;
    if (heard) state.voiceResult = () => ({ status: 'heard', text: heard });
    await postWithFetch(message);
    assert.deepEqual(state.pdfCalls.map((c) => [c.waId, c.readId]), [[WA_ID, PDF_READ_ID]], message.id);
    assert.equal(state.assistantCalls.length, 0);
    assert.equal(state.loginCalls.length, 0);
    assert.equal(state.sent.length, 0);
  }
});

test('« Pdf » with no sheet read, while a photo is read, with the lookup down, or outside account mode: the usual answer', async () => {
  const cases = {
    'no sheet': () => {},
    reading: () => {
      state.latestId = () => PDF_READ_ID;
      state.readWait = 'running';
    },
    'lookup down': () => {
      state.latestId = () => {
        throw new Error('db down');
      };
    },
    'no accounts': () => {
      state.latestId = () => PDF_READ_ID;
      state.accounts = false;
    },
  };
  for (const [name, setUp] of Object.entries(cases)) {
    accountState();
    setUp();
    await quietly(() => postWithFetch(textMessage(`wamid.pr-${name}`, WA_ID, 'Pdf')));
    assert.equal(state.pdfCalls.length, 0, name);
    assert.equal(state.assistantCalls.length, 1, name);
  }
});

test('« Pdf » typed while the advisor talks is left to the advisor', async () => {
  accountState();
  state.latestId = () => PDF_READ_ID;
  state.contacts.get(WA_ID).handoffUntil = new Date(Date.now() + 60 * 60 * 1000);
  await postWithFetch(textMessage('wamid.pr5', WA_ID, 'Pdf'));
  assert.equal(state.pdfCalls.length, 0);
});

test('asked in other words to print, the assistant has the plan sent; with none, the account opens', async () => {
  accountState();
  state.latestId = () => PDF_READ_ID;
  state.assistantResult = () => ({ reply: '', handoff: false, print: true });
  await postWithFetch(textMessage('wamid.pr6', WA_ID, 'كيفاش نخرج الورقة باش نعطيها للي كيقطع'));
  assert.equal(state.pdfCalls.length, 1);
  assert.equal(state.loginCalls.length, 0);
  assert.equal(state.sent.length, 0, 'the document says it all');

  accountState();
  state.assistantResult = () => ({ reply: '', handoff: false, print: true });
  await postWithFetch(textMessage('wamid.pr7', WA_ID, 'كيفاش نخرج الورقة باش نعطيها للي كيقطع'));
  assert.equal(state.pdfCalls.length, 0);
  assert.equal(state.loginCalls.length, 1);

  // Its photo is being read: that plan comes with its own 📄, never an older one.
  accountState();
  state.latestId = () => PDF_READ_ID;
  state.readWait = 'running';
  state.assistantResult = () => ({ reply: '', handoff: false, print: true });
  await postWithFetch(textMessage('wamid.pr8', WA_ID, 'كيفاش نخرج الورقة باش نعطيها للي كيقطع'));
  assert.equal(state.pdfCalls.length, 0);
  assert.equal(state.loginCalls.length, 0);
});

test('the assistant recognises the ask in other words', async () => {
  accountState();
  state.assistantResult = () => ({ reply: '', handoff: false, login: true });
  await postWithFetch(textMessage('wamid.lg4', WA_ID, 'بغيت نشوف المشاريع ديالي فالتطبيق'));
  assert.equal(state.assistantCalls[0].account !== undefined, true);
  assert.equal(state.loginCalls.length, 1);
  assert.equal(state.sent.length, 0, 'the link message says it all');
});

test('the menu of a number with an account offers the account, not the demo', async () => {
  const menuIds = async (linked) => {
    resetState();
    state.accounts = true;
    state.linked = linked;
    await quietly(() => withEnv(CONFIGURED, () => POST(signedPost(messagesPayload([textMessage('wamid.lg5', WA_ID, 'Bonjour')])))));
    return state.sent[0].buttons.map((b) => b.id);
  };
  assert.deepEqual(await menuIds(() => 'user-1'), ['login', '2', '3']);
  assert.deepEqual(await menuIds(() => null), ['1', '2', '3']);
  assert.deepEqual(
    await menuIds(() => {
      throw new Error('db down');
    }),
    ['1', '2', '3'],
  );
});

test('offerLogin goes to the photo flow, the typed list and « ✅ »', async () => {
  accountState();
  state.photoOutcome = 'handled';
  await withEnv(CONFIGURED, async () => {
    await POST(signedPost(messagesPayload([imageMessage('wamid.lg6', WA_ID)])));
    await POST(signedPost(messagesPayload([textMessage('wamid.lg7', WA_ID, '180x60x2')])));
    await POST(signedPost(messagesPayload([textMessage('wamid.lg8', WA_ID, '✅ صحيح')])));
    const buttons = [{ id: 'login', title: '🔑 افتح الحساب ديالي' }];
    assert.equal(await state.photoCalls[0].offerLogin('📂 نص', buttons), true);
    assert.equal(typeof state.typedCalls[0].offerLogin, 'function');
    assert.equal(typeof state.drawingCalls[0].offerLogin, 'function');
  });
  assert.deepEqual(state.sent.at(-1).buttons, [{ id: 'login', title: '🔑 افتح الحساب ديالي' }]);
  assert.equal(state.outbound.at(-1).kind, 'login_offer');
});
