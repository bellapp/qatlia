# Débitage avec demi-panneau (panneau simple) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une case « Débitage avec demi-panneau » dans l'atelier : le dernier panneau du plan devient un demi-panneau (horizontal ou vertical, au choix), compté à la moitié du prix, et l'atelier est informé des pièces qui n'y tiennent pas.

**Architecture:** Le plan normal est calculé comme aujourd'hui. Un pas ajouté à la fin de `optimizeCutting2D` garde ses N − 1 premières feuilles et repose les pièces de la dernière sur une feuille de la taille du demi. Le plan porte `halfPanel` ; l'écran, le PDF et l'historique le lisent pour le dessin, le nombre de panneaux et le prix. La géométrie et le prix du demi vivent dans un module pur, `half-panel.ts`.

**Tech Stack:** Next.js 14, TypeScript, zod, jsPDF. Tests : `node --test`, modules TS chargés par `tests/helpers/load-ts-module.js`, tests d'écran par lecture du source (comme `tests/panel-handle-profile-ui.test.js`).

**Spec:** `docs/superpowers/specs/2026-12-07-demi-panneau-design.md`. Ce plan couvre le panneau simple (points 1 et 2 du découpage). Le panneau J (règle 6) a son propre plan, après la fusion de cette PR.

## Global Constraints

- **Une seule PR, vers `main`**, branche `feat/demi-panneau`, worktree `.claude/worktrees/demi-panneau`. Avant chaque `git push`, vérifier que la PR n'est pas déjà fusionnée.
- **Production en service** : case décochée, aucun plan, aucun prix, aucune empreinte de calcul ne change. Les tests existants restent verts ; 10 échecs dus aux fins de ligne existent déjà sur `main` (digests de benchmark, scripts de catalogue, scan Stripe) : comparer avec `main`, ne pas les corriger.
- **Fins de ligne** : `git diff --stat` avant chaque commit ; un fichier LF ne doit pas devenir CRLF.
- **Commandes** : les tests chargent les modules par un chemin relatif au dossier courant ; ils doivent tourner **depuis la racine du worktree**, sinon ils mélangent le code de `main` et celui de la branche. Un nouveau fichier de test construit ses chemins avec `path.join(__dirname, '..', 'src/...')`. Commande : `npm --prefix D:/01-Projects/21-qatlia/qatlia/.claude/worktrees/demi-panneau exec -- node --test tests/<fichier>.test.js` (voir « Lancer les tests » ci-dessous). Modifier les fichiers avec Edit/Write, jamais depuis le shell.
- **Panneau J et mode 1D** : la case n'est pas proposée, et le moteur ignore l'option.
- **Sens** (panneau simple, pris debout, grand côté en hauteur quel que soit le sens de saisie) : `vertical` garde le grand côté, `horizontal` le petit. Côté coupé = `(côté − lame) / 2`, arrondi à 0,01 cm. Panneau carré : `vertical` coupe la largeur.
- **Sens par défaut** quand on coche la case : `vertical`.
- **Prix du demi** : `roundCurrency(prix du panneau entier / 2)`, jamais un prix à la surface.
- **Règle 7** : case cochée, le dernier panneau est toujours le demi ; ce qui n'y tient pas est non placé avec le motif `half_panel`.
- **Textes** : mots simples, dans `fr`, `en`, `ar`. Ne jamais écrire ce qu'une action coûte en crédits.
- **Commits** : terminer chaque message par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Changer le prix du panneau après le calcul** (`repriceCostingInput`, sans nouveau calcul) : le demi doit passer à la moitié du nouveau prix. → Task 3.
2. **Projet enregistré puis rouvert** : `restore.ts` ne garde que certains champs du résultat ; `halfPanel` et la taille de la dernière feuille doivent revenir, sinon le demi est redessiné en panneau entier. → Task 7.
3. **Deux lignes de pièces avec le même `id`** (import, copie) : les pièces de la dernière feuille ne doivent pas être prises deux fois ni perdues quand on les repose. → Task 2.
4. **Deux feuilles au même dessin, l'une entière, l'autre demi** : le PDF regroupe les feuilles identiques ; le demi ne doit jamais être fondu avec un panneau entier. → Task 6.
5. **Case cochée puis panneau passé en J ou en mode barres** : l'option reste dans l'état de l'écran ; le plan ne doit pas porter de demi et la case ne doit pas rester visible. → Tasks 2 et 5.

---

### Task 1 : géométrie, prix et compte du demi-panneau (module pur)

**Files:**
- Create: `src/lib/cutting/half-panel.ts`
- Test: `tests/half-panel.test.js`

**Interfaces:**
- Produces:
  - `export const HALF_CUTS = ['horizontal', 'vertical'] as const`
  - `export type HalfCut = (typeof HALF_CUTS)[number]`
  - `export function isHalfCut(value: unknown): value is HalfCut`
  - `export function halfPanelSize(sheet: { width: number; height: number; kerf?: number }, cut: HalfCut): { width: number; height: number }`
  - `export function halfPanelPrice(fullPanelPrice: number): number`
  - `export function panelCount(sheetsUsed: number, hasHalf: boolean): { whole: number; half: boolean }`

- [ ] **Step 1 : écrire les tests**

