# Quantité panneaux Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the artisan list several stock panel sizes with their quantities (« Quantité panneaux »), the stock being a hard limit, on plain and J panels, and retire the half-panel checkbox from the atelier.

**Architecture:** A pure module `src/lib/cutting/stock-rows.ts` holds the stock rows, their J handle count, their price and the assembly of the `sheets` sent to the engine. The engine gains an opt-in `stockLimits` mode (sent by the atelier only when a limit exists) with its own search for plain panels and for J panels; without it every plan is unchanged. The atelier keeps the rows apart from `sheets[0]`, saves them apart, and every screen/export reads each plan sheet's own size.

**Tech Stack:** Next.js 14, TypeScript, zod, jsPDF; tests with `node --test` and `tests/helpers/load-ts-module.js`.

**Spec:** `docs/superpowers/specs/2026-12-08-quantite-panneaux-design.md` — read it first; it is the authority.

## Global Constraints

- Production is live (qatlia.ma). PR to `main` only, never stacked. Full `npm run test:node` before the PR; the 12 failures on `main` (blog, « money saved », Stripe client, six i18n, three xlsx) are the baseline — compare messages, not counts.
- A plan with **one panel and no quantity** (no row, empty quantity) must be **byte-identical** to today's, and its `planInputsKey` unchanged. `stockLimits` is sent only when a limit exists.
- Without `options.stockLimits`, the engine behaves exactly as today (repeat-last-sheet included). No existing optimizer test may change because of the new mode.
- Rows: at most `MAX_STOCK_ROWS = 20`; quantity an integer 1–100 (`MAX_SHEETS` in `optimize-schema.ts`); rows have no empty quantity. Main panel quantity: empty (unlimited) or integer 1–100.
- Row price = main panel price × row area / main panel area, where main panel price = its typed `pricePerSheet`, else its catalog price (`sheetPricing`). Rounded with `roundCurrency`.
- J row handles, read against the profiles (they run along the typed **height**): row `width` equal to main `width` (±0.05 cm) → `'both'`; smaller → `'left'`; larger → refused (`null`).
- Rows inherit from the main panel: material, color, label, kerf, margin, grainDirection, hasGrain, grainOrientation, hasHandleProfile, handleProfileWidth.
- Plan sheet order: main panel sheets first, then each row's sheets in list order; pieces renumbered 1..n in that order.
- Unplaced for lack of stock: new code `no_stock_left`, shown with the existing key `atelier.unplaced.noStock`.
- The half-panel box is gone from the atelier; the engine keeps `halfLastPanel` (API, old plans).
- Never show a credit cost. Back office excluded. WhatsApp bot untouched.
- Copy (fr / en / ar darija, simple words): see Task 5.
- Shell: never `cd <dir> && …`; edit files with Edit/Write only; `git diff --stat` before each commit (line endings). Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Main panel width changed after J rows were typed** (a row becomes wider than the panel): the row is shown flagged and is not sent; the run never fails. → Task 1 test `stockForRun drops a J row wider than the panel`.
2. **Quantity typed then cleared** on the main panel: back to the unlimited path, same key as before the feature. → Task 4 test `clearing the quantity gives back the key of today`.
3. **Old project with the half box ticked and `quantity: 1`** reopened: no quantity, no half option, the saved plan still shown. → Task 1 test `restoreStock reads an old project as unlimited` and Task 5 restore test.
4. **A piece larger than every stock entry** in limited mode: `oversize`, never `no_stock_left`. → Task 2 test.
5. **« Séparer les matériaux » with a piece of another material** in limited mode: `no_matching_stock`, the rest placed. → Task 2 test.

---

### Task 1: Stock rows module

**Files:**
- Create: `src/lib/cutting/stock-rows.ts`
- Test: `tests/stock-rows.test.js`

**Interfaces:**
- Produces:
  - `export interface StockRow { id: string; width: number; height: number; quantity: number }` (canonical cm; `height` = Longueur, `width` = Largeur, same as `Sheet`)
  - `export const MAX_STOCK_ROWS = 20`
  - `export type RowHandles = 'both' | 'left'`
  - `export function rowHandleProfiles(main: { width: number }, row: { width: number }): RowHandles | null`
  - `export function stockRowPrice(mainPrice: number, main: { width: number; height: number }, row: { width: number; height: number }): number`
  - `export function stockForRun(main: Sheet, rows: readonly StockRow[], cutMode: '2d' | '1d'): { sheets: Sheet[]; stockLimits: boolean; droppedRowIds: string[] }`
  - `export function restoreStock(saved: { sheet?: Sheet; sheets?: Sheet[]; stockRows?: unknown; options?: { stockLimits?: boolean } }): { main: Sheet | null; rows: StockRow[] }`
- New optional `Sheet` fields used here (added to the type in Task 2, declare them there first if you run Task 1 alone): `stockRow?: boolean`, `handleProfiles?: 'both' | 'left'`.

- [ ] **Step 1: Write the failing tests** in `tests/stock-rows.test.js` (load with `loadTsModule('src/lib/cutting/stock-rows.ts')`):

