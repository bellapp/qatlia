const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderComponent } = require('./helpers/render-component');
const { renderSheetTabs } = require('./helpers/render-sheet-tabs');
const { loadTsModule } = require('./helpers/load-ts-module');

// « Voir sur le plan » in the atelier (owner, 2026-12-04): the plan switches
// to a panel holding the piece, highlights its copies and fades the rest, the
// tabs mark the panels holding it, a find bar names it and steps through
// those panels, and a tap on the plan finds the line in the list. Exports
// never carry any of it.

const ROOT = path.resolve(__dirname, '..');
const PAGE = fs.readFileSync(path.join(ROOT, 'src/app/(site)/atelier/page.tsx'), 'utf8');
const SVG_START = PAGE.search(/<svg\s+data-testid="cut-plan-svg"/);
const SVG = PAGE.slice(SVG_START, PAGE.indexOf('</svg>', SVG_START));
const { LOCATE_LAYER_ATTR } = loadTsModule('src/lib/plan-locate.ts');

const slice = (from, to) => {
  const start = PAGE.indexOf(from);
  const end = PAGE.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return PAGE.slice(start, end);
};

// --- the find bar ------------------------------------------------------------

const findBar = (props, locale = 'fr') =>
  renderComponent('src/components/PlanFindBar.tsx', 'PlanFindBar', { onStep: () => {}, onClose: () => {}, ...props }, locale);
const text = (html, id) => {
  const match = html.match(new RegExp(`data-testid="${id}"[^>]*>([^<]*)<`));
  assert.ok(match, id);
  return match[1].replace(/&#x27;/g, "'");
};
const tagOf = (html, id) => (html.match(new RegExp(`<button[^>]*data-testid="${id}"[^>]*>`)) || [''])[0];

test('the find bar names the piece, counts its copies and says which panels hold it', () => {
  const many = findBar({ number: 7, name: 'Côté', copies: 3, sheets: [0, 1], activeIndex: 0 });
  assert.equal(text(many, 'plan-find-title'), 'Pièce 7 · Côté · 3 exemplaires');
  assert.equal(text(many, 'plan-find-where'), 'Sur les panneaux 1 et 2 · panneau 1 affiché');

  const three = findBar({ number: 2, name: 'Fond', copies: 4, sheets: [0, 2, 4], activeIndex: 2 });
  assert.equal(text(three, 'plan-find-where'), 'Sur les panneaux 1, 3 et 5 · panneau 3 affiché');

  const one = findBar({ number: 1, name: 'Fond', copies: 1, sheets: [1], activeIndex: 1 });
  assert.equal(text(one, 'plan-find-title'), 'Pièce 1 · Fond · 1 exemplaire');
  assert.equal(text(one, 'plan-find-where'), 'Sur le panneau 2');
  // Two copies on one panel: plural copies, singular panel.
  assert.equal(text(findBar({ number: 1, name: 'Fond', copies: 2, sheets: [0], activeIndex: 0 }), 'plan-find-title'), 'Pièce 1 · Fond · 2 exemplaires');

  const english = findBar({ number: 7, name: 'Side', copies: 3, sheets: [0, 1], activeIndex: 1 }, 'en');
  assert.equal(text(english, 'plan-find-title'), 'Piece 7 · Side · 3 copies');
  assert.equal(text(english, 'plan-find-where'), 'On sheets 1 and 2 · sheet 2 shown');
  const arabic = findBar({ number: 7, name: 'جنب', copies: 3, sheets: [0, 1], activeIndex: 0 }, 'ar');
  assert.match(text(arabic, 'plan-find-title'), /^القطعة 7 · جنب · 3 نسخ$/);
  assert.match(text(arabic, 'plan-find-where'), /1.*2/);
});

test('◀ ▶ are big enough, named, and dimmed when one panel holds the piece; ✕ closes', () => {
  const many = findBar({ number: 7, name: 'Côté', copies: 3, sheets: [0, 1], activeIndex: 0 });
  for (const id of ['plan-find-prev', 'plan-find-next', 'plan-find-close']) {
    assert.match(tagOf(many, id), /\bw-9 h-9\b/, `${id} is 36px`);
  }
  assert.match(tagOf(many, 'plan-find-prev'), /aria-label="Panneau précédent avec cette pièce"/);
  assert.match(tagOf(many, 'plan-find-next'), /aria-label="Panneau suivant avec cette pièce"/);
  assert.match(tagOf(many, 'plan-find-close'), /aria-label="Fermer"/);
  assert.doesNotMatch(tagOf(many, 'plan-find-prev'), /disabled=""/);
  assert.doesNotMatch(tagOf(many, 'plan-find-next'), /disabled=""/);

  const one = findBar({ number: 1, name: 'Fond', copies: 2, sheets: [1], activeIndex: 1 });
  assert.match(tagOf(one, 'plan-find-prev'), /disabled=""/);
  assert.match(tagOf(one, 'plan-find-next'), /disabled=""/);
  assert.match(tagOf(one, 'plan-find-prev'), /disabled:opacity-30/);
  assert.doesNotMatch(tagOf(one, 'plan-find-close'), /disabled=""/);
  // The arrows turn with the reading direction.
  assert.match(findBar({ number: 1, name: 'x', copies: 2, sheets: [0, 1], activeIndex: 0 }, 'ar'), /rtl:rotate-180/);
});

// --- the tabs ----------------------------------------------------------------

test('the sheet tabs show an amber dot on every panel holding the piece', () => {
  const html = renderSheetTabs({ wasteRates: [2, 3, 5, 8], activeIndex: 0, marked: [0, 2] });
  const chips = [...html.matchAll(/<button([^>]*data-sheet-tab="(\d)"[^>]*)>([\s\S]*?)<\/button>/g)];
  assert.equal(chips.length, 4);
  const marked = chips.filter((chip) => /data-testid="sheet-tab-mark"/.test(chip[3])).map((chip) => chip[2]);
  assert.deepEqual(marked, ['0', '2']);
  for (const chip of chips) {
    const label = chip[1].match(/aria-label="([^"]*)"/)[1];
    if (marked.includes(chip[2])) assert.equal(label, `Panneau ${Number(chip[2]) + 1} · contient la pièce cherchée`);
    else assert.equal(label, `Panneau ${Number(chip[2]) + 1}`);
  }
  assert.match(html, /data-testid="sheet-tab-mark" class="[^"]*\bbg-amber-500\b[^"]*\bring-2\b/);
  // Without marks, nothing changes.
  assert.doesNotMatch(renderSheetTabs({ wasteRates: [2, 3], activeIndex: 0 }), /sheet-tab-mark|data-marked/);
  // The atelier passes the panels holding the located piece.
  assert.match(slice('<SheetTabs', '/>'), /marked=\{manual \? [^}]*? : locatedSheets\}/);
});