```js
const { halfPanelSize, halfPanelPrice, panelCount, isHalfCut } = loadTsModule('src/lib/cutting/half-panel.ts');

test('vertical keeps the long side, horizontal the short one', () => {
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0 }, 'vertical'), { height: 278, width: 104 });
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0 }, 'horizontal'), { height: 139, width: 208 });
});
test('a panel typed lying down is read standing up', () => {
  assert.deepEqual(halfPanelSize({ height: 208, width: 278, kerf: 0 }, 'vertical'), { height: 104, width: 278 });
  assert.deepEqual(halfPanelSize({ height: 208, width: 278, kerf: 0 }, 'horizontal'), { height: 208, width: 139 });
});
test('the blade is taken off before halving, to 0.01 cm', () => {
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0.3 }, 'vertical'), { height: 278, width: 103.85 });
  assert.deepEqual(halfPanelSize({ height: 278, width: 208, kerf: 0.3 }, 'horizontal'), { height: 138.85, width: 208 });
});
test('a square panel: vertical halves the width, horizontal the height', () => {
  assert.deepEqual(halfPanelSize({ height: 200, width: 200 }, 'vertical'), { height: 200, width: 100 });
  assert.deepEqual(halfPanelSize({ height: 200, width: 200 }, 'horizontal'), { height: 100, width: 200 });
});
test('the half costs half the panel, to the cent, half up', () => {
  assert.equal(halfPanelPrice(450), 225);
  assert.equal(halfPanelPrice(333.33), 166.67);
  assert.equal(halfPanelPrice(0), 0);
});
test('the count shown: whole panels plus the half', () => {
  assert.deepEqual(panelCount(4, true), { whole: 3, half: true });
  assert.deepEqual(panelCount(1, true), { whole: 0, half: true });
  assert.deepEqual(panelCount(4, false), { whole: 4, half: false });
  assert.deepEqual(panelCount(0, true), { whole: 0, half: false });
});
test('only the two cuts are cuts', () => {
  assert.equal(isHalfCut('vertical'), true);
  assert.equal(isHalfCut('diagonal'), false);
  assert.equal(isHalfCut(true), false);
});
```

- [ ] **Step 2 : lancer, voir l'échec** — `node --test tests/half-panel.test.js` → module introuvable.
- [ ] **Step 3 : écrire `half-panel.ts`.** Module pur, sans import de `binpacking.ts` (c'est lui qui l'importera). `halfPanelPrice` utilise `roundCurrency` de `@/lib/costing`.
- [ ] **Step 4 : lancer, tout passe.**
- [ ] **Step 5 : commit** — `feat(demi-panneau): taille, prix et compte du demi-panneau`.

---

### Task 2 : le moteur repose la dernière feuille sur le demi

**Files:**
- Modify: `src/lib/cutting/binpacking.ts` (types vers les lignes 177-342 et 400-413 ; `buildSheetResult` ligne 1541 ; `optimizeCutting2D` ligne 2568)
- Test: `tests/optimizer-half-panel.test.js`

**Interfaces:**
- Consumes: `HalfCut`, `isHalfCut`, `halfPanelSize` (Task 1).
- Produces:
  - `OptimizationOptions.halfLastPanel?: HalfCut`
  - `Sheet.half?: HalfCut` et `SheetResult.half?: HalfCut` (posés par le moteur seulement ; `buildSheetResult` recopie `half`)
  - `OptimizationResult.halfPanel?: { sheetIndex: number; width: number; height: number; cut: HalfCut }`
  - `UnplacedReasonCode` reçoit `'half_panel'` ; `UNPLACED_REASON_TEXT.half_panel = 'Cette pièce ne tient pas sur le demi-panneau. Décochez « Débitage avec demi-panneau » pour un dernier panneau entier.'`

- [ ] **Step 1 : écrire les tests.** Panneau `{ id: 's0', height: 278, width: 208, kerf: 0, margin: 0, material: 'mdf', quantity: 1 }`. Reprendre `assertSoundPlan` de `tests/remnant-whole.test.js` (le copier dans le fichier). `plan(pieces, half)` appelle `optimizeCutting2D(pieces, [SHEET], half ? { halfLastPanel: half } : {})`.

