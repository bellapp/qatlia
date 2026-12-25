const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// N, 28/11/2026: the read of his sheet ran out of time inside the webhook's
// 60 s and he was asked to send the same photo again. The read now starts
// again in a request of its own (src/lib/whatsapp/photo-retry.ts), signed
// with the app secret so nobody else can make the bot read and answer.

const { PHOTO_RETRY_PATH, RETRY_HEADER, RETRY_MAX_AGE_MS, signRetry, readRetryJob, startPhotoRetry } =
  loadTsModule('src/lib/whatsapp/photo-retry.ts');

const SECRET = 'wa_app_secret_9f3k';
const NOW = Date.parse('2026-11-28T18:50:13Z');
const JOB = { waId: '212614119121', wamid: 'wamid.N1', mediaId: 'media-1', lang: 'ar', at: NOW };

test('a job signed with the secret is read back', () => {
  const body = JSON.stringify(JOB);
  assert.deepEqual(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW + 1000), JOB);
});

test('a wrong signature, a changed body or no signature: refused', () => {
  const body = JSON.stringify(JOB);
  assert.equal(readRetryJob(body, signRetry(body, 'other'), SECRET, NOW), null);
  assert.equal(readRetryJob(body.replace('media-1', 'media-2'), signRetry(body, SECRET), SECRET, NOW), null);
  assert.equal(readRetryJob(body, null, SECRET, NOW), null);
  assert.equal(readRetryJob(body, '', SECRET, NOW), null);
});

test('an old job is refused: a captured request cannot be replayed later', () => {
  const body = JSON.stringify(JOB);
  assert.equal(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW + RETRY_MAX_AGE_MS + 1), null);
  assert.ok(RETRY_MAX_AGE_MS <= 5 * 60 * 1000);
});

// abdellah, 08/12/2026: a second photo came during the first read, the read
// started again, and the plan never said the other photo was not read. The
// job carries when the photo came, so the read again finds the photos sent with it.
test('the photo time rides with the job; a missing or odd one is left out, never refused', () => {
  const withPhoto = { ...JOB, photoAt: NOW - 45_000 };
  const body = JSON.stringify(withPhoto);
  assert.deepEqual(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW), withPhoto);
  for (const photoAt of ['x', NOW + 1000, NOW - RETRY_MAX_AGE_MS - 1]) {
    const odd = JSON.stringify({ ...JOB, photoAt });
    assert.deepEqual(readRetryJob(odd, signRetry(odd, SECRET), SECRET, NOW), JOB);
  }
});

// A photo sent soon after the plan (follow-up.ts) whose read stopped on our
// side: the slot it took rides with the job, so the read again takes no other.
test('the slot of a photo sent after the plan rides with the job; an odd one is left out, never refused', () => {
  const withSlot = { ...JOB, followUp: 2 };
  const body = JSON.stringify(withSlot);
  assert.deepEqual(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW), withSlot);
  for (const followUp of ['1', 0, -1, 1.5, 99]) {
    const odd = JSON.stringify({ ...JOB, followUp });
    assert.deepEqual(readRetryJob(odd, signRetry(odd, SECRET), SECRET, NOW), JOB);
  }
});

// One more sheet for someone in a hurry (urgent.ts).
test('the try of an urgent sheet rides with the job; an odd one is left out, never refused', () => {
  const urgent = { ...JOB, urgent: 1 };
  const body = JSON.stringify(urgent);
  assert.deepEqual(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW), urgent);
  for (const odd of ['1', 0, 1.5, 99, true]) {
    const job = JSON.stringify({ ...JOB, urgent: odd });
    assert.deepEqual(readRetryJob(job, signRetry(job, SECRET), SECRET, NOW), JOB);
  }
});

// A photo waiting for its turn (photo-queue.ts). An odd one is refused, not
// left out: it would pass for a read again, and the webhook then reads it.
test('the photos sent with a waiting one ride with the job; an odd value is refused', () => {
  for (const first of ['wamid.A1', null]) {
    const waiting = { ...JOB, photoAt: NOW - 1000, together: { first, since: NOW - 21_000 } };
    const body = JSON.stringify(waiting);
    assert.deepEqual(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW), waiting);
  }
  for (const together of [null, 'wamid.A1', { first: 3, since: NOW }, { first: null }, { first: null, since: NOW + 1 }, { first: null, since: NOW - RETRY_MAX_AGE_MS - 1 }]) {
    const odd = JSON.stringify({ ...JOB, together });
    assert.equal(readRetryJob(odd, signRetry(odd, SECRET), SECRET, NOW), null);
  }
});

// A plan waiting for an answer (comma-question.ts): an odd one would read the photo again, and charge it.
test('the plan waiting for an answer rides with the job; an odd value is refused', () => {
  const waiting = { ...JOB, held: { readId: 'read-1', code: 'abc' } };
  const body = JSON.stringify(waiting);
  assert.deepEqual(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW), waiting);
  for (const held of [null, 'read-1', {}, { readId: 'read-1' }, { readId: '', code: 'abc' }]) {
    const odd = JSON.stringify({ ...JOB, held });
    assert.equal(readRetryJob(odd, signRetry(odd, SECRET), SECRET, NOW), null);
  }
});

test('a job missing a field, or not JSON: refused', () => {
  for (const job of [{ ...JOB, mediaId: '' }, { ...JOB, lang: 'en' }, { ...JOB, waId: undefined }, { ...JOB, at: 'x' }]) {
    const body = JSON.stringify(job);
    assert.equal(readRetryJob(body, signRetry(body, SECRET), SECRET, NOW), null);
  }
  assert.equal(readRetryJob('nope', signRetry('nope', SECRET), SECRET, NOW), null);
});

function fakeFetch(respond) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return respond(init);
  };
  impl.calls = calls;
  return impl;
}

test('the read again is posted to its route, signed', async () => {
  const fetchImpl = fakeFetch(() => new Response('ok', { status: 200 }));
  assert.equal(await startPhotoRetry('https://qatlia.ma', SECRET, JOB, { fetchImpl }), true);
  const { url, init } = fetchImpl.calls[0];
  assert.equal(url, `https://qatlia.ma${PHOTO_RETRY_PATH}`);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers[RETRY_HEADER], signRetry(init.body, SECRET));
  assert.deepEqual(JSON.parse(init.body), JOB);
  assert.ok(init.signal, 'the webhook does not wait for the whole read');
});

test('no answer before the wait ends: the read is running, it counts as started', async () => {
  const timeout = Object.assign(new Error('timed out'), { name: 'TimeoutError' });
  const fetchImpl = fakeFetch(() => Promise.reject(timeout));
  assert.equal(await startPhotoRetry('https://qatlia.ma', SECRET, JOB, { fetchImpl }), true);
});

test('the route refused it or could not be reached: not started', async () => {
  assert.equal(await startPhotoRetry('https://qatlia.ma', SECRET, JOB, { fetchImpl: fakeFetch(() => new Response('no', { status: 401 })) }), false);
  const down = fakeFetch(() => Promise.reject(new TypeError('fetch failed')));
  assert.equal(await startPhotoRetry('https://qatlia.ma', SECRET, JOB, { fetchImpl: down }), false);
});
