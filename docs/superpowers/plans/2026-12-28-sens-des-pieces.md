# Sens des pièces Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trois boutons au-dessus du plan de l'atelier (Optimisé, Vertical, Horizontal) qui refont le plan avec le grand côté des pièces dans le sens choisi.

**Architecture:** Le sens est une option du calcul. `optimizeCutting2D` couche ou relève les pièces libres et bloque leur rotation avant la recherche, puis libère les pièces si le sens en laisse de côté. La page relance le calcul depuis le rendu qui suit le clic, sans jamais accepter de débit, et garde en mémoire les plans déjà calculés pour la même liste.

**Tech Stack:** Next.js 14, TypeScript, zod, node:test.

**Spec:** `docs/superpowers/specs/2026-12-28-sens-des-pieces-design.md`

## Global Constraints

- Une seule PR vers `main`, branche `feat/sens-des-bandes`. Vérifier avant chaque push que la PR n'est pas fusionnée.
- Sans le choix : aucun plan, prix ni empreinte de calcul ne change.
- Un clic sur un sens ne prend jamais de crédit : `onlyIfCovered: true`.
- Le réglage d'une pièce (ramage, `rotatable: false`) et celui du débitage (`grainDirection`) passent avant le sens.
- Panneau J et mode 1D : boutons absents, option ignorée par le calcul.
- Textes simples dans `fr`, `en`, `ar`. Pas de nombre de crédits dans les textes.
- `git diff --stat` avant chaque commit (fins de ligne).

## Review Focus

1. Prix du panneau ou des chants changé entre deux clics : le plan remis à l'écran doit avoir le prix actuel. → Task 4
2. Pièce modifiée après le plan, puis clic sur un sens : pas de calcul, pas de débit, avis « plan à recalculer ». → Task 3
3. Aperçu gratuit d'un lien WhatsApp : revenir à « Optimisé » ne doit pas transformer l'aperçu en plan payé. → Task 4
4. Stock limité ou « une seule feuille » : une pièce que le sens empêche d'entrer doit être placée en tournant. → Task 1
5. Pièce laissée de côté : l'alerte montre ses mesures tapées, pas ses mesures tournées. → Task 1

---

### Task 1 : le calcul

**Files:** Modify `src/lib/cutting/binpacking.ts` ; Test `tests/piece-direction-calc.test.js`

**Interfaces:**
- Produces: `PIECE_DIRECTIONS = ['vertical', 'horizontal'] as const`, `type PieceDirection`, `isPieceDirection(value: unknown): value is PieceDirection`, `OptimizationOptions.pieceDirection?: PieceDirection`, `pieceMayTurn(piece: Piece, panelGrain: 'vertical' | 'horizontal' | null, globalGrain: boolean): boolean` (utilisée par `expandPieces`).

- [ ] **Step 1 : tests.** Panneau 278 × 208, lame 0,3 cm.
  - `vertical` : pour les deux listes `tests/fixtures/benchmarks`, chaque pièce posée a `height >= width` quand son grand côté ≤ 278 ; `horizontal` : `width >= height` quand son grand côté ≤ 208.
  - 244 × 44 en `horizontal` : posée, `height === 244`.
  - Pièces `grain: 'vertical'`, `rotatable: false`, option `grainDirection`, panneau `hasGrain` : même résultat que sans le sens (`deepEqual` des `placedPieces`).
  - Panneau J (`hasHandleProfile`) : `deepEqual` avec et sans le sens.
  - Pièce couchée par le sens : `rotated === true`, `originalHeight` et `originalWidth` tels que tapés.
  - Stock limité, une seule chute 60 × 200 (`height: 60, width: 200, quantity: 1`) et une pièce 150 × 50 en `vertical`, avec un panneau principal 278 × 208 en quantité 1 déjà rempli par une pièce 278 × 208 : rien de non placé.
  - `singleSheetOnly` avec trop de pièces : jamais plus de non placées qu'en Optimisé, et leurs `height`/`width` sont ceux tapés.
  - 60 listes au hasard (générateur à graine fixe) × 2 sens : aucun chevauchement, aucune sortie du panneau, pièces posées + non placées = pièces demandées, jamais plus de non placées qu'en Optimisé.
- [ ] **Step 2 :** `node --test tests/piece-direction-calc.test.js`. Expected: échec (le sens est ignoré).
- [ ] **Step 3 : code.** `ExpandedPiece.turned?: true` pour une pièce relevée ou couchée avant la recherche ; les trois packers écrivent `rotated: placement.rotated !== (item.turned === true)`. Essais dans l'ordre, on garde le moins de pièces non placées et le premier à égalité : pièces alignées ; mêmes pièces, celles restées de côté libérées ; toutes libres. Les deux derniers seulement si une pièce bloquée par le sens reste non placée. Une pièce non placée reprend ses mesures.
- [ ] **Step 4 :** même commande, puis `node --test tests/optimizer-*.test.js tests/remnant-whole.test.js tests/cut-instructions.test.js`. Expected: vert.
- [ ] **Step 5 :** commit `feat(calcul): sens des pièces, vertical ou horizontal`.