```js
// 3 full panels' worth of full-size pieces, then a remainder for the last panel.
const FULL = { id: 'full', height: 278, width: 208, quantity: 3 };

test('unticked: no half, four whole panels, nothing unplaced', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 3 }]);
  assert.equal(result.halfPanel, undefined);
  assert.equal(result.sheetsUsed, 4);
  assert.equal(result.sheets[3].width, 208);
  assert.equal(result.unplacedPieces.length, 0);
  assert.ok(result.sheets.every((sheet) => !('half' in sheet)));
});
test('vertical: two 230 x 50 pieces go on a 278 x 104 half', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 2 }], 'vertical');
  assert.equal(result.sheetsUsed, 4);
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 104, height: 278, cut: 'vertical' });
  assert.equal(result.sheets[3].width, 104);
  assert.equal(result.sheets[3].half, 'vertical');
  assert.equal(result.unplacedPieces.length, 0);
  assertSoundPlan(result, SHEET);
});
test('horizontal: a 120 x 120 piece goes on a 139 x 208 half', () => {
  const result = plan([FULL, { id: 'a', height: 120, width: 120, quantity: 1 }], 'horizontal');
  assert.deepEqual(result.halfPanel, { sheetIndex: 3, width: 208, height: 139, cut: 'horizontal' });
  assert.equal(result.unplacedPieces.length, 0);
});
test('rule 7: what does not fit the half is listed, and the half stays', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 3 }], 'vertical');
  assert.equal(result.sheetsUsed, 4);
  assert.equal(result.halfPanel.sheetIndex, 3);
  assert.equal(result.sheets[3].pieces.length, 2);
  assert.equal(result.unplacedPieces.length, 1);
  assert.equal(result.unplacedPieces[0].unplacedReasonCode, 'half_panel');
  assert.match(result.unplacedPieces[0].unplacedReason, /demi-panneau/);
});
test('nothing fits the half: no last sheet, every piece of it listed', () => {
  const result = plan([FULL, { id: 'a', height: 120, width: 120, quantity: 1 }], 'vertical');
  assert.equal(result.sheetsUsed, 3);
  assert.equal(result.halfPanel, undefined);
  assert.equal(result.unplacedPieces.length, 1);
  assert.equal(result.unplacedPieces[0].unplacedReasonCode, 'half_panel');
});
test('the first N - 1 panels are the unticked plan\'s', () => {
  const pieces = CUSTOMER_PIECES; // the 67-piece job of tests/remnant-whole.test.js, its sheet too
  const base = optimizeCutting2D(pieces, [CUSTOMER_SHEET], {});
  const half = optimizeCutting2D(pieces, [CUSTOMER_SHEET], { halfLastPanel: 'vertical' });
  assert.deepEqual(half.sheets.slice(0, base.sheets.length - 1), base.sheets.slice(0, base.sheets.length - 1));
  assert.ok(half.sheets.length <= base.sheets.length);
  assert.equal(half.placedPieces.length + half.unplacedPieces.length, base.placedPieces.length + base.unplacedPieces.length);
  assertSoundPlan(half, CUSTOMER_SHEET);
});
test('waste is counted on N - 1 panels and a half', () => {
  const result = plan([FULL, { id: 'a', height: 230, width: 50, quantity: 2 }], 'vertical');
  assert.equal(result.totalAreaAvailable, 3 * 278 * 208 + 278 * 104);
});
test('single sheet only: the one panel is the half', () => {
  const result = optimizeCutting2D([{ id: 'a', height: 100, width: 50, quantity: 2 }], [SHEET], { halfLastPanel: 'vertical', singleSheetOnly: true });
  assert.equal(result.sheetsUsed, 1);
  assert.deepEqual(result.halfPanel, { sheetIndex: 0, width: 104, height: 278, cut: 'vertical' });
});
test('a handle panel ignores the option', () => {
  const sheet = { ...SHEET, hasHandleProfile: true };
  const pieces = [{ id: 'a', height: 60, width: 40, quantity: 4 }];
  assert.deepEqual(optimizeCutting2D(pieces, [sheet], { halfLastPanel: 'horizontal' }), optimizeCutting2D(pieces, [sheet], {}));
});
test('two stock entries, or a value that is not a cut: the option is ignored', () => {
  const pieces = [{ id: 'a', height: 100, width: 50, quantity: 2 }];
  assert.equal(optimizeCutting2D(pieces, [SHEET, { ...SHEET, id: 's1' }], { halfLastPanel: 'vertical' }).halfPanel, undefined);
  assert.equal(optimizeCutting2D(pieces, [SHEET], { halfLastPanel: 'diagonal' }).halfPanel, undefined);
});
test('two rows sharing an id: no piece taken twice, none lost', () => {
  const pieces = [FULL, { id: 'dup', height: 100, width: 50, quantity: 1 }, { id: 'dup', height: 100, width: 40, quantity: 1 }];
  const result = plan(pieces, 'vertical');
  assert.equal(result.placedPieces.length + result.unplacedPieces.length, 5);
  assert.equal(result.sheets[3].pieces.length, 2);
  assert.deepEqual(result.sheets[3].pieces.map((p) => p.originalIndex).sort(), [1, 2]);
});
test('the same job gives the same plan twice', () => {
  const pieces = [FULL, { id: 'a', height: 230, width: 50, quantity: 3 }];
  assert.deepEqual(plan(pieces, 'vertical'), plan(pieces, 'vertical'));
});
test('grain: a locked piece is not turned to fit the half', () => {
  const sheet = { ...SHEET, hasGrain: true, grainOrientation: 'vertical' };
  const result = optimizeCutting2D([FULL, { id: 'a', height: 100, width: 180, quantity: 1, grain: 'vertical' }], [sheet], { halfLastPanel: 'horizontal' });
  const placed = result.sheets[3].pieces.find((p) => p.pieceId === 'a_0');
  assert.ok(placed, 'it fits the 139 x 208 half as typed');
  assert.equal(placed.rotated, false);
  // Vertical half (104 wide): it would only fit turned, so it is listed instead.
  const vertical = optimizeCutting2D([FULL, { id: 'a', height: 100, width: 180, quantity: 1, grain: 'vertical' }], [sheet], { halfLastPanel: 'vertical' });
  assert.equal(vertical.unplacedPieces[0].unplacedReasonCode, 'half_panel');
});
```

