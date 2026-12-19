const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// cc (11/12/2026) got his plan (81 pieces), then asked twice how much edge
// banding it takes (« معطيتتيش شحال من ميترو ديال شو »). The plan card now
// says it, right under the counts, when the sheet marks any edge.

const { summarizeCutList, listSummary, photoResultText, photoResultCaption, photoResultCard, bigListText } =
  loadTsModule('src/lib/whatsapp/photo-summary.ts');

const LINK = 'https://qatlia.ma/w/k7m2qx9dab';
const piece = (height, width, quantity = 1, edges) => ({ name: '', height, width, quantity, ...(edges ? { edges } : {}) });

// 2 × (50 + 100) = 300 cm, then 5 × (41.8 + 41.8) = 418 cm: 7.18 m in all.
const EDGED = [
  piece(100, 50, 2, { top: true, left: true }),
  piece(41.8, 38, 5, { left: true, right: true }),
  piece(30, 30, 5),
];
const PLAIN = [piece(100, 50, 2), piece(30, 30, 5)];

const AR_LINE = '📏 الحافة: ⁦7,2⁩ متر';
const FR_LINE = '📏 Chant : 7,2 m';

test('the summary holds the edge banding of the sheet in metres, quantities counted', () => {
  assert.equal(summarizeCutList(EDGED, null).edgeMeters, 7.18);
  assert.equal(listSummary(EDGED, null).edgeMeters, 7.18);
});

test('no edge on the sheet: no edge total in the summary', () => {
  assert.equal('edgeMeters' in summarizeCutList(PLAIN, null), false);
  assert.equal('edgeMeters' in listSummary(PLAIN, null), false);
});

test('the edge line comes right after the counts, in the card, the caption and the text', () => {
  const summary = summarizeCutList(EDGED, null);
  const bodies = {
    ar: [photoResultCard('ar', summary, LINK).body, photoResultCaption('ar', summary, LINK), photoResultText('ar', summary, EDGED, LINK)],
    fr: [photoResultCard('fr', summary, LINK).body, photoResultCaption('fr', summary, LINK), photoResultText('fr', summary, EDGED, LINK)],
  };
  for (const body of bodies.ar) assert.equal(body.split('\n')[1], AR_LINE);
  for (const body of bodies.fr) assert.equal(body.split('\n')[1], FR_LINE);
});

test('a list too long to plan here says its edge total too', () => {
  const summary = listSummary(EDGED, null);
  assert.equal(bigListText('ar', summary, LINK).split('\n')[1], AR_LINE);
  assert.equal(bigListText('fr', summary, LINK).split('\n')[1], FR_LINE);
});

// compteabdessadek, 18/12/2026: « ما فهمتش شنو هي ورشة ». The site is « الموقع ».
test('a list too long to plan here sends to « الموقع », never « الورشة »', () => {
  const text = bigListText('ar', listSummary(EDGED, null), LINK);
  assert.doesNotMatch(text, /الورشة/);
  assert.match(text, /فالموقع/);
});

test('no edge on the sheet: no edge line, never « 0 m »', () => {
  const summary = summarizeCutList(PLAIN, null);
  const big = listSummary(PLAIN, null);
  for (const lang of ['ar', 'fr']) {
    for (const body of [
      photoResultCard(lang, summary, LINK).body,
      photoResultCaption(lang, summary, LINK),
      photoResultText(lang, summary, PLAIN, LINK),
      bigListText(lang, big, LINK),
    ]) {
      assert.doesNotMatch(body, /الحافة|Chant/, lang);
    }
  }
  // A total that rounds to nothing is no total either.
  const tiny = { ...summary, edgeMeters: 0.03 };
  assert.doesNotMatch(photoResultCard('fr', tiny, LINK).body, /Chant/);
});

test('the card stays within WhatsApp limits with every line at once', () => {
  const worst = {
    pieceCount: 900,
    lineCount: 450,
    sheetsUsed: 99,
    wastePercent: 10,
    sheet: { height: 280, width: 207 },
    unplaced: 600,
    fitted: true,
    reusableM2: 57.96,
    edgeMeters: 12345.67,
  };
  for (const lang of ['ar', 'fr']) {
    const card = photoResultCard(lang, worst, LINK);
    assert.match(card.body, lang === 'ar' ? /📏 الحافة: ⁦12345,7⁩ متر/ : /📏 Chant : 12345,7 m/);
    assert.match(card.body, /📏 .*(بالميليمتر|millimètres)/);
    assert.ok(card.body.length <= 1024, `${lang} card body: ${card.body.length}`);
    assert.ok(photoResultCaption(lang, worst, LINK).length <= 1024, `${lang} caption`);
  }
});
