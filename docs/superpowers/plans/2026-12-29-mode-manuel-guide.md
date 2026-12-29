# Mode manuel guidé (au doigt et au clic) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The artisan moves, turns and sets aside pieces of a computed 2D plan by tapping, and the plan always stays cuttable on a panel saw.

**Architecture:** Three pure modules in `src/lib/cutting/` (saw cuts of a panel, free zones for a piece, the edited plan as an `OptimizationResult`), one pure session (selection, undo), two components, then the atelier page. During the mode the page draws the session's plan through the existing `result` name; the state itself changes only at « Terminer ». Nothing goes to the server except the save.

**Tech Stack:** Next.js 14, React 18, TypeScript, Tailwind, node:test. No new dependency.

**Spec:** [2026-12-29-mode-manuel-guide-design.md](../specs/2026-12-29-mode-manuel-guide-design.md), approved by the owner on 2026-12-29. First delivery only; the mouse drag is a second PR.

## Global Constraints

- « Modifier à la main ne prend aucun crédit » : the only run the mode may cause is « Revenir au plan automatique », always with `onlyIfCovered: true`. No text states what an action costs in credits.
- A panel nobody touched keeps exactly its values (same cuts, offcuts, waste). Opening and finishing without a move changes nothing and saves nothing.
- Piece numbers never change. A source line is found by `pieceId`, never by row order.
- Unmodified automatic plans, cuts derived again: at most 3 % more metres per panel, largest offcut at least 95 %. Otherwise stop and tell the owner.
- Button absent: bars (1D), J panel, free photo preview, plan without cut detail. Inactive: outdated plan, run in progress.
- Texts in fr, en and ar, simple words. Customer sheets never enter the repo.
- 12 test failures are known on main (i18n ×6, one claims test, 3 xlsx, blog, Stripe). No other may appear.

## Decisions the spec leaves open