- [ ] **Step 2 : lancer, voir l'échec** — `node --test tests/optimizer-half-panel.test.js`.
- [ ] **Step 3 : types.** Ajouter les champs de « Produces ». `buildSheetResult` : `...(sheet.half ? { half: sheet.half } : {})`.
- [ ] **Step 4 : écrire `withHalfLastPanel(plan: PlanCandidate, items: ExpandedPiece[], fullSheet: Sheet, cut: HalfCut, options: OptimizationOptions, defaultMaterial: MaterialType): PlanCandidate`** dans `binpacking.ts`, près de `renumberPlan`. Ce que la signature et les tests ne fixent pas :
  - `plan.sheets.length === 0` → rendre `plan`.
  - Demi : `{ ...fullSheet, ...halfPanelSize(fullSheet, cut), half: cut }` (marge, lame, ramage, matériau, nom et couleur du panneau).
  - Pièces à reposer : celles de la dernière feuille, retrouvées dans `items` par `id` **et** `originalIndex`, chaque élément pris une seule fois.
  - Pour chaque stratégie de `[...PACKING_STRATEGIES, ...FILLED_BAND_STRATEGIES]`, dans cet ordre : `packSheetWithStrategy(àReposer, demi, stratégie, N − 1, premierNuméro)`, `premierNuméro` étant le plus petit `pieceNumber` de la dernière feuille. Garder le candidat qui laisse le moins de pièces (`remaining.length`), puis la plus grande `usedArea`, puis le premier.
  - Candidat sans aucune pièce : plan = les N − 1 premières feuilles, sans dernière feuille.
  - Pièces restantes : `{ ...item, unplacedReasonCode: 'half_panel', unplacedReason: UNPLACED_REASON_TEXT.half_panel }`, ajoutées après `plan.unplacedPieces` (qui gardent leur motif).
  - `totalAreaUsed` et `totalAreaAvailable` : ceux de `plan`, moins la dernière feuille entière, plus le demi.
- [ ] **Step 5 : brancher dans `optimizeCutting2D`**, juste après le calcul de `finalPlan` : appliquer `withHalfLastPanel` quand `isHalfCut(mergedOptions.halfLastPanel) && !handleSheet && sheets.length === 1`. Dans l'objet rendu : `halfPanel` quand la dernière feuille du plan porte `half` (`sheetIndex`, sa `width`, sa `height`, `cut`).
- [ ] **Step 6 : lancer** — le nouveau fichier passe ; puis `node --test tests/optimizer-regression.test.js tests/remnant-whole.test.js tests/optimizer-handle-panel.test.js tests/optimizer-no-handle-pieces.test.js tests/offcuts-regression.test.js` : inchangés.
- [ ] **Step 7 : commit** — `feat(demi-panneau): le moteur repose le dernier panneau sur un demi`.

---

### Task 3 : le demi coûte la moitié du panneau

**Files:**
- Modify: `src/lib/costing.ts:60-79` (`SheetCostLine`), `src/lib/cost-detail.ts`, `src/lib/cutting/binpacking.ts` (`sheetCostLines` dans `optimizeCutting2D`, `repriceCostingInput` ligne 355), `src/lib/exports/pdf-schema.ts` (`SheetCostLineSchema`)
- Test: `tests/half-panel-price.test.js`

**Interfaces:**
- Consumes: `halfPanelPrice` (Task 1), `SheetResult.half` (Task 2).
- Produces:
  - `SheetCostLine.half?: boolean` (affichage et recalcul du prix ; présent seulement quand vrai)
  - `PanelCostDetail.half?: boolean` ; `panelKey` inclut `line.half ?? null`
  - `SheetCostLineSchema` : `half: z.boolean().optional().catch(undefined)`

- [ ] **Step 1 : écrire les tests.**

```js
const pieces = [{ id: 'full', height: 278, width: 208, quantity: 3 }, { id: 'a', height: 230, width: 50, quantity: 2 }];

test('artisan price 450: three panels at 450 and a half at 225', () => {
  const result = optimizeCutting2D(pieces, [{ ...SHEET, pricePerSheet: 450 }], { halfLastPanel: 'vertical' });
  const lines = result.costingInput.material.sheets;
  assert.deepEqual(lines.map((l) => l.pricing.value), [450, 450, 450, 225]);
  assert.deepEqual(lines.map((l) => l.half), [undefined, undefined, undefined, true]);
  assert.equal(lines[3].widthCm, 104);
  assert.equal(result.costBreakdown.materialCost, 1575);
});
test('catalog price: the half is half the whole panel, not its area price, blade or not', () => {
  for (const kerf of [0, 0.3]) {
    const result = optimizeCutting2D(pieces, [{ ...SHEET, kerf }], { halfLastPanel: 'vertical' });
    const [whole, , , half] = result.costingInput.material.sheets;
    assert.equal(half.pricing.value, halfPanelPrice(whole.pricing.value));
  }
});
test('the price detail has a line for the whole panels and one for the half', () => {
  const result = optimizeCutting2D(pieces, [{ ...SHEET, pricePerSheet: 450 }], { halfLastPanel: 'vertical' });
  const { panels } = buildCostDetail(result.costingInput);
  assert.deepEqual(panels.map((p) => [p.count, p.half === true, p.total]), [[3, false, 1350], [1, true, 225]]);
});
test('a new panel price reprices the half at half of it, without a new run', () => {
  const sheet = { ...SHEET, pricePerSheet: 450 };
  const result = optimizeCutting2D(pieces, [sheet], { halfLastPanel: 'vertical' });
  const repriced = repriceCostingInput(result.costingInput, { sheet: { ...sheet, pricePerSheet: 500 } });
  assert.deepEqual(repriced.material.sheets.map((l) => l.pricing.value), [500, 500, 500, 250]);
});
test('unticked: the cost lines carry no half key', () => {
  const result = optimizeCutting2D(pieces, [SHEET], {});
  assert.ok(result.costingInput.material.sheets.every((l) => !('half' in l)));
});
test('the PDF schema keeps the half flag of a cost line', () => {
  const parsed = CostBreakdownInputSchema.parse(optimizeCutting2D(pieces, [SHEET], { halfLastPanel: 'vertical' }).costingInput);
  assert.equal(parsed.material.sheets[3].half, true);
});
```

- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : écrire.**
  - `optimizeCutting2D` : pour une feuille `half`, `pricing = { mode: 'per_sheet', value: halfPanelPrice(prix du panneau entier) }`, le prix du panneau entier venant de `sheetPricing(sheets[0], overrides, currency)` (mode `per_m2` : `value × surface du panneau entier en m²`). Ajouter `half: true` à la ligne. `widthCm`/`heightCm` : ceux du demi.
  - `repriceCostingInput` : une ligne `half` du même matériau que `prices.sheet` reçoit `{ mode: 'per_sheet', value: halfPanelPrice(sheetPricing(sheet, undefined, currency).value) }` et la couleur, comme une ligne entière.
  - `cost-detail.ts` : la clé et le champ `half`.
- [ ] **Step 4 : lancer** — puis `node --test tests/costing.test.js tests/cost-detail.test.js tests/pdf-cost-integrity.test.js tests/saved-price-change.test.js tests/artisan-prices.test.js` : inchangés.
- [ ] **Step 5 : commit** — `feat(demi-panneau): le demi-panneau est compté à la moitié du prix`.

---

### Task 4 : l'option passe par l'API et l'empreinte du calcul

**Files:**
- Modify: `src/lib/cutting/optimize-schema.ts:86-108` (bloc `options`), `src/lib/plan-inputs.ts:56-60`
- Test: `tests/half-panel-inputs.test.js`

**Interfaces:**
- Consumes: `HALF_CUTS` (Task 1), `OptimizationOptions.halfLastPanel` (Task 2).
- Produces: `options.halfLastPanel: z.enum(HALF_CUTS).optional()` dans `OptimizeSchema` ; `planInputsKey` inclut le sens seulement quand il est présent.

- [ ] **Step 1 : écrire les tests.**

```js
const base = { sheet: { width: 208, height: 278 }, pieces: [{ width: 50, height: 100 }] };
test('the API takes the two cuts and refuses anything else', () => {
  assert.equal(OptimizeSchema.parse({ ...base, options: { halfLastPanel: 'vertical' } }).options.halfLastPanel, 'vertical');
  assert.equal(OptimizeSchema.safeParse({ ...base, options: { halfLastPanel: 'diagonal' } }).success, false);
});
test('a client cannot mark a stock panel as a half', () => {
  assert.equal('half' in OptimizeSchema.parse({ ...base, sheet: { ...base.sheet, half: 'vertical' } }).sheet, false);
});
const inputs = (options) => ({ pieces: [{ height: 100, width: 50, quantity: 1 }], sheets: [{ height: 278, width: 208, kerf: 0 }], options: { ...OPTIONS_DEFAULTS, ...options }, cutMode: '2d' });
test('the plan key changes with the box and with the cut, and not for a project without it', () => {
  const none = planInputsKey(inputs({}));
  assert.equal(planInputsKey(inputs({ halfLastPanel: undefined })), none);
  assert.notEqual(planInputsKey(inputs({ halfLastPanel: 'vertical' })), none);
  assert.notEqual(planInputsKey(inputs({ halfLastPanel: 'vertical' })), planInputsKey(inputs({ halfLastPanel: 'horizontal' })));
});
test('the key of a project saved before the option is the one it had', () => {
  assert.equal(planInputsKey(inputs({})), KEY_BEFORE);
});
```

  `KEY_BEFORE` : lancer `planInputsKey(inputs({}))` **avant** de modifier `plan-inputs.ts` et coller la valeur obtenue dans le test.

- [ ] **Step 2 : lancer, voir l'échec** (les deux premiers et le troisième).
- [ ] **Step 3 : écrire.** `plan-inputs.ts` : `...(options.halfLastPanel ? ['half', options.halfLastPanel] : [])` à la fin de `optionKey`, avec le commentaire « Only when ticked » des lignes voisines.
- [ ] **Step 4 : lancer** — puis `node --test tests/optimize-api-schema.test.js tests/plan-shortcut.test.js tests/outdated-handle-plan.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau): l'option passe par l'API et l'empreinte du calcul`.

---

### Task 5 : la case, le choix du sens et le plan à l'écran

