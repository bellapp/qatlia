const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadTsModule } = require('./helpers/load-ts-module');

// A photo picked in the atelier, made ready to be read. 29/12/2026: photos
// chosen in the Android app were refused (400) because the phone keeps them in
// HEIC, which Chrome cannot open and the reading does not take.

const { photoFormat, photoForScan } = loadTsModule('src/lib/photo-file.ts');

const dataUrl = (mime, bytes) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
const ftyp = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from(`ftyp${brand}`), Buffer.alloc(400, 7)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(400, 7)]);
const WEBP = Buffer.concat([Buffer.from('RIFF1234WEBPVP8 '), Buffer.alloc(400, 7)]);
const PDF = Buffer.from(`%PDF-1.7 ${'x'.repeat(400)}`);
const SMALL = 'data:image/jpeg;base64,c21hbGw=';

test('the format is read from the file itself, not from the name the phone gives it', () => {
  assert.equal(photoFormat(dataUrl('image/jpeg', JPEG)), 'jpeg');
  assert.equal(photoFormat(dataUrl('application/octet-stream', PNG)), 'png');
  assert.equal(photoFormat(dataUrl('image/webp', WEBP)), 'webp');
  for (const brand of ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']) assert.equal(photoFormat(dataUrl('image/jpeg', ftyp(brand))), 'heic', brand);
  assert.equal(photoFormat(dataUrl('image/avif', ftyp('avif'))), 'other');
  assert.equal(photoFormat(dataUrl('application/pdf', PDF)), 'pdf');
  for (const broken of ['', 'data:', 'data:,', 'data:image/jpeg;base64,', 'data:image/jpeg;base64,%%%']) assert.equal(photoFormat(broken), 'other', broken);
});

/** A browser that opens only the images of `opens`; `heic`: what the converter gives, or an error. */
function browser({ opens = [], heic } = {}) {
  const calls = { shrunk: [], converted: 0 };
  return {
    calls,
    deps: {
      read: async (blob) => blob.url,
      shrink: async (url) => { calls.shrunk.push(url); return opens.includes(url) ? SMALL : null; },
      heicToJpeg: async () => {
        calls.converted += 1;
        if (!heic || heic instanceof Error) throw heic ?? new Error('not a HEIC');
        return { url: heic };
      },
    },
  };
}

test('a photo the browser opens is made smaller, and nothing else is loaded', async () => {
  const url = dataUrl('image/jpeg', JPEG);
  const { deps, calls } = browser({ opens: [url] });
  assert.equal(await photoForScan({ url }, deps), SMALL);
  assert.equal(calls.converted, 0);
});

test('an iPhone opens its own HEIC: no conversion', async () => {
  const url = dataUrl('image/heic', ftyp('heic'));
  const { deps, calls } = browser({ opens: [url] });
  assert.equal(await photoForScan({ url }, deps), SMALL);
  assert.equal(calls.converted, 0);
});

test('a HEIC the browser cannot open is converted, then made smaller, whatever its declared type', async () => {
  const jpeg = dataUrl('image/jpeg', JPEG);
  for (const mime of ['image/heic', 'image/heif', 'application/octet-stream', 'image/jpeg']) {
    const { deps, calls } = browser({ opens: [jpeg], heic: jpeg });
    assert.equal(await photoForScan({ url: dataUrl(mime, ftyp('heic')) }, deps), SMALL, mime);
    assert.equal(calls.converted, 1);
  }
});

test('a JPG, PNG or WebP that could not be made smaller goes whole, under its real type', async () => {
  for (const [bytes, mime] of [[JPEG, 'image/jpeg'], [PNG, 'image/png'], [WEBP, 'image/webp']]) {
    const { deps } = browser();
    assert.equal(await photoForScan({ url: dataUrl('application/octet-stream', bytes) }, deps), dataUrl(mime, bytes));
  }
});

test('a picture the canvas gave back empty is not sent as a photo', async () => {
  const url = dataUrl('image/jpeg', JPEG);
  const { deps } = browser();
  assert.equal(await photoForScan({ url }, { ...deps, shrink: async () => 'data:,' }), url);
});

test('what cannot be read is sent as its first bytes only: the server refuses it and notes what it was', async () => {
  const cases = [
    [ftyp('heic'), 'image/jpeg', 'image/heic', new Error('damaged')],
    [PDF, 'application/pdf', 'application/pdf'],
    [ftyp('avif'), 'image/avif', 'image/avif'],
    [Buffer.alloc(400, 1), '', 'application/octet-stream'],
  ];
  for (const [bytes, declared, sentAs, heic] of cases) {
    const { deps } = browser({ heic });
    const sent = await photoForScan({ url: dataUrl(declared, bytes) }, deps);
    assert.ok(sent.startsWith(`data:${sentAs};base64,`), `${sentAs}: ${sent.slice(0, 40)}`);
    assert.ok(sent.length < 120, 'never the megabytes of the file');
  }
});

test('the atelier prepares every picked photo so, and loads the converter only when it is called', () => {
  const page = fs.readFileSync(path.join(__dirname, '..', 'src/app/(site)/atelier/page.tsx'), 'utf8');
  const upload = page.slice(page.indexOf('const handleImageUpload = async'), page.indexOf('const runScan = async'));
  assert.match(upload, /const scanImage = await photoForScan\(file, photoTools\);\s*(\/\/[^\n]*\n\s*)*const outcome = await runScan\(scanImage/);
  assert.match(page, /await import\('heic-to'\)/);
  assert.doesNotMatch(page, /^import .*'heic-to'/m);
});
