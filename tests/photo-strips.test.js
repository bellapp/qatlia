const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');
const { renderComponent, loadComponentModule } = require('./helpers/render-component');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Owner, 24/12/2026: « 19:5 » is read 195 in every read, and the model is sure of it.
// Each piece shows its own handwritten line, cut out of the photo, under its measures.

const { photoBoxes, toPhotoBox, stripArea } = loadTsModule('src/lib/vision/line-boxes.ts');
const { downscaleDataUrl, isTurnedByTag } = loadTsModule('src/lib/image-downscale.ts');
const { planInputsKey } = loadTsModule('src/lib/plan-inputs.ts');
const { OptimizeSchema } = loadTsModule('src/lib/cutting/optimize-schema.ts');
const turns = (raw) => photoBoxes(raw).map((box) => box && box.turn);

test('a frame is read as Gemini gives it, [ymin, xmin, ymax, xmax]', () => {
  assert.deepEqual(photoBoxes([[63, 155, 137, 588]]), [{ top: 63, left: 155, bottom: 137, right: 588, turn: 0 }]);
});

test('a missing or impossible frame is null and does not shift the others', () => {
  const raw = [[10, 10, 20, 90], undefined, 'x', [30, 10, 20, 90], [30, 10, 40, 1200], [30, 10, 40], [50, 10, 60, 90]];
  assert.deepEqual(photoBoxes(raw).map((box) => box && box.top), [10, null, null, null, null, null, 50]);
  assert.deepEqual(photoBoxes([]), []);
});

test('an upright sheet in two columns, read across or down, is not turned', () => {
  // fiche 08: two columns side by side, the page a little skewed.
  assert.deepEqual(turns([[63, 155, 137, 588], [51, 642, 98, 934], [140, 161, 203, 567], [121, 634, 166, 937], [226, 156, 277, 553]]), [0, 0, 0, 0, 0]);
  assert.deepEqual(turns([[500, 50, 540, 300], [100, 500, 140, 800]]), [0, 0], 'one line in each column');
});

test('a sheet photographed sideways: the order of the lines tells which way to turn it back', () => {
  // The writing goes up the photo, the next line is to the right (fiche 01).
  assert.deepEqual(turns([[630, 290, 880, 340], [640, 335, 865, 370], [630, 370, 870, 410]]), [90, 90, 90]);
  // The writing goes down the photo, the next line is to the left (fiche 13).
  assert.deepEqual(turns([[75, 710, 580, 760], [55, 617, 865, 693], [50, 549, 785, 608]]), [270, 270, 270]);
});

test('an upside down sheet is turned round', () => {
  assert.deepEqual(turns([[800, 100, 850, 700], [700, 100, 750, 700], [600, 100, 650, 700]]), [180, 180, 180]);
});

test('the strip keeps room around the frame and stays inside the photo', () => {
  const photo = { width: 1200, height: 1600 };
  assert.deepEqual(stripArea({ top: 400, left: 400, bottom: 450, right: 600, turn: 0 }, photo), { x: 460, y: 620, width: 280, height: 120 });
  assert.deepEqual(stripArea({ top: 0, left: 0, bottom: 1000, right: 1000, turn: 0 }, photo), { x: 0, y: 0, width: 1200, height: 1600 });
});

test('a frame from the network or a saved project is checked again', () => {
  const box = { top: 1, left: 2, bottom: 3, right: 4, turn: 90 };
  assert.deepEqual(toPhotoBox({ ...box, extra: 1 }), box);
  for (const bad of [null, undefined, 'x', {}, { ...box, turn: 45 }, { ...box, top: 5 }, { ...box, right: '4' }]) assert.equal(toPhotoBox(bad), undefined);
});

test('the frame changes neither the plan nor what makes it outdated', () => {
  const piece = { id: 'a', name: 'A', height: 60, width: 40, quantity: 2 };
  const withBox = { ...piece, scanIndex: 1, photoBox: { top: 1, left: 2, bottom: 3, right: 4, turn: 0 } };
  const inputs = { sheets: [{ height: 280, width: 207, kerf: 0.3 }], options: {}, cutMode: '2d' };
  assert.equal(planInputsKey({ ...inputs, pieces: [withBox] }), planInputsKey({ ...inputs, pieces: [piece] }));
  assert.equal(OptimizeSchema.safeParse({ sheet: { height: 280, width: 207 }, pieces: [withBox] }).success, true);
});