**Files:**
- Create: `src/components/atelier/HalfPanelChoice.tsx`, `src/lib/panel-count-label.ts`
- Modify: `src/app/(site)/atelier/page.tsx` (bloc du panneau lignes 2480-2545 ; alerte des pièces non placées lignes 2887-2912 ; dessin du plan lignes 2975-3155 ; compte lignes 2854, 3456, 3469 ; détail du prix lignes 3328-3340), `src/i18n/messages/fr.ts`, `en.ts`, `ar.ts`
- Test: `tests/half-panel-ui.test.js`

**Interfaces:**
- Consumes: `HalfCut`, `halfPanelSize`, `panelCount` (Task 1) ; `result.halfPanel`, `unplacedReasonCode === 'half_panel'` (Task 2) ; `PanelCostDetail.half` (Task 3).
- Produces:
  - `export function panelCountLabel(t: (key: string) => string, tn: (base: string, count: number) => string, base: string, sheetsUsed: number, hasHalf: boolean): string` — sans demi : `tn(base, sheetsUsed)` ; avec demi : `tn(base + 'Half', whole)`, ou `t(base + 'HalfOnly')` quand `whole === 0`.
  - `HalfPanelChoice` : props `{ sheet: { width: number; height: number; kerf?: number }; value: HalfCut | undefined; onChange: (value: HalfCut | undefined) => void; displayUnit: DisplayUnit }`.
  - Clés i18n (les trois langues) :

| Clé | fr | en | ar |
|---|---|---|---|
| `atelier.stock.halfToggle` | Débitage avec demi-panneau | Cut with a half panel | التفصيل بنص لوح |
| `atelier.stock.halfToggleAria` | Le dernier panneau du plan est un demi-panneau | The last panel of the plan is a half panel | اللوح الأخير في المخطط نص لوح |
| `atelier.stock.halfCutAria` | Sens du demi-panneau | Direction of the half panel | اتجاه نص اللوح |
| `atelier.stock.halfHorizontal` | Horizontal | Horizontal | أفقي |
| `atelier.stock.halfVertical` | Vertical | Vertical | عمودي |
| `atelier.plan.halfPanel` | Demi-panneau | Half panel | نص لوح |
| `atelier.cost.sheetsCountHalf` | one : `{count} panneau et demi` ; many : `{count} panneaux et demi` | one et many : `{count}½ panels` | one : `لوح ونص` ; many : `{count} ألواح ونص` |
| `atelier.cost.sheetsCountHalfOnly` | un demi-panneau | half a panel | نص لوح |
| `atelier.cost.detail.halfPanel` | Demi-panneau | Half panel | نص لوح |
| `atelier.unplaced.halfPanel` | ne tient pas sur le demi-panneau | does not fit on the half panel | ما كتدخلش فنص اللوح |
| `atelier.unplaced.halfPanelHint` | Décochez « Débitage avec demi-panneau » pour les placer sur un panneau entier. | Untick “Cut with a half panel” to place them on a whole panel. | حيّد العلامة من « التفصيل بنص لوح » باش يتحطّو فلوح كامل. |

- [ ] **Step 1 : écrire les tests** (lecture du source et des catalogues, comme `tests/panel-handle-profile-ui.test.js`).
  - Chaque clé du tableau existe, non vide, dans les trois langues ; les textes arabes contiennent des lettres arabes ; les valeurs `fr` sont exactement celles du tableau.
  - `panelCountLabel` avec les vrais catalogues : fr `(4, true)` → « 3 panneaux et demi », `(2, true)` → « 1 panneau et demi », `(1, true)` → « un demi-panneau », `(4, false)` → « 4 panneaux » ; en `(4, true)` → « 3½ panels », `(1, true)` → « half a panel » ; ar `(4, true)` → « 3 ألواح ونص », `(1, true)` → « نص لوح ».
  - `HalfPanelChoice.tsx` : une case liée à `value !== undefined` avec `aria-label` `atelier.stock.halfToggleAria` ; cochée, elle appelle `onChange('vertical')` ; un `role="group"` avec `atelier.stock.halfCutAria` ; deux `button` avec `aria-pressed`, `aria-label` et `title` `atelier.stock.halfHorizontal` / `halfVertical` ; un `<svg` par bouton ; la taille vient de `halfPanelSize` ; aucun `rtl:` ni `scale-x` sur l'icône.
  - `page.tsx` : `HalfPanelChoice` est rendu sous la condition `cutMode !== '1d' && !activeSheet.hasHandleProfile` ; entre `data-testid="cut-plan-frame"` et `data-testid="cost-detail"`, le source ne contient plus `activeSheet.width` ni `activeSheet.height` (relevé de coin, `viewBox`, `aspectRatio`, `rect` de fond, bandes de profil J, masque : tous lisent `planSheetSize`) ; `page.tsx` contient `atelier.plan.halfPanel`, `atelier.unplaced.halfPanel`, `atelier.unplaced.halfPanelHint`, `atelier.cost.detail.halfPanel` ; `tn('atelier.cost.sheetsCount', result.sheetsUsed)` n'y est plus (remplacé par `panelCountLabel`).
- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : textes et `panelCountLabel`.**
- [ ] **Step 4 : `HalfPanelChoice.tsx`.** Mêmes classes que les cases et le choix du ramage du bloc panneau (lignes 2482-2511 de `page.tsx`). Sous la case cochée, deux boutons. Chaque icône : SVG de 28 px de haut, à la proportion du panneau pris debout ; contour du panneau ; trait de scie en pointillé (horizontal ou vertical) ; la moitié gardée remplie (`fill="currentColor"`, opacité 0,35), l'autre vide. Sous l'icône, la taille du demi dans l'unité choisie, avec `formatDisplayValue`, `dir="ltr"`. Bouton choisi : `bg-brand-400 text-slate-950`, comme le ramage.
- [ ] **Step 5 : `page.tsx`.**
  - Bloc panneau : `<HalfPanelChoice sheet={activeSheet} value={options.halfLastPanel} onChange={(halfLastPanel) => setOptions((prev) => ({ ...prev, halfLastPanel }))} displayUnit={displayUnit} />` après le bloc « Poignée intégrée (J) », sous la condition du test. Vérifier le nom réel du setter des options dans le fichier.
  - Dessin : `const planSheetSize = { width: currentSheet?.width ?? activeSheet.width, height: currentSheet?.height ?? activeSheet.height }` ; l'utiliser pour le cadre du plan, le relevé de coin (ligne 2980) et le masque. Sur la feuille `result.halfPanel?.sheetIndex === activeSheetIndex`, le relevé de coin commence par `t('atelier.plan.halfPanel')`.
  - Compte : `panelCountLabel(t, tn, 'atelier.cost.sheetsCount', result.sheetsUsed, !!result.halfPanel)` aux lignes 2854 et 3456 ; la tuile de la ligne 3469 affiche `½` seul, ou `${whole}½`, quand le plan a un demi.
  - Alerte des pièces non placées : pour `unplacedReasonCode === 'half_panel'`, la raison est `t('atelier.unplaced.halfPanel')` ; quand au moins une pièce a ce motif, une ligne `t('atelier.unplaced.halfPanelHint')` sous le titre.
  - Détail du prix : `panel.half ? t('atelier.cost.detail.halfPanel') : t('atelier.cost.detail.panel')`.
- [ ] **Step 6 : lancer** — puis `node --test tests/i18n-catalog.test.js tests/i18n-coverage.test.js tests/i18n-workshop-catalog.test.js tests/atelier.test.js tests/atelier-layout.test.js tests/plan-handle-profile.test.js tests/panel-handle-profile-ui.test.js` ; puis `npx tsc --noEmit` et `npm run lint` : aucune erreur nouvelle.
- [ ] **Step 7 : commit** — `feat(demi-panneau): la case, le choix du sens et le demi sur le plan`.

---

### Task 6 : le PDF dessine et compte le demi

**Files:**
- Modify: `src/lib/exports/pdf-schema.ts` (`result`), `src/app/api/export-pdf/route.ts` (lignes 88-160, 454-505, 562, 832-900 ; ligne du détail du prix vers 620), `src/lib/exports/pdf-catalog.ts`
- Test: `tests/pdf-half-panel.test.js` (suivre `tests/pdf-handle-profile.test.js` pour appeler la route et lire le PDF)

**Interfaces:**
- Consumes: `result.halfPanel` (Task 2), `SheetCostLine.half` (Task 3).
- Produces:
  - `ExportSchema.result.halfPanel` : `z.object({ sheetIndex: z.number().int().nonnegative().max(100), width: geometryValue(), height: geometryValue(), cut: z.enum(['horizontal', 'vertical']) }).optional().catch(undefined)`
  - `pdf-catalog` (trois langues) : `schema.halfPanelLabel` (« Demi-panneau » / « Half panel » / « نص لوح ») et `panelsUsed.halfPanelReference` (mêmes textes).