```js
test('rowHandleProfiles: same width keeps both handles, narrower one, wider none', () => {
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 208 }), 'both');
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 208.04 }), 'both');
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 104 }), 'left');
  assert.equal(rowHandleProfiles({ width: 208 }, { width: 209 }), null);
});
test('stockRowPrice: the main price by area', () => {
  assert.equal(stockRowPrice(800, { width: 208, height: 278 }, { width: 75, height: 278 }), 288.46); // 800*75/208
  assert.equal(stockRowPrice(800, { width: 208, height: 278 }, { width: 208, height: 278 }), 800);
});
test('stockForRun: one panel, no quantity, no row → today: no limit', () => {
  const r = stockForRun(MAIN_NO_QTY, [], '2d');
  assert.equal(r.stockLimits, false);
  assert.deepEqual(r.sheets, [MAIN_NO_QTY]);
});
test('stockForRun: a typed quantity or a row turns limits on; rows inherit the panel', () => {
  const r = stockForRun(MAIN_NO_QTY, [{ id: 'r1', width: 75, height: 278, quantity: 2 }], '2d');
  assert.equal(r.stockLimits, true);
  assert.equal(r.sheets.length, 2);
  assert.equal(r.sheets[0].quantity, undefined);
  assert.deepEqual(pick(r.sheets[1]), { id: 'r1', width: 75, height: 278, quantity: 2, stockRow: true,
    material: MAIN_NO_QTY.material, color: MAIN_NO_QTY.color, kerf: MAIN_NO_QTY.kerf, margin: MAIN_NO_QTY.margin, hasGrain: MAIN_NO_QTY.hasGrain, grainOrientation: MAIN_NO_QTY.grainOrientation });
  assert.equal(r.sheets[1].pricePerSheet, undefined, 'the engine prices rows from the main panel');
  assert.equal(stockForRun({ ...MAIN_NO_QTY, quantity: 3 }, [], '2d').stockLimits, true);
});
test('stockForRun: J rows carry their handles', () => {
  const j = { ...MAIN_NO_QTY, hasHandleProfile: true, handleProfileWidth: 3 };
  const r = stockForRun(j, [{ id: 'a', width: 208, height: 139, quantity: 1 }, { id: 'b', width: 104, height: 278, quantity: 1 }], '2d');
  assert.deepEqual(r.sheets.slice(1).map((s) => [s.hasHandleProfile, s.handleProfileWidth, s.handleProfiles]), [[true, 3, 'both'], [true, 3, 'left']]);
});
test('stockForRun drops a J row wider than the panel', () => {
  const j = { ...MAIN_NO_QTY, hasHandleProfile: true };
  const r = stockForRun(j, [{ id: 'w', width: 250, height: 100, quantity: 1 }], '2d');
  assert.deepEqual(r.droppedRowIds, ['w']);
  assert.equal(r.sheets.length, 1);
  assert.equal(r.stockLimits, false);
});
test('stockForRun: 1D sends the main panel only, unlimited', () => {
  const r = stockForRun({ ...MAIN_NO_QTY, quantity: 3 }, [{ id: 'r', width: 75, height: 278, quantity: 1 }], '1d');
  assert.deepEqual(r, { sheets: [MAIN_NO_QTY], stockLimits: false, droppedRowIds: [] });
});
test('restoreStock reads an old project as unlimited', () => {
  const r = restoreStock({ sheets: [{ ...MAIN_NO_QTY, quantity: 1 }], options: {} });
  assert.equal(r.main.quantity, undefined);
  assert.deepEqual(r.rows, []);
});
test('restoreStock keeps a limit and the rows of a new project, main first', () => {
  const r = restoreStock({ sheets: [{ ...MAIN_NO_QTY, quantity: 3 }, { ...MAIN_NO_QTY, id: 'r1', width: 75, quantity: 1, stockRow: true }],
    stockRows: [{ id: 'r1', width: 75, height: 278, quantity: 1 }], options: { stockLimits: true } });
  assert.equal(r.main.quantity, 3);
  assert.equal(r.main.stockRow, undefined);
  assert.deepEqual(r.rows, [{ id: 'r1', width: 75, height: 278, quantity: 1 }]);
});
test('restoreStock drops malformed rows and keeps 20 at most', () => {
  const rows = [{ id: 'x', width: -1, height: 10, quantity: 1 }, { id: 'y', width: 10, height: 10, quantity: 0 }, { id: 'z', width: 10, height: 10, quantity: 2.5 }, 'nope',
    ...Array.from({ length: 25 }, (_, i) => ({ id: `ok${i}`, width: 10, height: 10, quantity: 1 }))];
  assert.equal(restoreStock({ sheets: [MAIN_NO_QTY], stockRows: rows, options: { stockLimits: true } }).rows.length, 20);
});
```

(Define `MAIN_NO_QTY` as a 278 × 208 MDF sheet with kerf 0.4, margin 0, a colour, `hasGrain: true, grainOrientation: 'vertical'`; `pick` keeps the listed keys.)