- **Cuts:** full search over the cuts that touch a piece edge, memoised by what a region holds (its size and its pieces' places inside it, wherever it lies), keeping for each region the best pairs (metres, largest offcut). Measured before this plan on 693 panels: the engine's own cuts are matched or beaten, to 0,2 % on the offcut. Choice: the largest offcut within 3 % of the shortest sawing; when the panel had a larger one at the start and can keep 99 % of it, the shortest sawing that keeps it; when it cannot, the largest offcut within 10 %. A work ceiling (a count, so the result never depends on the phone) is accepted only if the thresholds still hold on dense panels past it.
- **Flag:** `handEdited?: true` on `OptimizationResult`.
- **« Revenir »:** at « Terminer » the page keeps the automatic plan apart (its key, list and shown prices), a half-panel or reopened plan included, which the plan memory refuses. Editing an edited plan again does not replace it.
- **One gate for every run:** a pure `replaceStep` decides ask / refuse / go inside `handleRunOptimization` and `chooseDirection`, not button by button.
- **Overlapping zones:** all drawn; a tap takes, among the zones under the finger, the allowed corner nearest to it.
- **Last piece of the plan:** « Mettre à côté » is inactive, so a plan never has zero panel. An emptied panel goes at once, « Annuler » brings it back.
- **« une seule plaque »** (`singleSheetOnly`): « Nouveau panneau » is inactive.
- **« Revenir » and a remembered direction** save the plan put back, as a direction click already does: the history reopens the plan last on screen.
- **A photo read while an edited plan is on screen** does not compute on its own; the « plan à recalculer » notice shows.

## Review Focus

1. A plan reopened from history whose prices differ from today's: moving a piece must not change the price of what did not move. (Task 3)
2. A double tap on a piece: it must select then unselect, never slip a few millimetres. (Task 4, Task 5)
3. A run, a photo or a direction started while the plan is edited by hand: never replaced without a yes. (Task 6)
4. Leaving the page or the app update during the mode: the plan kept is the one before the mode. (Task 6)
5. A heavy panel (150 pieces) on a phone: a tap answers in under a second. (Task 1, Task 2)

---

### Task 1: The saw cuts of a panel

**Files:** Create `src/lib/cutting/saw-cuts.ts`; Test `tests/saw-cuts.test.js`

**Interfaces — Produces:**
```ts
export interface PanelRect { x: number; y: number; width: number; height: number }
export interface SawLayout { cuts: { axis: 'horizontal' | 'vertical'; lengthCm: number }[]; offcuts: PanelRect[]; lengthCm: number; largestOffcut: number }
export function isCuttable(pieces: readonly PanelRect[], kerf: number): boolean
/** `keepOffcut`: area (cm²) of the largest offcut this panel had at the start; null for a new panel. Null when not cuttable. */
export function sawLayout(pieces: readonly PanelRect[], area: PanelRect, kerf: number, keepOffcut: number | null): SawLayout | null
```

- [ ] **Step 1: failing tests**: one 100 × 50 piece at the corner of a 208 × 278 panel, kerf 0,3 → 2 cuts, offcuts + piece + sawdust add up to the panel; the same piece at the bottom right corner → same metres as top left; a pinwheel of 5 → `isCuttable` false and `sawLayout` null; two pieces 0,2 apart at kerf 0,3 → false; kerf 0 touching → true; an edge left narrower than the blade → no cut, no offcut (as `splitFreeRect`); on the automatic plans of 40 seeded lists × kerf 0 / 0,3 × margin 0 / 1 × three directions, and on the unmodified 150-piece panels: metres ≤ 1,03 × engine, largest offcut ≥ 0,95 × engine, no offcut touches a piece or another offcut; 150 small pieces: `sawLayout` answers (cuttable, no overlap).
- [ ] **Step 2: run** `node --test tests/saw-cuts.test.js` → FAIL, module missing.
- [ ] **Step 3: implement**, with the search described above; cuts listed outermost first.
- [ ] **Step 4: run** → PASS.
- [ ] **Step 5: measure on the owner's 21 lists** from the scratchpad (never committed): both thresholds hold on every panel, and 150 pieces stay under 250 ms on this computer. Else stop.
- [ ] **Step 6: commit** `feat(coupe): retrouver les traits de scie d'un panneau depuis ses pièces`

### Task 2: Where a piece may go

**Files:** Create `src/lib/cutting/free-zones.ts`; Test `tests/free-zones.test.js`

**Interfaces — Consumes:** `PanelRect`, `isCuttable`. **Produces:**
```ts
export interface Spot { x: number; y: number; cornerX: number; cornerY: number }
export interface FreeZone extends PanelRect { spots: Spot[] }
/** `own`: the place the piece already has there, not offered again. */
export function freeZones(pieces: readonly PanelRect[], area: PanelRect, kerf: number, size: { width: number; height: number }, own?: { x: number; y: number } | null): FreeZone[]
export function spotNear(zones: readonly FreeZone[], point: { x: number; y: number }): Spot | null
```

- [ ] **Step 1: failing tests**: empty panel with a 1 cm margin → one zone, four spots inside the margin; a piece as large as the zone → one spot; a zone narrower than the piece plus blade → none; a corner that breaks cuttability (three arms of a pinwheel placed, the fourth tried) absent; `own` not offered; `spotNear` picks the nearest corner among overlapping zones, null outside; every spot of 40 seeded plans: inside the area, a blade away from every piece, cuttable; 150 small pieces under 250 ms.
- [ ] **Step 2: run** → FAIL. **Step 3: implement** (largest empty rectangles around the pieces widened by the blade). **Step 4: run** → PASS. **Step 5: commit** `feat(coupe): places possibles d'une pièce sur un panneau`

### Task 3: The edited plan

**Files:** Create `src/lib/cutting/manual-plan.ts`; Modify `src/lib/cutting/binpacking.ts` (export what is reused: `buildSheetResult`, `buildOffcutsForSheet`, `buildMaterialStats`, `edgeSegmentOf`, a `sheetCostLine` taken out of `optimizeCutting2D`, `normalizeMaterialKey`; add `handEdited?: true`), `src/lib/projects/restore.ts` (keep the flag only when `true`); Test `tests/manual-plan.test.js`

**Interfaces — Produces:**
```ts
export interface ManualSetup { sheets: Sheet[]; options: Partial<OptimizationOptions>; pieces: readonly Piece[] }
export interface ManualState { plan: OptimizationResult; aside: PlacedPiece[]; origins: (number | null)[] }
export interface ManualBoard { setup: ManualSetup; base: OptimizationResult; start: ManualState }
export function openManualBoard(base: OptimizationResult, setup: ManualSetup): ManualBoard | null
export function mayTurnUnit(board, state, pieceNumber): boolean
export function placesFor(board, state, pieceNumber, turned): { sheetIndex: number; zones: FreeZone[] }[]
export function placeAt(board, state, pieceNumber, turned, sheetIndex, spot): ManualState
export function newPanelFor(board, state, pieceNumber, turned): { stockIndex: number; turned: boolean } | null
export function placeOnNewPanel(board, state, pieceNumber, turned): ManualState
export function canSetAside(state, pieceNumber): boolean
export function setAside(board, state, pieceNumber): ManualState
export function canFinish(board, state): boolean
```

- [ ] **Step 1: failing tests**: opening returns `start.plan === base`; null for 1D, J, `cuts` or `pieces` not an array (an empty `cuts` is a piece filling its panel: valid), no `costingInput`, two pieces with one number, a panel not cuttable at this blade; a piece moved and moved back gives `plan === base`; an untouched panel deep-equals its base values; numbers kept, no unit lost (placed + aside + unplaced = start) over 60 random moves on seeded lists, every panel cuttable, nothing overlapping, metres = Σ cuts, waste, areas, `materialStats`, `offcuts` and `costBreakdown` equal to an independent count; an emptied panel goes, indexes and `halfPanel` follow, its cost line too; a half emptied drops `halfPanel`; a new panel after a half keeps the half's index and costs a whole panel; a turned piece with one chant (square included): `edgeSidesOnPlan` gives the turned side, banding price unchanged; grain, `rotatable: false`, or a `pieceId` no line has any more → `mayTurnUnit` false; the blade is the one the plan was computed with (a reopened old project without `kerf` included); `pieces` reordered → same answer; materials apart: only panels of its material; limited stock: main while left, else smallest row that fits, else null, freed copies count again; `singleSheetOnly` → no new panel; an unplaced piece gets a new number, may be placed, does not block `canFinish`; a base priced differently from today keeps its rates; `pickRestorableResult` keeps `handEdited: true` and drops any other value.
- [ ] **Step 2: run** → FAIL. **Step 3: implement.** **Step 4: run** with the cutting suites → PASS. **Step 5: commit** `feat(coupe): plan modifié à la main, prix et chutes compris`

### Task 4: The session

**Files:** Create `src/lib/manual-session.ts`; Test `tests/manual-session.test.js`

**Interfaces — Produces:**
```ts
export interface ManualSession { board: ManualBoard; steps: ManualState[]; selected: number | null; turned: boolean; sheetIndex: number }
export function openSession(board, sheetIndex): ManualSession
export function stateOf(session): ManualState            // last step
export function tapPiece(session, pieceNumber): ManualSession // same piece again: unselected
export function turnSelected(session): ManualSession
export function tapPlan(session, point): ManualSession    // nearest allowed corner, else unchanged
export function setSelectedAside(session): ManualSession
export function openNewPanel(session): ManualSession
export function showSheet(session, index): ManualSession
export function undo(session): ManualSession
export function hasMoved(session): boolean
```

- [ ] **Step 1: failing tests**: tap twice unselects; a move unselects and shows the panel that received the piece; the panel shown stays in range when a panel goes; undo to the start gives `stateOf(session).plan === board.base`; `hasMoved` false after a full undo; a locked piece does not turn.
- [ ] **Step 2–5:** FAIL, implement, PASS, commit `feat(atelier): session du mode manuel, avec annuler`

### Task 5: The controls and the texts

**Files:** Create `src/components/atelier/ManualMode.tsx` (`ManualModeEntry`, `ManualModeTop`, `ManualModeBottom`, `ManualZonesLayer`), `src/components/ConfirmDialog.tsx`; Modify `src/components/SheetTabs.tsx` (`markLabel?: string`), `src/i18n/messages/{fr,en,ar}.ts` (`atelier.manual.*`); Test `tests/manual-mode-ui.test.js`

- [ ] **Step 1: failing tests** with `renderComponent`: entry shows « Modifier à la main », disabled when `busy` or outdated, or « Modifié à la main » + « Revenir au plan automatique » on an edited plan; top bar: « Annuler », « Tourner », « Mettre à côté » with their inactive states and one sentence saying what to do now; bottom: « À côté (2) » with sizes, « Nouveau panneau », « Tout annuler », « Terminer » inactive with its reason while a piece waits; zones layer: one shape per zone, the selected piece's own rect above the zones when not turned; dialog: `role="alertdialog"`, the safe button focused first; buttons at least 44 px high; the three catalogues hold the same keys and no text mentions a credit.
- [ ] **Step 2–5:** FAIL, implement, PASS, commit `feat(atelier): boutons et textes du mode manuel`

### Task 6: The atelier page

**Files:** Create `src/lib/plan-replace.ts` (`replaceStep`, behavioural tests); Modify `src/app/(site)/atelier/page.tsx`; Test `tests/manual-mode-page.test.js`

- [ ] **Step 1: failing tests** (source assertions, as the other page tests): the draft and the save read the state, never the session's plan; `updateMustWait` covers the mode; input column, exports, direction, cut mode, header run, bar and « Nouveau débit » inactive during the mode; every way to a run (main button, header, bar, notice, bottom button) and `chooseDirection` ask first on an edited plan; the photo's automatic run does not start on one; `rememberPlanOnScreen` never keeps one; going back sends `onlyIfCovered`; « Terminer » without a move does not call `savePlan`, with one it clears `restoredAt`; the entry is inactive while a photo is read or a direction, resumed or photo run waits; a click on the direction already marked asks, then puts the automatic plan back.
- [ ] **Step 2: run** → FAIL. **Step 3: implement.** On a 409 for « Revenir », the plan key becomes one no list can have, so the notice and its button show. **Step 4: run** page suites and `tsc` → PASS. **Step 5: commit** `feat(atelier): modifier le plan à la main`

### Task 7: Checks and PR

- [ ] Real browser at 360, 384 and 1280 px, fr and ar, light and dark, on a page made of the real components (no keys in this worktree): each gesture, double tap, undo to the start, empty panel, half panel, limited stock.
- [ ] PDF of an edited plan with a half in the middle and with a stock row: sheets, sizes and price equal to the screen.
- [ ] Heavy panel with the processor slowed 4×: a tap answers in under a second.
- [ ] Full suite in 3 shards at once: only the 12 known failures. `tsc`: only the missing modules known.
- [ ] One independent whole-branch review, fixes in one pass, then PR to main, `gh pr checks`.
- [ ] A trial signed in is not possible in this worktree: say so in the PR, with a short list of gestures for the owner on the Vercel preview before merging.