- [ ] **Step 1 : écrire les tests.** Charge utile : `buildPdfPayload('Test', SHEET, pieces, optimizeCutting2D(pieces, [SHEET], { halfLastPanel: 'vertical' }))` avec les pièces de la Task 3 (3 panneaux entiers et un demi).
  - Le schéma garde `halfPanel` ; une valeur abîmée (`{ sheetIndex: 'x' }`) se lit comme absente et la route répond 200.
  - Le texte du PDF contient « Demi-panneau » et « 278 × 104 » ; le tableau des panneaux a une ligne « 278 × 208 » de quantité 3 et une ligne du demi de quantité 1 ; le récapitulatif affiche « 3,5 » panneaux (fr), « 3.5 » (en).
  - Surface totale : `3 × 5,7824 + 2,8912 = 20,24 m²` dans le tableau des panneaux.
  - Deux feuilles au même dessin, l'une entière et l'autre demi (une seule pièce 100 × 50 sur chacune, résultat construit à la main) : deux pages de schéma, pas une page « 2 exemplaires ».
  - Sans `halfPanel` : le PDF du même plan calculé case décochée est celui d'aujourd'hui (même texte extrait qu'avant la modification, à relever avant de toucher la route).
  - Le total « matière » du PDF est celui de `computeCostBreakdown(result.costingInput)`.
- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : écrire.** Dans la route, `const sizeOfSheet = (index: number) => (halfPanel && index === halfPanel.sheetIndex ? halfPanel : sheet)`.
  - `totalSheetsAreaM2` : somme des surfaces de chaque feuille.
  - Signature d'un dessin : préfixée de `half|` pour la feuille du demi ; son taux de chute se calcule sur sa propre surface.
  - Tableau des panneaux : ligne des panneaux entiers (quantité `sheetsUsed − 1`, omise à 0) et ligne du demi (référence `halfPanelReference`, sa taille, quantité 1).
  - Lignes des plans de coupe et en-tête de la page de schéma : la taille de la feuille du dessin ; `halfPanelLabel` sur l'en-tête du demi, à la place de la mention J.
  - Totaux et récapitulatif : `sheetsUsed − 0,5` écrit par `fmtNumber(…, 1)` (virgule en français, point sinon) quand le plan a un demi.
  - Échelle et cadre du dessin : la taille de la feuille du dessin.
  - Détail du prix : « Demi-panneau » pour une ligne `half`.
- [ ] **Step 4 : lancer** — puis `node --test tests/export-pdf-route.test.js tests/export-pdf-atelier.test.js tests/pdf-handle-profile.test.js tests/pdf-artifact.test.js tests/pdf-catalog.test.js tests/pdf-payload.test.js tests/pdf-cost-integrity.test.js tests/pdf-bidi.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau): le PDF dessine et compte le demi-panneau`.

---

### Task 7 : projet enregistré, historique et devis

**Files:**
- Modify: `src/lib/projects/restore.ts`, `src/lib/projects/history-row.ts:17-99`, `src/components/history/history-list.tsx:53`, `src/components/history/HistoryCards.tsx:110`, `src/components/history/HistoryTable.tsx:162`, `src/i18n/messages/{fr,en,ar}.ts` ; `src/lib/quotation-items.ts` seulement si le test le demande
- Test: `tests/half-panel-saved.test.js`

**Interfaces:**
- Consumes: `result.halfPanel`, `SheetResult.half` (Task 2) ; `panelCountLabel` (Task 5).
- Produces: `HistoryRow.halfPanel: boolean` ; clés `historyPage.sheetsUsedHalf` (fr one `{count} feuille et demie`, many `{count} feuilles et demie` ; en `{count}½ sheets` ; ar one `لوح ونص`, many `{count} ألواح ونص`) et `historyPage.sheetsUsedHalfOnly` (« une demi-feuille » / « half a sheet » / « نص لوح »).

- [ ] **Step 1 : écrire les tests.**
  - `pickRestorableResult` sur un résultat avec demi (passé par `JSON.parse(JSON.stringify(...))`) : il rend un plan qui garde `halfPanel`, la taille 104 × 278 et `half` de sa dernière feuille, et les pièces `half_panel` non placées.
  - Un `halfPanel` abîmé dans un enregistrement (`sheetIndex` hors des feuilles, tailles non finies) : le plan revient sans `halfPanel`, jamais une erreur.
  - `toHistoryRow` : `halfPanel === true` pour un projet dont `options_json.result.halfPanel` est un objet, `false` sinon.
  - `panelCountLabel(t, tn, 'historyPage.sheetsUsed', 4, true)` → « 3 feuilles et demie » (fr).
  - Source : `HistoryCards.tsx` et `HistoryTable.tsx` appellent `panelCountLabel` avec `historyPage.sheetsUsed`.
  - Les options d'un projet enregistré : la charge utile d'enregistrement (voir `tests/project-history-persistence.test.js` pour la construire) garde `options.halfLastPanel`, et la restauration le rend.
  - Devis : `tests/quotation-items.test.js` montre comment les lignes du devis sont construites ; avec le `costingInput` de la Task 3 (prix 450), le devis compte 1 575 pour la matière et nomme le demi.
- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : écrire.** Ce qui manque seulement : `restore.ts` laisse passer `halfPanel` validé ; `history-row.ts`, `history-list.tsx` et les deux vues ; les textes ; le devis si son test échoue.
- [ ] **Step 4 : lancer** — puis `node --test tests/project-restore.test.js tests/history-row.test.js tests/history-views.test.js tests/project-history-persistence.test.js tests/quotation-items.test.js tests/atelier-draft.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau): le demi-panneau revient avec le projet enregistré, dans l'historique et le devis`.

---

### Task 8 : vérification d'ensemble et PR

- [ ] **Step 1 : tous les tests** — `npm run test:node` dans le worktree. Relever les échecs et les comparer à ceux de `main` (10 attendus, fins de ligne). Aucun échec nouveau.
- [ ] **Step 2 : types, lint, build** — `npx tsc --noEmit`, `npm run lint`, `npm run build` (le build Vercel échoue sur une variable inutilisée).
- [ ] **Step 3 : durée** — mesurer `optimizeCutting2D` sur un débitage de 500 pièces, case décochée puis cochée : l'écart reste sous 5 %.
- [ ] **Step 4 : fins de ligne** — `git diff --stat origin/main` : aucun fichier entièrement réécrit.
- [ ] **Step 5 : PR** — vérifier qu'aucune PR de la branche n'est fusionnée, pousser, ouvrir la PR vers `main`. Le corps dit : ce que voit l'atelier (case, deux sens, « 3 panneaux et demi », moitié du prix, pièces qui ne tiennent pas listées), ce qui n'est pas dedans (panneau J : plan suivant), la limite assumée (pas d'échange de pièces entre les panneaux entiers et le demi), et comment l'essayer sur l'aperçu. Terminer par `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