/** The start of a JPEG, with an EXIF orientation when one is given, in either byte order. */
function jpeg({ orientation, little = true, first = [] }) {
  const u16 = (n) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n) => (little ? [...u16(n), 0, 0] : [0, 0, ...u16(n)]);
  const entry = (tag, value) => [...u16(tag), ...u16(3), ...u32(1), ...u16(value), 0, 0];
  const tiff = [...Buffer.from(little ? 'II' : 'MM'), ...u16(42), ...u32(8), ...u16(2), ...entry(0x0100, 7), ...entry(0x0112, orientation), ...u32(0)];
  const exif = orientation ? [0xff, 0xe1, 0, tiff.length + 8, ...Buffer.from('Exif\0\0'), ...tiff] : [];
  return `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, ...first, ...exif, 0xff, 0xda, 0, 2, 1, 2, 3]).toString('base64')}`;
}

test('a small photo turned by its tag is drawn again before the read, any other is sent as it is', async () => {
  const jfif = [0xff, 0xe0, 0, 4, 1, 1];
  for (const little of [true, false]) {
    assert.equal(isTurnedByTag(jpeg({ orientation: 6, little })), true);
    assert.equal(isTurnedByTag(jpeg({ orientation: 8, little, first: jfif })), true);
    assert.equal(isTurnedByTag(jpeg({ orientation: 1, little })), false);
  }
  assert.equal(isTurnedByTag(jpeg({})), false);
  for (const bad of ['', 'data:image/jpeg;base64,', 'data:image/jpeg;base64,/9j/', 'data:image/jpeg;base64,***']) assert.equal(isTurnedByTag(bad), false);

  const before = { Image: globalThis.Image, document: globalThis.document };
  globalThis.Image = class { width = 900; height = 1200; set src(_) { queueMicrotask(() => this.onload()); } };
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'drawn again' }) };
  try {
    assert.equal(await downscaleDataUrl(jpeg({ orientation: 6 }), 1600, 0.8), 'drawn again');
    assert.equal(await downscaleDataUrl(jpeg({ orientation: 1 }), 1600, 0.8), jpeg({ orientation: 1 }));
  } finally {
    Object.assign(globalThis, before);
  }
});

const PIECES = [
  { id: 'a', name: 'A', height: 195, width: 120.5, quantity: 2, scanIndex: 1, photoBox: { top: 1, left: 2, bottom: 3, right: 4, turn: 0 } },
  { id: 'b', name: 'B', height: 50, width: 40, quantity: 1 },
];
const PROPS = { pieces: PIECES, onUpdatePieces: () => {}, defaultMaterial: 'mdf', displayUnit: 'cm' };

for (const locale of ['fr', 'en', 'ar']) {
  test(`${locale}: a piece with its strip shows it, a piece added by hand does not`, () => {
    const { PiecesManager } = loadComponentModule('src/components/PiecesManager.tsx', locale, {
      './usePhotoStrips': { usePhotoStrips: () => (piece) => (piece.photoBox ? 'data:image/jpeg;base64,AAAA' : null) },
    });
    const html = renderToStaticMarkup(React.createElement(PiecesManager, PROPS));
    assert.equal(html.match(/data-testid="piece-photo-strip"/g).length, 1);
    assert.match(html, /data-testid="photo-strips-toggle"/);
    assert.doesNotMatch(html, /pieces\.photoStrips/, 'every text is translated');
  });
}

test('without a photo in memory the list is as before', () => {
  const html = renderComponent('src/components/PiecesManager.tsx', 'PiecesManager', PROPS);
  assert.doesNotMatch(html, /piece-photo-strip|photo-strips/);
  assert.match(html, /max-h-\[340px\]/);
});

test('the site asks for the frames and the atelier gives its photos to the list', () => {
  const read = (rel) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
  assert.match(read('src/app/api/vision/route.ts'), /lineBoxes: true/);
  const atelier = read('src/app/(site)/atelier/page.tsx');
  assert.match(atelier, /photos=\{scanSheets\.map\(\(sheet\) => sheet\.image \?\? null\)\}/);
  assert.match(atelier, /photoBox \? \{ photoBox \} : \{\}/);
});