- [ ] **Step 2: Run** `node --test tests/stock-rows.test.js` — expected FAIL (module missing).
- [ ] **Step 3: Implement** `src/lib/cutting/stock-rows.ts` (pure; imports types only from `binpacking`, `roundCurrency` from `@/lib/costing`). `stockForRun`: 1D → main without `quantity`, no limit. Otherwise keep rows whose `rowHandleProfiles` is not null when the main is J (others → `droppedRowIds`); `stockLimits = main.quantity != null || keptRows.length > 0`; no limit → `[main without quantity]`; limit → `[main, ...rows]`, rows inheriting the fields listed in Global Constraints, `stockRow: true`, J rows `handleProfiles`, never `pricePerSheet`. `restoreStock`: main = first of `sheets` (else `sheet`) without `stockRow`; strip `quantity` unless `options.stockLimits === true`; rows only from `stockRows`, validated (finite positive sizes, integer quantity 1–100, string id), first 20.
- [ ] **Step 4: Run** the test — PASS.
- [ ] **Step 5: Commit** `feat(stock): lignes de stock, poignées déduites, prix à la surface, assemblage du calcul`.

---

### Task 2: Engine — limited stock on plain panels

**Files:**
- Modify: `src/lib/cutting/binpacking.ts` (types `Sheet`, `SheetResult`, `UnplacedReasonCode`, `UNPLACED_REASON_TEXT`, `OptimizationOptions`, `PlanSearchControls`, `simulatePlanForStrategy`, `optimizeCutting2D`, cost lines ~2766-2779)
- Modify: `src/lib/costing.ts` (`SheetCostLine`)
- Modify: `src/lib/cutting/optimize-schema.ts`
- Test: `tests/optimizer-stock-limits.test.js`

**Interfaces:**
- Consumes: `stockRowPrice` (Task 1).
- Produces:
  - `Sheet.stockRow?: boolean`, `Sheet.handleProfiles?: 'both' | 'left'`
  - `SheetResult.stockIndex?: number` (position in the `sheets` given), `SheetResult.stockRow?: boolean`, `SheetResult.handleProfiles?: 'both' | 'left'` — set only in limited mode
  - `SheetCostLine.stockRow?: boolean` (present only when true)
  - `OptimizationOptions.stockLimits?: boolean`
  - `UnplacedReasonCode` gains `'no_stock_left'`; `UNPLACED_REASON_TEXT.no_stock_left = 'Pas assez de panneaux en stock'`
  - Schema: `SheetSchema` accepts `stockRow: z.boolean().optional()`, `handleProfiles: z.enum(['both','left']).optional()`; options accept `stockLimits: z.boolean().optional()`.

- [ ] **Step 1: Write the failing tests** (`tests/optimizer-stock-limits.test.js`, `optimizeCutting2D` from `binpacking.ts`; MAIN = 278 × 208 MDF, kerf 0.4, margin 0, `pricePerSheet: 800`):