### Task 2 : le réglage voyage avec le projet

**Files:** Modify `src/lib/cutting/optimize-schema.ts`, `src/lib/plan-inputs.ts`, `src/lib/projects/restore.ts` ; Test `tests/piece-direction-saved.test.js`

**Interfaces:** Consumes `PIECE_DIRECTIONS`, `isPieceDirection` (Task 1).

- [ ] **Step 1 : tests.** `OptimizeSchema` accepte les deux sens et refuse `'diagonal'` ; `planInputsKey` identique avec `pieceDirection` absent ou `undefined`, différente pour chaque sens ; `restoredOptions(current, saved)` : le sens enregistré revient, un projet sans sens (ou avec une valeur abîmée) revient sans la clé même si l'écran en avait un.
- [ ] **Step 2 :** `node --test tests/piece-direction-saved.test.js`. Expected: échec.
- [ ] **Step 3 : code.** Même traitement que `halfLastPanel` dans les trois fichiers.
- [ ] **Step 4 :** même commande et `node --test tests/half-panel-saved.test.js tests/plan-shortcut.test.js tests/optimize-api-schema.test.js`. Expected: vert.
- [ ] **Step 5 :** commit `feat(projets): le sens des pièces est gardé avec le projet`.

### Task 3 : les boutons

**Files:** Create `src/lib/piece-direction.ts`, `src/components/atelier/PieceDirection.tsx` ; Modify `src/i18n/messages/{fr,en,ar}.ts` ; Test `tests/piece-direction-ui.test.js`

**Interfaces:**
- Produces:
  - `type DirectionChoice = 'optimised' | PieceDirection`
  - `directionState(input: { cutMode; pieces; sheets; options }): 'hidden' | 'locked' | 'open'`
  - `optionsWithDirection(options, choice: DirectionChoice): OptimizationOptions` (sans la clé pour `optimised`)
  - `directionStep(input: { planKey: string | null; keyOf: (choice: DirectionChoice) => string; choice: DirectionChoice; remembered: boolean }): 'none' | 'recall' | 'run' | 'wait'`
  - `createPlanMemory()` : `remember(pieces, key, plan, shown)`, `recall(pieces, key)` → `{ plan, shown } | null` ; vidée quand `pieces` n'est plus le même tableau.
  - `PieceDirectionPicker({ state, value, busy, panels, optimisedPanels, onChange })`
- [ ] **Step 1 : tests.** `directionState` : 1D et J → `hidden` ; toutes les pièces fixées → `locked` ; une seule libre → `open`. `directionStep` : clé du choix = `planKey` → `none` ; plan gardé → `recall` ; `planKey` est la clé d'un autre sens de la même liste → `run` ; sinon → `wait`. Rendu dans les trois langues : `aria-pressed` sur le choix, deux boutons `disabled` et la phrase quand `locked`, tous `disabled` quand `busy`, les trois phrases de comparaison, aucune phrase en Optimisé ou sans `optimisedPanels`.
- [ ] **Step 2 :** `node --test tests/piece-direction-ui.test.js`. Expected: échec.
- [ ] **Step 3 : code et textes** (`atelier.direction.*`). Français : « Sens des pièces », « Optimisé », « Vertical », « Horizontal », « {choice} : {panels}, autant qu'en Optimisé », « {choice} : {panels}, {count} de plus qu'en Optimisé », « {choice} : {panels}, {count} de moins qu'en Optimisé », « Le ramage fixe déjà le sens des pièces ».
- [ ] **Step 4 :** même commande et `node --test tests/i18n-*.test.js`. Expected: vert, hors échecs déjà connus sur `main`.
- [ ] **Step 5 :** commit `feat(atelier): boutons du sens des pièces`.

### Task 4 : la page

**Files:** Modify `src/app/(site)/atelier/page.tsx`, `tests/photo-auto-plan.test.js` (motifs de lecture du source seulement) ; Test `tests/piece-direction-page.test.js`

**Interfaces:** Consumes tout ce que Task 3 produit.

- [ ] **Step 1 : tests** (lecture du source, comme `tests/photo-auto-plan.test.js`) : les boutons sont avant la carte du plan ; le clic change l'option puis le calcul part d'un effet ; le calcul d'un sens envoie `onlyIfCovered` et se tait sur 409 et 401 ; un échec remet l'ancien choix ; un aperçu WhatsApp n'est jamais gardé en mémoire ; un plan repris est enregistré et n'est repris que si les prix sont ceux de l'écran ; un nouveau travail revient en Optimisé.
- [ ] **Step 2 :** `node --test tests/piece-direction-page.test.js`. Expected: échec.
- [ ] **Step 3 : code.**
- [ ] **Step 4 :** suite complète en 3 parties : `node --test --test-timeout=90000 --test-shard=N/3 tests/*.test.js`, et `npx tsc --noEmit`. Expected: les 12 échecs connus sur `main`, aucun nouveau.
- [ ] **Step 5 :** commit `feat(atelier): choisir le sens des pièces au-dessus du plan`.