// --- the atelier -------------------------------------------------------------

test('the atelier hands the list its locate props and keeps the located id in one state', () => {
  const tag = slice('<PiecesManager', '/>');
  assert.match(tag, /locatablePieceIds=\{locatable\}/);
  assert.match(tag, /locatedPieceId=\{located\}/);
  assert.match(tag, /onLocatePiece=\{locatePiece\}/);
  assert.match(PAGE, /const \[locatedPieceId, setLocatedPieceId\] = useState<string \| null>\(null\);/);
  assert.match(PAGE, /const locatable = useMemo\(\s*\(\) => \(manual \|\| planIsStale \|\| planIsOutdatedHandle \? new Set<string>\(\) : locatablePieceIds\(result, pieces\)\),\s*\[result, pieces, manual, planIsStale, planIsOutdatedHandle\],?\s*\);/);
});

// Review, 2026-12-04: a plan made old by an edit (or a J plan with the old
// handle side) no longer matches the list; nothing is located on it.
test('a stale or outdated plan offers « Voir sur le plan » nowhere and closes the find bar', () => {
  // Both flags are known before the locate block reads them.
  const block = PAGE.indexOf('const locatable = useMemo(');
  assert.ok(PAGE.indexOf('const planIsStale = ') < block);
  assert.ok(PAGE.indexOf('const planIsOutdatedHandle = ') < block);
  // An empty set: the rows lose the item (canLocate), the plan stops answering
  // taps, and the located id is dropped by the effect below, which closes the bar.
  assert.match(PAGE, /if \(locatedPieceId !== null && !locatable\.has\(locatedPieceId\)\) setLocatedPieceId\(null\);/);
  assert.match(PAGE.slice(PAGE.lastIndexOf('{', PAGE.indexOf('<PlanFindBar')), PAGE.indexOf('<PlanFindBar')), /^\{located !== null && \(\s*$/);
});

test('the located piece is cleared without a plan, once deleted, or when a new plan no longer places it', () => {
  // Derived first, so a stale id never renders…
  assert.match(PAGE, /const located = locatedPieceId !== null && locatable\.has\(locatedPieceId\) \? locatedPieceId : null;/);
  // …then dropped from the state.
  assert.match(PAGE, /if \(locatedPieceId !== null && !locatable\.has\(locatedPieceId\)\) setLocatedPieceId\(null\);/);
  // locatablePieceIds is empty without a plan and for a deleted line (tests/plan-locate.test.js).
  const { locatablePieceIds } = loadTsModule('src/lib/plan-locate.ts');
  const plan = { cutMode: '2d', placedPieces: [{ pieceId: 'a_0', sheetIndex: 0 }] };
  assert.equal(locatablePieceIds(null, [{ id: 'a' }]).has('a'), false, 'no plan');
  assert.equal(locatablePieceIds(plan, [{ id: 'b' }]).has('a'), false, 'line deleted');
  assert.equal(locatablePieceIds({ cutMode: '2d', placedPieces: [{ pieceId: 'b_0', sheetIndex: 0 }] }, [{ id: 'a' }, { id: 'b' }]).has('a'), false, 'new plan without it');
  // A new plan that still places it opens on a panel holding it.
  const effect = slice('// A new plan that still places the located piece', '/** From a row');
  assert.match(effect, /setActiveSheetIndex\(\(current\) => sheetToShow\(holding, current\)\)/);
  // Only a new placement moves the tabs: a price update keeps placedPieces
  // (repriceResult spreads the plan) and leaves the panel on screen alone.
  assert.match(effect, /\}, \[result\?\.placedPieces\]\);/);
  assert.match(slice('const repriceResult', '/** Reads a typed price'), /repricedPlan\(current, /);
  const placedPieces = plan.placedPieces;
  const { repricedPlan } = loadTsModule('src/lib/plan-direction.ts');
  const costingInput = { material: { sheets: [] }, edge: { segments: [] }, labor: { pricing: { mode: 'fixed', value: 0 } } };
  assert.equal(repricedPlan({ placedPieces, costingInput }, {}).placedPieces, placedPieces, 'the very same pieces');
  // ✕ closes.
  assert.match(slice('<PlanFindBar', '/>'), /onClose=\{\(\) => setLocatedPieceId\(null\)\}/);
});

test('« Voir sur le plan » shows a panel holding the piece, the plan in view below lg', () => {
  const locate = slice('const locatePiece = ', '/** A tap on a piece');
  assert.match(locate, /const holding = sheetsHolding\(result, id\);/);
  assert.match(locate, /setLocatedPieceId\(id\);/);
  assert.match(locate, /setActiveSheetIndex\(\(current\) => sheetToShow\(holding, current\)\);/);
  assert.match(locate, /if \(!window\.matchMedia\('\(min-width: 1024px\)'\)\.matches\)/);
  assert.match(locate, /planCardRef\.current\?\.scrollIntoView\(/);
  assert.match(locate, /prefers-reduced-motion: reduce/);
  assert.match(PAGE, /<div ref=\{planCardRef\} className="[^"]*\bscroll-mt-32\b/);
});

test('the find bar sits right under the plan toolbar and steps through the panels holding the piece', () => {
  const toolbar = PAGE.indexOf('data-testid="cut-plan-toolbar"');
  const bar = PAGE.indexOf('<PlanFindBar', toolbar);
  const frame = PAGE.indexOf('data-testid="cut-plan-frame"', toolbar);
  assert.ok(toolbar > 0 && toolbar < bar && bar < frame, 'toolbar, find bar, plan');
  const tag = slice('<PlanFindBar', '/>');
  assert.match(tag, /number=\{locatedIndex \+ 1\}/);
  assert.match(tag, /name=\{pieces\[locatedIndex\]\?\.name \|\| t\('pieces\.row\.fallbackName', \{ index: locatedIndex \+ 1 \}\)\}/);
  assert.match(tag, /copies=\{locatedCopies\.length\}/);
  assert.match(tag, /sheets=\{locatedSheets\}/);
  assert.match(tag, /onStep=\{\(step\) => setActiveSheetIndex\(stepSheet\(locatedSheets, activeSheetIndex, step\)\)\}/);
  assert.match(PAGE.slice(PAGE.lastIndexOf('{', bar), bar), /^\{located !== null && \(\s*$/);
});

test('a tap on a piece of the plan finds its line; a second tap clears', () => {
  assert.match(SVG, /<g key=\{`\$\{p\.sheetIndex\}_\$\{p\.pieceNumber\}`\} onClick=\{\(\) => \(manual \? [^:]*? : locateFromPlan\(p\.pieceId\)\)\}/);
  const handler = slice('const locateFromPlan = ', 'const showEdgePriceField');
  assert.match(handler, /listPieceIdOfPlaced\(\{ pieceId: placedPieceId \}, pieces\)/);
  // The decision is nextLocated (tests/plan-locate.test.js).
  assert.match(handler, /setLocatedPieceId\(\(current\) => nextLocated\(current, id, locatable\)\)/);
});

test('the highlight lives in one layer over the plan: copies framed amber, the rest faded, a pulse off under reduced motion', () => {
  assert.equal(LOCATE_LAYER_ATTR, 'data-locate-layer');
  const start = SVG.indexOf('{locatedHere.length > 0 && (');
  assert.ok(start > 0, 'the layer is drawn only while a located piece has copies on the panel shown');
  // Tabs moved to a panel without the piece: the plan is drawn as usual, nothing greyed out.
  assert.match(PAGE, /const locatedHere = locatedCopies\.filter\(\(p\) => p\.sheetIndex === activeSheetIndex\);/);
  const layer = SVG.slice(start);
  // The last thing drawn, so it covers pieces, offcuts and measures.
  assert.ok(start > SVG.lastIndexOf('data-testid="piece-svg-rect"'));
  assert.match(layer, /<g data-locate-layer="" pointerEvents="none">/);
  // A veil at 3/4 of the sheet colour, with holes over the located copies of this panel.
  assert.match(layer, /<mask id="locate-holes"/);
  assert.match(layer, /fillOpacity="0\.75" mask="url\(#locate-holes\)"/);
  assert.equal((layer.match(/locatedHere\.map\(/g) || []).length, 2, 'holes and frames over the same copies');
  // Thick amber frames, square, with a short pulse only when motion is welcome.
  assert.match(layer, /data-testid="locate-frame"/);
  assert.match(layer, /stroke="#F59E0B" strokeWidth=\{frame\}/);
  assert.match(layer, /className="motion-safe:animate-\[pulse_1s_ease-in-out_3\]"/);
  assert.doesNotMatch(layer, /\brx=/);

  // Outside the layer, the plan never reads the located piece: geometry, numbers,
  // measures, chants and the J strip are drawn exactly as before.
  const outside = SVG.slice(0, start).replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(outside, /\blocated\b|locatedCopies|locatedHere|locatedSheets|locatedPieceId/);
});

test('the PNG export removes the highlight from its clone before serializing it', () => {
  const png = slice('const handleDownloadPng', 'const handleDownloadDxf');
  const clone = png.indexOf('svg.cloneNode(true)');
  const strip = png.indexOf('stripLocateLayer(clone)');
  const serialize = png.indexOf('serializeToString(clone)');
  assert.ok(clone > 0 && clone < strip && strip < serialize, 'clone, strip, then serialize');
  // stripLocateLayer removes exactly the layer the plan draws (tests/plan-locate.test.js).
  assert.match(fs.readFileSync(path.join(ROOT, 'src/lib/plan-locate.ts'), 'utf8'), /querySelectorAll\(`\[\$\{LOCATE_LAYER_ATTR\}\]`\)\.forEach\(\(node\) => node\.remove\(\)\)/);
});

test('the PDF and DXF exports rebuild the plan from its data, never from the screen', () => {
  const dxf = slice('const handleDownloadDxf', 'const handleDownloadPdf');
  assert.match(dxf, /placedPieces: result\.placedPieces/);
  const pdf = slice('const handleDownloadPdf', 'const currentSheet =');
  assert.match(pdf, /buildPdfPayload\(/);
  for (const [name, body] of [['dxf', dxf], ['pdf', pdf]]) {
    assert.doesNotMatch(body, /querySelector|cut-plan-svg|located/, name);
  }
  const route = fs.readFileSync(path.join(ROOT, 'src/lib/exports/cut-plan-pdf.ts'), 'utf8');
  assert.doesNotMatch(route, /locate/i);
});