```js
test('without stockLimits nothing changes: a quantity-1 panel still repeats', () => {
  const r = optimizeCutting2D(manyPieces(3), [{ ...MAIN, quantity: 1 }], {});
  assert.ok(r.sheetsUsed > 1);
});
test('a limited main panel: what does not fit is unplaced, no_stock_left', () => {
  const r = optimizeCutting2D(manyPieces(3), [{ ...MAIN, quantity: 1 }], { stockLimits: true });
  assert.equal(r.sheetsUsed, 1);
  assert.ok(r.unplacedPieces.length > 0);
  assert.ok(r.unplacedPieces.every((u) => u.unplacedReasonCode === 'no_stock_left'));
});
test('a row that holds the job is used before a new panel', () => {
  const pieces = [{ id: 'p', name: 'P', height: 200, width: 70, quantity: 1 }];
  const r = optimizeCutting2D(pieces, [MAIN, { ...MAIN, id: 'r1', width: 75, height: 278, quantity: 1, stockRow: true, pricePerSheet: undefined }], { stockLimits: true });
  assert.equal(r.sheetsUsed, 1);
  assert.deepEqual([r.sheets[0].width, r.sheets[0].height, r.sheets[0].stockRow, r.sheets[0].stockIndex], [75, 278, true, 1]);
});
test('a row too small for every piece is skipped, not the end of the plan', () => {
  const pieces = [{ id: 'p', name: 'P', height: 100, width: 100, quantity: 2 }];
  const r = optimizeCutting2D(pieces, [{ ...MAIN, quantity: 1 }, { ...MAIN, id: 'tiny', width: 20, height: 20, quantity: 1, stockRow: true }], { stockLimits: true });
  assert.equal(r.unplacedPieces.length, 0);
});
test('rows are priced from the main panel by area', () => {
  const pieces = [{ id: 'p', name: 'P', height: 200, width: 70, quantity: 1 }];
  const r = optimizeCutting2D(pieces, [MAIN, { ...MAIN, id: 'r1', width: 75, height: 278, quantity: 1, stockRow: true }], { stockLimits: true });
  const line = r.costingInput.material.sheets[0];
  assert.deepEqual([line.pricing, line.stockRow, line.widthCm], [{ mode: 'per_sheet', value: 288.46 }, true, 75]);
});
test('plan order: main sheets first, then rows in list order, pieces numbered 1..n', () => {
  const r = optimizeCutting2D(mixedJob(), [MAIN, ROW_A, ROW_B], { stockLimits: true });
  const order = r.sheets.map((s) => s.stockIndex);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.deepEqual(r.placedPieces.map((p) => p.pieceNumber), r.placedPieces.map((_, i) => i + 1));
  assert.deepEqual(r.sheets.map((s) => s.index), r.sheets.map((_, i) => i));
});
test('quantities are never exceeded', () => {
  const r = optimizeCutting2D(manyPieces(6), [{ ...MAIN, quantity: 2 }, { ...ROW_A, quantity: 1 }], { stockLimits: true });
  assert.ok(r.sheets.filter((s) => s.stockIndex === 0).length <= 2);
  assert.ok(r.sheets.filter((s) => s.stockIndex === 1).length <= 1);
});
test('a piece larger than every stock entry is oversize, not no_stock_left', () => {
  const r = optimizeCutting2D([{ id: 'big', name: 'B', height: 300, width: 250, quantity: 1 }], [{ ...MAIN, quantity: 1 }, ROW_A], { stockLimits: true });
  assert.equal(r.unplacedPieces[0].unplacedReasonCode, 'oversize');
});
test('materials kept apart: another material finds no panel, the rest is placed', () => {
  const pieces = [{ id: 'a', name: 'A', height: 50, width: 50, quantity: 1, material: 'mdf' }, { id: 'v', name: 'V', height: 50, width: 50, quantity: 1, material: 'verre' }];
  const r = optimizeCutting2D(pieces, [{ ...MAIN, quantity: 1 }, ROW_A], { stockLimits: true, considerMaterial: true });
  assert.deepEqual(r.unplacedPieces.map((u) => u.unplacedReasonCode), ['no_matching_stock']);
});
test('singleSheetOnly with limits: one sheet in all, the entry that places the most', () => {
  const pieces = [{ id: 'p', name: 'P', height: 100, width: 100, quantity: 4 }];
  const r = optimizeCutting2D(pieces, [MAIN, { ...MAIN, id: 'r', width: 110, height: 110, quantity: 1, stockRow: true }], { stockLimits: true, singleSheetOnly: true });
  assert.equal(r.sheetsUsed, 1);
  assert.equal(r.sheets[0].stockIndex, 0);
  assert.equal(r.unplacedPieces.length, 0);
});
test('the half option is ignored in limited mode', () => {
  const r = optimizeCutting2D(manyPieces(3), [{ ...MAIN, quantity: 5 }], { stockLimits: true, halfLastPanel: 'vertical' });
  assert.equal(r.halfPanel, undefined);
});
test('deterministic, and within time on a big job', () => {
  const t = Date.now();
  const a = optimizeCutting2D(bigJob(80), [MAIN, ...twentyRows()], { stockLimits: true });
  assert.ok(Date.now() - t < 20000);
  assert.deepEqual(optimizeCutting2D(bigJob(80), [MAIN, ...twentyRows()], { stockLimits: true }).placedPieces, a.placedPieces);
});
```

Plus schema tests in the same file: `OptimizeSchema` keeps `stockRow`, `handleProfiles`, `options.stockLimits`; rejects `handleProfiles: 'right'`.

- [ ] **Step 2: Run** `node --test tests/optimizer-stock-limits.test.js` — FAIL.
- [ ] **Step 3: Implement.**
  - **Finite stock in the beam search:** `PlanSearchControls.finiteStock?: Sheet[]` (an expanded sequence). With it, `simulatePlanForStrategy` reads the sheet at a per-plan cursor (`PartialPlanCandidate.stockCursor`, part of the dedupe key) instead of `getSheetForIndex`; a sheet on which no strategy places a piece advances the cursor without adding a sheet (the plan goes to the next frontier, or completes at the end of the sequence); the end of the sequence completes the plan. Each built `SheetResult` records the `stockIndex` of the entry it came from, its `stockRow` and `handleProfiles`. Without `finiteStock`, the function is unchanged.
  - **`runLimitedStockSearch(items, sheets, options, defaultMaterial): StrategySearchOutcome`:** entries expanded to their `quantity`, an entry without one to `items.length` copies. Orders tried (deduplicated): rows by area ascending then main; rows by area descending then main; main then rows ascending. With `singleSheetOnly`: each entry alone, one copy. For each order × each of `PACKING_STRATEGIES`, `simulatePlanForStrategy` with `finiteStock`. Best plan by `[unplaced count, stock cost, ...planScoreTuple(plan, priority)]`, stock cost = sum of each sheet's `sheetPricing(...).value` (rows priced as below). No `keepLargestRemnantWhole` / filled-band pass in this mode.
  - **`optimizeCutting2D` with `stockLimits`:** rows (`stockRow`) without a valid `pricePerSheet` get `stockRowPrice(sheetPricing(sheets[0], undefined, currency).value, sheets[0], row)`; under `considerMaterial`, items of another material than `sheets[0]` go unplaced `no_matching_stock` first; `halfLastPanel` ignored; J (`hasHandleProfile` on `sheets[0]`) goes to Task 3's search (until then, keep the J path as today). Unplaced items left without a code that fit some entry → `no_stock_left`; the existing oversize rule unchanged. Final plan reordered: stable sort by `stockIndex`, then sheet `index`, offcut/cut ids and `pieceNumber` 1..n rewritten in that order (a new `reorderByStock(plan)`; `renumberPlan` adds offsets and does not restart numbering).
  - **Cost lines:** carry `stockRow: true` when the sheet has it.
- [ ] **Step 4: Run** the new test, then `node --test tests/optimizer-*.test.js tests/optimize-api-schema.test.js tests/half-panel-*.test.js` — PASS, no existing test edited.
- [ ] **Step 5: Commit** `feat(optimizer): stock limité, choix du panneau à ouvrir, panneaux de la liste au prix de la surface`.

---

### Task 3: Engine — limited stock on J panels

**Files:**
- Modify: `src/lib/cutting/binpacking.ts` (`profilesOf`, a new `runLimitedHandleSearch`, the `optimizeCutting2D` J branch)
- Test: `tests/optimizer-stock-limits-j.test.js`

**Interfaces:**
- Consumes: `Sheet.handleProfiles`, `stockIndex`/`stockRow` on `SheetResult`, `reorderByStock`, the order list and ranking of Task 2.
- Produces: `profilesOf(sheet) = sheet.handleProfiles ?? (sheet.half ? handleHalfProfiles(sheet.half) : 'both')`; J limited sheets carry `handleProfiles`.

- [ ] **Step 1: Write the failing tests** (J MAIN = 278 × 208, `hasHandleProfile: true`, `handleProfileWidth: 3`, kerf 0.4):

```js
// J without stockLimits stays pinned by tests/optimizer-j-unticked.test.js, run unchanged in Step 4.
test('a J row with one handle takes handle pieces on its left profile only', () => {
  const r = optimizeCutting2D(handlePieces(2), [J_MAIN, { ...J_MAIN, id: 'b', width: 104, height: 278, quantity: 1, stockRow: true, handleProfiles: 'left' }], { stockLimits: true });
  const row = r.sheets.find((s) => s.stockRow);
  assert.equal(row.handleProfiles, 'left');
  assert.ok(row.pieces.every((p) => !p.handleSide || p.handleSide === 'left'));
});
test('a J row with both handles is used like a short J panel', () => {
  // Two handle pieces 60 long (along the profile) fit a 139-long row, one per side.
  const r = optimizeCutting2D(handlePiecesOfLength(60, 2), [{ ...J_MAIN, quantity: 1 }, { ...J_MAIN, id: 'a', width: 208, height: 139, quantity: 1, stockRow: true, handleProfiles: 'both' }], { stockLimits: true });
  const row = r.sheets.find((s) => s.stockRow);
  assert.equal(row.handleProfiles, 'both');
  assert.deepEqual(new Set(row.pieces.map((p) => p.handleSide)), new Set(['left', 'right']));
  assert.ok(!r.sheets.some((s) => s.stockIndex === 0), 'the cheaper row holds the job');
});
test('J limits: handle pieces beyond the stock are no_stock_left; oversize and handle_both_sides keep their codes', () => {
  const r = optimizeCutting2D([...handlePieces(40), TOO_LONG_HANDLE_PIECE, BOTH_SIDES_TOO_WIDE_PIECE], [{ ...J_MAIN, quantity: 1 }], { stockLimits: true });
  const codes = new Set(r.unplacedPieces.map((u) => u.unplacedReasonCode));
  assert.ok(codes.has('no_stock_left') && codes.has('oversize') && codes.has('handle_both_sides'));
});
test('pieces without a handle fill the J sheets, then unused stock entries, never beyond the quantities', () => {
  const r = optimizeCutting2D([...handlePieces(1), ...noHandlePieces(30)], [{ ...J_MAIN, quantity: 2 }, { ...J_MAIN, id: 'b', width: 104, height: 278, quantity: 1, stockRow: true, handleProfiles: 'left' }], { stockLimits: true });
  assert.ok(r.sheets.filter((s) => s.stockIndex === 0).length <= 2);
  assert.ok(r.sheets.filter((s) => s.stockIndex === 1).length <= 1);
  assert.ok(r.unplacedPieces.every((u) => u.unplacedReasonCode === 'no_stock_left'));
});
test('J limited plan order and numbering follow the stock list', () => {
  const r = optimizeCutting2D(mixedHandleJob(), [J_MAIN, J_ROW_BOTH, J_ROW_LEFT], { stockLimits: true });
  const order = r.sheets.map((s) => s.stockIndex);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.deepEqual(r.placedPieces.map((p) => p.pieceNumber), r.placedPieces.map((_, i) => i + 1));
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement `runLimitedHandleSearch(items, sheets, options, defaultMaterial): PlanCandidate`.** For each order of Task 2 (same expansion), walk the instances: handle pieces laid one sheet at a time with `layOutHandlePieces(remainingHandle, instance, { ...options, singleSheetOnly: true }, …)` — an instance that takes none stays unused; keep the expanded item of each piece left unplaced (by identity/`originalIndex`, never `handlePieceAsRead`, to re-lay it). Then pieces without a handle: `fillHandleSheetFreeZones` on each used sheet, then the still-unused instances in order with `layOutExtraNoHandleSheets(…, { ...options, singleSheetOnly: true }, …)`. Rank the orders as Task 2; set `stockIndex`/`stockRow`/`handleProfiles` on each sheet; unplaced without code → `no_stock_left` (typed measures via `handlePieceAsRead`); `reorderByStock`. `singleSheetOnly`: each entry alone.
- [ ] **Step 4: Run** the new test plus `node --test tests/optimizer-j-unticked.test.js tests/handle-*.test.js tests/optimizer-half-panel-j.test.js tests/panel-handle-profile.test.js` — PASS.
- [ ] **Step 5: Commit** `feat(optimizer): stock limité sur le panneau J, morceaux à une ou deux poignées`.

---

### Task 4: Reprice, handle bands, plan key

**Files:**
- Modify: `src/lib/cutting/binpacking.ts` (`repriceCostingInput`)
- Modify: `src/lib/cutting/handle-panel.ts` (`planHandleSides`)
- Modify: `src/lib/plan-inputs.ts` (`planInputsKey`)
- Test: `tests/stock-limits-reprice-key.test.js`

**Interfaces:**
- Produces: `repriceCostingInput` reprices `stockRow` lines; `planHandleSides(result, i)` reads `result.sheets?.[i]?.handleProfiles` (`'left'` → `['left']`); `planInputsKey` keys limits.

- [ ] **Step 1: Failing tests:**

```js
test('a new main price reprices the rows by area', () => {
  const input = costingWith([{ widthCm: 75, heightCm: 278, material: 'mdf', stockRow: true, pricing: { mode: 'per_sheet', value: 288.46 }, areaM2: 0.2085, quantity: 1 }]);
  const out = repriceCostingInput(input, { sheet: { material: 'mdf', width: 208, height: 278, pricePerSheet: 1040, color: 'Noyer' } });
  assert.deepEqual([out.material.sheets[0].pricing, out.material.sheets[0].color], [{ mode: 'per_sheet', value: 375 }, 'Noyer']);
});
test('a row of another material is left alone', () => {
  const line = { widthCm: 75, heightCm: 278, material: 'verre', stockRow: true, pricing: { mode: 'per_sheet', value: 50 }, areaM2: 0.2085, quantity: 1 };
  const out = repriceCostingInput(costingWith([line]), { sheet: { material: 'mdf', width: 208, height: 278, pricePerSheet: 1040 } });
  assert.deepEqual(out.material.sheets[0], line);
});
test('planHandleSides: a one-handle sheet shows its left band only', () => {
  assert.deepEqual(planHandleSides({ handleProfileWidth: 3, placedPieces: [{ sheetIndex: 1, handleSide: 'left' }], sheets: [{}, { handleProfiles: 'left' }] }, 1), ['left']);
});
test('clearing the quantity gives back the key of today', () => {
  const today = planInputsKey({ pieces: P, sheets: [{ ...MAIN, quantity: 1 }], options: O, cutMode: '2d' });
  assert.equal(planInputsKey({ pieces: P, sheets: [MAIN_NO_QTY], options: O, cutMode: '2d' }), today);
});
test('limits change the key: a quantity, a row, its quantity, its handles', () => {
  const k = (sheets) => planInputsKey({ pieces: P, sheets, options: { ...O, stockLimits: true }, cutMode: '2d' });
  const base = k([{ ...MAIN_NO_QTY }, ROW]);
  assert.notEqual(k([{ ...MAIN_NO_QTY, quantity: 3 }, ROW]), base);
  assert.notEqual(k([MAIN_NO_QTY, { ...ROW, quantity: 2 }]), base);
  assert.notEqual(k([MAIN_NO_QTY]), base);
  assert.notEqual(planInputsKey({ pieces: P, sheets: [MAIN_NO_QTY, ROW], options: O, cutMode: '2d' }), base, 'stockLimits counts');
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `repriceCostingInput`: a line with `stockRow` and the sheet's material gets `stockRowPrice(sheetPricing(sheet).value, sheet, { width: line.widthCm, height: line.heightCm })` and the sheet's colour; other lines as today. `planHandleSides`: param type gains `sheets?: ReadonlyArray<{ handleProfiles?: string | null }>`. `planInputsKey`: in a sheet key, only when `options.stockLimits`: `['limits', s.quantity ?? 'any', !!s.stockRow, s.handleProfiles ?? '']`; in the option key, only when true: `'stockLimits'`. Nothing else in the key changes.
- [ ] **Step 4: Run** the test plus `node --test tests/plan-inputs*.test.js tests/half-panel-price.test.js tests/artisan-prices.test.js tests/plan-handle-profile.test.js` — PASS.
- [ ] **Step 5: Commit** `feat(stock): prix des panneaux de la liste suivent le panneau, poignées par panneau, clé du plan`.

---

### Task 5: Atelier — the stock section, the half box gone, save and restore

**Files:**
- Create: `src/components/atelier/StockRows.tsx`
- Modify: `src/app/(site)/atelier/page.tsx` (main panel card ~2380-2660, `HalfPanelChoice` use ~2593, run payload ~1330, `optionsWithoutStockOverride` ~203, restore ~917-922 and ~1242, persist ~1085 and ~1143, unplaced list ~2918-2941, `planInputsKey` call)
- Modify: `src/lib/projects/persistence-payload.ts`, `src/lib/pending-work.ts`, `src/app/api/projects/route.ts` / `src/lib/projects/history-metadata.ts` (keep `stockRows`), `src/lib/projects/restore.ts` if options are restored there
- Modify: `src/i18n/messages/fr.ts`, `en.ts`, `ar.ts`
- Test: `tests/stock-rows-ui.test.js`; update `tests/half-panel-ui.test.js`, `tests/half-panel-j-ui.test.js` (the box is gone: replace their box assertions by « the atelier no longer renders HalfPanelChoice »; keep their pure-geometry tests)

**Interfaces:**
- Consumes: Task 1 (`StockRow`, `MAX_STOCK_ROWS`, `rowHandleProfiles`, `stockForRun`, `restoreStock`), Task 2 (`stockLimits`, `no_stock_left`).
- Produces: `PersistedProjectPayload.stockRows?: StockRow[]` (present only when non-empty); pending work `stockRows?`; `<StockRows rows main displayUnit cutMode onChange />`.

Copy (exact):

| key | fr | en | ar |
|---|---|---|---|
| `atelier.stock.quantity` | Quantité | Quantity | العدد |
| `atelier.stock.quantityHint` | vide = autant que nécessaire | empty = as many as needed | خليه خاوي = قدّ ما خاصّ |
| `atelier.stock.rowsTitle` | Quantité panneaux | Panel quantities | عدد الألواح |
| `atelier.stock.addRow` | Ajouter un panneau | Add a panel | زيد لوح |
| `atelier.stock.removeRow` | Retirer ce panneau | Remove this panel | حيّد هاد اللوح |
| `atelier.stock.rowTooWide` | Plus large que le panneau à poignée : ce morceau ne peut pas en venir. | Wider than the handle panel: this piece cannot come from it. | عريض على اللوح ديال المقبض، ما يمكنش يكون منو. |
| `atelier.stock.rowsMax` | 20 panneaux au plus. | 20 panels at most. | 20 لوح هو الماكسيموم. |

Row handle captions reuse `atelier.stock.halfTwoHandles` / `halfOneHandle`. Row measure labels reuse the panel form's own length/width labels.

- [ ] **Step 1: Failing tests** (`tests/stock-rows-ui.test.js`, server-render `StockRows` with `tests/helpers/render-component.js`, plus source checks of `page.tsx`):
  - renders one line per row with its measures in the display unit (mm and cm), its quantity, a remove button named `atelier.stock.removeRow`; an « Ajouter un panneau » button, disabled at 20 rows with the `rowsMax` sentence;
  - on a J main panel, each line shows « 2 poignées » / « 1 poignée » from `rowHandleProfiles`, and a wider line shows `rowTooWide`; on a plain panel no handle caption;
  - not rendered in 1D;
  - `page.tsx` no longer renders `<HalfPanelChoice` and never sets `halfLastPanel`; `optionsWithoutStockOverride` always drops `halfLastPanel`;
  - the run payload is built from `stockForRun(activeSheet, stockRows, cutMode)` and sends `stockLimits` only when it is true; `planInputsKey` gets the same sheets and options;
  - restore goes through `restoreStock`; persist passes `stockRows`; the unplaced list maps `no_stock_left` to `atelier.unplaced.noStock`;
  - the main panel card has a Quantité field (empty allowed, integer 1–100), hidden in 1D;
  - `buildPersistedProjectPayload` keeps `stockRows` when non-empty and leaves the key out when empty (unit test).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `stockRows` state next to `sheets`; no `setSheets([...])` touches it (preset pick, panel edits keep it). Main panel default without `quantity` in the atelier (`DEFAULT_SHEETS` mapped; `DEFAULT_STOCK_SHEET` itself unchanged). Rows: new row = main panel's size halved along the width, quantity 1 *(builder's call: a sensible first value to edit)*; ids `row-<n>`. Quantity inputs: empty main = `undefined`; invalid input keeps the previous value. Run, persist (`sheets` = `stockForRun(...).sheets`, plus `stockRows`), draft and pending work. Restore: `restoreStock(parsed)` → `setSheets([main])`, `setStockRows(rows)`; options restored without `halfLastPanel` and without `stockLimits`. Remove `HalfPanelChoice` from the atelier (component file may stay; delete if unused and no test needs it). i18n in the three catalogs.
- [ ] **Step 4: Run** the new and updated tests, then `node --test tests/*atelier*.test.js tests/*i18n*.test.js tests/persistence*.test.js tests/pending-work*.test.js` — PASS except the i18n baseline failures listed in Global Constraints (compare messages).
- [ ] **Step 5: Commit** `feat(atelier): quantité panneaux, la case demi-panneau retirée`.

---

### Task 6: Each sheet at its own size — screen, PNG, DXF

**Files:**
- Modify: `src/app/(site)/atelier/page.tsx` (`planSheetSize` ~1927, handle bands, count labels)
- Modify: `src/lib/exports/dxf-schema.ts`, `src/app/api/export-dxf/route.ts`, the DXF payload in `page.tsx` (~1837)
- Test: `tests/stock-sheet-sizes.test.js`

**Interfaces:**
- Consumes: `SheetResult.width/height/handleProfiles`, `planHandleSides` (Task 4).
- Produces: `planSheetSizeOf(result, sheetIndex, activeSheet): { width: number; height: number }` exported from a pure module `src/lib/cutting/plan-sheet-size.ts`.

- [ ] **Step 1: Failing tests:**

```js
test('planSheetSizeOf: the plan sheet's own size, else the half, else the panel', () => {
  assert.deepEqual(planSheetSizeOf({ sheets: [{ width: 208, height: 278 }, { width: 75, height: 278 }] }, 1, MAIN), { width: 75, height: 278 });
  assert.deepEqual(planSheetSizeOf({ sheets: [] }, 0, MAIN), { width: 208, height: 278 });
});
test('the DXF draws each outline at its sheet size', () => {
  // POST the export-dxf route (as tests/*dxf*.test.js do) with sheets 208×278 and 75×278:
  // the DXF text holds one closed outline of each size, the second offset like today's second sheet.
});
test('the atelier reads the plan size through planSheetSizeOf and the bands through planHandleSides with result.sheets', () => {
  const page = readPage();
  assert.match(page, /planSheetSizeOf\(result, activeSheetIndex, activeSheet\)/);
  assert.doesNotMatch(page, /const planSheetSize = \{ width: halfPlanSheet\?\.width \?\? activeSheet\.width/);
});
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** `planSheetSizeOf` prefers `result.sheets[i]` width/height when finite and positive. The atelier's `planSheetSize`, the SVG viewBox, measures, corner readout and PNG use it. DXF: the schema accepts each sheet's `width`/`height` in `result.sheets` (optional, bounded like the panel), the route draws each outline at its own size, falling back to `sheet`.
- [ ] **Step 4: Run** the test plus `node --test tests/*dxf*.test.js tests/*plan*.test.js` — PASS.
- [ ] **Step 5: Commit** `feat(plan): chaque panneau à sa taille, à l'écran, en PNG et en DXF`.

---

### Task 7: PDF with several sizes

**Files:**
- Modify: `src/lib/exports/pdf-schema.ts`, `src/lib/pdf-payload.ts`, `src/app/api/export-pdf/route.ts`
- Test: `tests/pdf-stock-sizes.test.js`

**Interfaces:**
- Consumes: `SheetResult` sizes, `handleProfiles`, `stockRow`.
- Produces: PDF payload `result.sheetSizes?: Array<{ width: number; height: number; handleProfiles?: 'both' | 'left' }>` (index = sheet index), filled by `buildPdfPayload` from `result.sheets`.

- [ ] **Step 1: Failing tests** (render the route as the existing `tests/pdf-*.test.js` do):
  - each plan page uses its sheet's size; total area and global waste sum each sheet's own area; per-pattern waste uses its own area;
  - two identical layouts on two sizes are two patterns, not one;
  - « panneaux utilisés » has one row per size (size, count, m², price), the main panel first;
  - a J row with one handle draws only its left band;
  - a payload without `sheetSizes` (an older page) prints exactly as today (compare against a payload built before this task).
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** `sizeOfSheet(i)` from `sheetSizes[i]` (else the half, else `sheet`), the totals, the pattern signature with the size, the « panneaux utilisés » rows grouped by size, the bands from `handleProfiles`.
- [ ] **Step 4: Run** the test plus `node --test tests/pdf-*.test.js tests/export-pdf*.test.js` — PASS.
- [ ] **Step 5: Commit** `feat(pdf): plusieurs tailles de panneau, une ligne par taille`.

---

### Task 8: Verify and open the PR

- [ ] **Step 1:** `npm run test:node` (to a log in the scratchpad) — the 12 baseline failures only, same messages.
- [ ] **Step 2:** `node D:/01-Projects/21-qatlia/qatlia/node_modules/typescript/bin/tsc --noEmit -p .` — only `marked` and `read-excel-file`.
- [ ] **Step 3:** `npx eslint --no-eslintrc -c .eslintrc.json <changed files>` — no error.
- [ ] **Step 4:** `git diff --stat origin/main...HEAD` — no whole-file line-ending churn.
- [ ] **Step 5:** check the PR is not merged, push `feat/quantite-panneaux`, open the PR to `main` (French body: what the artisan sees, what does not change, checks, what to try on the preview: a plain job with two rows, a J job with a 2-handle and a 1-handle row, the PDF in Arabic). Body ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
