# Pièces sans poignée sur un panneau à poignée J : plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objectif :** sur un panneau J, une pièce marquée « sans poignée » est coupée dans la zone libre, hors des deux profils, au lieu d'être posée contre un profil. La largeur du profil est réglable sur le panneau (3 cm par défaut). La lecture photo lit la colonne de poignée.

**Architecture :**
- **Deux nouveaux champs d'entrée :** `Piece.noHandle` et `Sheet.handleProfileWidth`. Ils circulent comme `hasHandleProfile` le fait déjà : panneaux enregistrés (migration 025 avec lecture de repli), formulaire, carte de l'atelier, schéma `/api/optimize`, empreinte du calcul.
- **Le calcul J actuel ne change pas** pour les pièces avec poignée. Les pièces sans poignée passent ensuite :
  - d'abord dans les rectangles libres des feuilles J ouvertes, rognés hors des profils, avec le placeur par rectangles libres existant ;
  - puis sur des feuilles en plus, calculées par la recherche ordinaire sur une feuille virtuelle sans les profils.
- **Le plan J porte `handleProfileWidth`** au niveau du résultat. L'écran et le PDF s'en servent pour reconnaître une feuille J et dessiner les profils à la bonne largeur.

**Tech :** Next.js 14, TypeScript, Supabase (migration SQL collée à la main), tests `node:test` en JavaScript avec `loadTsModule` (`tests/helpers/load-ts-module`), jsPDF.

**Spec :** `docs/superpowers/specs/2026-12-03-pieces-sans-poignee-design.md`, qui prolonge `docs/superpowers/specs/2026-12-02-panneau-poignee-integree-design.md`. Lire les deux avant chaque tâche.

## Contraintes globales

- **Notations :** W = `sheet.width`, H = `sheet.height`, p = largeur de profil (cm), k = `kerf`, m = `margin`. Les profils sont en x ∈ [0, p] et x ∈ [W − p, W].
- **Largeur de profil :** `DEFAULT_HANDLE_PROFILE_WIDTH_CM = 3`. Valeur valide : 0,5 ≤ p ≤ 10 **et** p < W / 2. Une valeur absente ou invalide arrivée jusqu'au calcul vaut 3.
- **Pièce sans poignée :** jamais x < p, jamais x + largeur > W − p. Côté rogné, la limite de la zone utile est p + k (côté gauche) et W − p − k (côté droit).
- **Pièce avec poignée** (`noHandle` absent ou faux) : placement, rotation et chant exactement comme aujourd'hui.
- **Non-régression stricte :**
  - plan J sans aucune pièce `noHandle` : identique à aujourd'hui, au `deepEqual` près, sauf le nouveau champ `handleProfileWidth` du résultat ;
  - plan de panneau ordinaire : identique, avec ou sans `noHandle` sur les pièces.
- **Empreinte du calcul** (`planInputsKey`) : inchangée pour tout projet qui n'a ni `noHandle: true` ni `handleProfileWidth`. Les nouveaux éléments ne sont ajoutés à la clé que lorsqu'ils sont présents, comme `hasHandleProfile` aujourd'hui.
- **Migration :** **025**. La v1 a laissé deux fichiers 024, on ne les renomme pas. Le site déployé avant la migration doit marcher : lecture et écriture de repli sans la colonne, sur le modèle exact de `has_handle_profile`.
- **Lecture photo :** le prompt `SYSTEM_PROMPT` sert à toutes les lectures, celles du site et de WhatsApp, en production. On ne touche pas aux règles existantes (cotes, quantité, chants) : on **ajoute** un paragraphe et un champ facultatif.
- **Textes en fr, en et ar.** L'arabe est en darija, en mots simples. Les clés sont les mêmes dans les trois catalogues.
- **Fins de ligne :** `git diff --stat` avant chaque commit. Un fichier LF ne doit pas passer en CRLF.
- **Tests :** `npm run test:node` a 8 échecs connus sur `main` : `claims-audit`, `credits-policy:628`, `i18n-catalog:56`, `i18n-secondary-catalog:119` et `:134`, `i18n-workshop-catalog:170`, `:185` et `:239`. Aucun autre échec n'est admis.
- **PR :**
  - deux PR, chacune visant `main`, la seconde ouverte seulement après le merge de la première (pas de PR empilées) ;
  - PR 1 = tâches 1 à 3 (données, calcul, affichage), PR 2 = tâches 4 et 5 (saisie, lecture photo). Dans cet ordre, la production n'a jamais un bouton qui ne fait rien ;
  - la PR 1 contient la migration 025 ; le propriétaire peut l'appliquer avant ou après le merge, grâce à la lecture de repli.

## Points d'attention pour la revue

1. **Bande unique à gauche :** la zone du milieu va jusqu'au bord droit (x = W). Elle doit être rognée à W − p − k, sinon une pièce sans poignée mord dans le profil droit. *Test en tâche 2.*
2. **Bout de bande gauche** (rectangle libre de x = 0 à wL sous la dernière pièce à poignée) : il touche le profil gauche, donc rogné à p + k ; s'il devient trop étroit, il disparaît. *Test en tâche 2.*
3. **Projet de pièces sans poignée seulement** (aucune pièce à poignée) : aucun plantage. Toutes les feuilles sont des feuilles en plus, chacune avec ses deux coupes de profil, et le plan porte `handleProfileWidth`. *Test en tâche 2, affichage en tâche 3.*
4. **« Une seule feuille » avec des pièces des deux sortes :** le total des feuilles ne dépasse jamais 1. Les pièces sans poignée qui ne tiennent pas dans la zone libre de cette feuille sont non placées, sans motif. *Test en tâche 2.*
5. **Lecture photo d'une fiche ordinaire** (sans colonne de poignée), et d'une fiche dont la colonne de poignée est toute vide : aucune pièce `noHandle`. *Test en tâche 5.*

---

## PR 1 : données, calcul, affichage

### Task 1: les champs `noHandle` et `handleProfileWidth`, de la base jusqu'au calcul

**Fichiers :**
- Créer : `supabase/migrations/025_panel_handle_profile_width.sql`
- Modifier :
  - `supabase/migrations/FULL_DATABASE_SETUP.sql` ;
  - `src/lib/cutting/binpacking.ts` (`Piece.noHandle`, `Sheet.handleProfileWidth`, `OptimizationResult.handleProfileWidth`) ;
  - `src/lib/cutting/handle-panel.ts` (constante, `handleProfileWidthOf`, `isValidHandleProfileWidth`) ;
  - `src/lib/cutting/optimize-schema.ts` (pièce et feuille) ;
  - `src/lib/plan-inputs.ts` (clé de la pièce et de la feuille) ;
  - `src/lib/panel-preset-rules.ts` (`PanelPresetAttributes`, `isSamePanel`) ;
  - `src/lib/panel-presets.ts` (`PanelPreset`, `cleanPreset`) ;
  - `src/lib/panel-presets-store.ts` (row, colonnes, `toAccountPreset`, `PresetInputSchema`, `toPresetRow`, `toPresetUpdate`, `selectUserPresets`, `insertUserPresets`) ;
  - `src/app/api/panel-presets/[id]/route.ts` (repli à l'écriture) ;
  - `src/lib/panel-form.ts` (`PanelFormValues`, `EMPTY_PANEL_FORM`, `panelToForm`, `parsePanelForm`) ;
  - `src/lib/pdf-payload.ts` (feuille transmise).
- Test : `tests/handle-no-handle-data.test.js`

**Interfaces :**
- Produit :
  - `Piece.noHandle?: boolean` ;
  - `Sheet.handleProfileWidth?: number` (cm) ;
  - `OptimizationResult.handleProfileWidth?: number` (déclaré ici, rempli en tâche 2) ;
  - dans `handle-panel.ts` :
    - `DEFAULT_HANDLE_PROFILE_WIDTH_CM = 3` ;
    - `isValidHandleProfileWidth(value: number, panelWidth: number): boolean` ;
    - `handleProfileWidthOf(sheet: { width: number; handleProfileWidth?: number | null }): number`, qui rend la valeur si elle est valide, sinon 3 ;
  - `PanelPreset.handleProfileWidth?: number`, `AccountPanelPreset.handleProfileWidth?: number` ;
  - `PanelFormValues.handleProfileWidth: string` (texte du champ, dans l'unité du formulaire ; `''` = défaut).

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/handle-no-handle-data.test.js`)

```js
test('profile width: default, bounds, fallback', ...)
  // handleProfileWidthOf({width:120.1}) === 3
  // handleProfileWidthOf({width:120.1, handleProfileWidth:5}) === 5
  // handleProfileWidthOf({width:120.1, handleProfileWidth:0.4}) === 3 ; (…, 11) === 3
  // handleProfileWidthOf({width:8, handleProfileWidth:4}) === 3   (4 is not < 8/2)
  // isValidHandleProfileWidth(0.5,120) true ; (10,120) true ; (10.01,120) false ; (3,6) false
test('optimize schema keeps noHandle on a piece and handleProfileWidth on a sheet', ...)
  // a piece {…, noHandle:true} parses with noHandle === true
  // a sheet {…, hasHandleProfile:true, handleProfileWidth:4} parses with handleProfileWidth === 4
  // handleProfileWidth 0 or 20 → parse fails
test('plan inputs key: unchanged without the new fields, changes with them', ...)
  // key(piece {…}) === key(piece {…, noHandle:false}) ; key(piece {…, noHandle:true}) differs
  // key(sheet {…, hasHandleProfile:true}) differs from key(sheet {…, hasHandleProfile:true, handleProfileWidth:4})
  // key(sheet without hasHandleProfile but with handleProfileWidth:4) === key(sheet without either)
test('isSamePanel: two J panels with different profile widths are two panels', ...)
  // {…, hasHandleProfile:true, handleProfileWidth:3} vs {…, hasHandleProfile:true, handleProfileWidth:4} → false
  // {…, hasHandleProfile:true} vs {…, hasHandleProfile:true, handleProfileWidth:3} → true   (absent = 3)
test('panel form round-trips the profile width in the form unit', ...)
  // parsePanelForm({…valid J, handleProfileWidth:'40'}, 'mm').preset.handleProfileWidth === 4
  // parsePanelForm({…valid J, handleProfileWidth:''}, 'cm').preset has no handleProfileWidth key
  // parsePanelForm({…valid J, handleProfileWidth:'12'}, 'cm') → an error on the profile width field
  // parsePanelForm({…valid, hasHandleProfile:false, handleProfileWidth:'4'}, 'cm').preset has no handleProfileWidth key
  // panelToForm({…, hasHandleProfile:true, handleProfileWidth:4}, 'cm').handleProfileWidth === '4'
test('account store writes and reads handle_profile_width', ...)
  // toPresetRow('u', {…J, handleProfileWidth:4}).handle_profile_width === 4
  // 'handle_profile_width' in toPresetRow('u', {…J}) === false
  // toPresetUpdate({…J}).handle_profile_width === null   (clearing is saved)
  // toAccountPreset({…row, has_handle_profile:true, handle_profile_width:4}).handleProfileWidth === 4
  // toAccountPreset({…row}) has no handleProfileWidth key
test('the account store falls back when the 025 column is missing', ...)
  // fake db: first select errors {code:'42703'}, second succeeds; the second select string
  // has 'has_handle_profile' and not 'handle_profile_width'
  // insertUserPresets with rows without a width retries without the column; with a width it does not
test('the [id] route saves without the 025 column when no width is set', ...)
  // same fake-db style as tests/panel-presets-update-route.test.js
test('the PDF payload sheet carries handleProfileWidth', ...)
test('migration 025 adds the column, additive only', ...)
  // /ALTER TABLE public\.panel_presets\s+ADD COLUMN IF NOT EXISTS handle_profile_width NUMERIC/i
  // FULL_DATABASE_SETUP.sql contains handle_profile_width
```

- [ ] **Étape 2 :** `node --test tests/handle-no-handle-data.test.js`. Résultat attendu : ÉCHEC (champs et fonctions absents).

- [ ] **Étape 3 : implémenter**
  - **Migration 025 :** même en-tête que `024_panel_handle_profile.sql` (date 2026-12-03, demande d'un client, « Additive only »), puis la seule instruction `ALTER TABLE public.panel_presets ADD COLUMN IF NOT EXISTS handle_profile_width NUMERIC;`, et les requêtes de vérification en commentaire.
  - **Store :** même chaîne que pour 024, avec un niveau de plus.
    - `PRESET_COLUMNS` = `HANDLE_PRESET_COLUMNS` + `handle_profile_width`, où `HANDLE_PRESET_COLUMNS` est l'ancien `PRESET_COLUMNS` ;
    - lecture : `PRESET_COLUMNS`, puis `HANDLE_PRESET_COLUMNS`, puis les niveaux actuels, en passant au suivant seulement sur `isMissingColumnError` ;
    - insertion : colonne envoyée seulement quand la largeur est donnée ;
    - mise à jour : toujours envoyée (`null` quand vide), avec repli sans la colonne quand la valeur est `null`.
  - **`toAccountPreset` et `cleanPreset` :** `handleProfileWidth` seulement si le panneau est J et la valeur valide.
  - **`isSamePanel` :** il compare `handleProfileWidthOf` des deux panneaux quand ils sont J.
  - **`parsePanelForm` :** le champ est converti de l'unité du formulaire en cm comme les dimensions. Il est ignoré quand la case J n'est pas cochée. Une valeur non valide donne une erreur sur ce champ, avec la clé i18n `atelier.stock.handleProfileWidthError`, à créer dans les trois catalogues (fr : « Entre 0,5 et 10 cm, et moins de la moitié de la largeur du panneau. »).
  - **Empreinte :** `...(p.noHandle ? ['noHandle'] : [])` pour la pièce. Pour la feuille, `...(s.hasHandleProfile && s.handleProfileWidth != null ? [s.handleProfileWidth] : [])`, après l'élément `hasHandleProfile` existant.

- [ ] **Étape 4 :** `node --test tests/handle-no-handle-data.test.js tests/panel-handle-profile.test.js tests/panel-presets.test.js tests/panel-form.test.js tests/panel-presets-update-route.test.js`. Résultat attendu : tout passe.

- [ ] **Étape 5 :** commit `feat(panneaux): pièce sans poignée et largeur du profil J (migration 025)`.

### Task 2: le calcul des pièces sans poignée

**Fichiers :**
- Modifier :
  - `src/lib/cutting/handle-panel.ts` (fonction pure de rognage) ;
  - `src/lib/cutting/binpacking.ts` :
    - `ExpandedPiece.noHandle` et `expandPieces` ;
    - `packSheetWithFreeRects`, avec des rectangles de départ facultatifs ;
    - `runHandlePanelPlan` ;
    - `optimizeCutting2D`, qui pose `handleProfileWidth` sur le résultat.
- Test : `tests/optimizer-no-handle-pieces.test.js`

**Interfaces :**
- Consomme (tâche 1) : `Piece.noHandle`, `handleProfileWidthOf`, `OptimizationResult.handleProfileWidth`.
- Produit :
  - `clipToProfileZone(rects: HandleRect[], spec: { width: number; profileWidth: number; kerf: number }): { rect: HandleRect; source: HandleRect; clipped: boolean }[]`, dans `handle-panel.ts`. Pour chaque rectangle d'origine (`source`) :
    - côté gauche : si `x < p`, le bord gauche passe à `p + kerf` ;
    - côté droit : si `x + width > W − p`, le bord droit passe à `W − p − kerf` ;
    - `clipped` vaut vrai si l'un des deux bords a bougé ;
    - un rectangle de largeur ≤ 1e-6 après rognage est retiré ;
  - `OptimizationResult.handleProfileWidth` = `handleProfileWidthOf(handleSheet)` sur tout plan J.

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/optimizer-no-handle-pieces.test.js`)

```js
// Panneau J de référence : {height:275, width:120.1, kerf:0.4, margin:0, hasHandleProfile:true}
test('clipToProfileZone trims only rects that reach a profile', ...)
  // W=120.1, p=3, k=0.4 : {x:0,y:0,w:60,h:10} → x=3.4, w=56.6, clipped ;
  // {x:61,y:0,w:59.1,h:10} → right edge 116.7, clipped ; {x:10,w:50} → unchanged, not clipped ;
  // {x:0,w:3.2} → removed
test('no noHandle piece: the J plan is unchanged', ...)
  // deepEqual(optimizeCutting2D(handlePieces, [jSheet]) without handleProfileWidth key,
  //           snapshot captured from the code BEFORE this task)   — capture the snapshot first
test('plain panel: noHandle changes nothing', ...)
  // deepEqual(plan(pieces with noHandle:true, plain sheet), plan(same pieces without it, plain sheet))
test('a noHandle piece goes into the free middle, never into a profile', ...)
  // 86.6×40 ×3 (handle, one left band, middle 40.4 → 116.7 after clipping) + 65×35 noHandle
  // → sheetsUsed === 1, the 65×35 piece has no handleSide, x >= 3 and x + width <= 117.1
test('single left band: the middle is clipped on the right profile', ...)        // review focus 1
  // 86.6×40 ×1 (handle) + 100×70 noHandle (rotatable) → placed, x + width <= 120.1 - 3
test('band-end offcut is clipped on the left profile', ...)                      // review focus 2
  // fuzz below covers it; plus one case where only the band end fits: assert x >= 3.4
test('noHandle pieces only: every sheet is an extra sheet with two profile rips', ...)  // review focus 3
  // 161×61 + 7×263.2 (grain 'none') noHandle only → no crash, result.handleProfileWidth === 3,
  // each sheet has two vertical cuts of length 275, pieces inside [3.4, 116.7]
  // 7×263.2 is placed turned (263.2 along the height)
test('a noHandle piece that does not fit the middle opens an extra sheet', ...)
  // left and right bands full, 161×61 noHandle → sheetsUsed === 2, the second sheet holds it
test('singleSheetOnly never exceeds one sheet', ...)                             // review focus 4
  // handle pieces filling sheet 1 + a noHandle piece that does not fit → sheetsUsed === 1,
  // the noHandle piece is unplaced without unplacedReasonCode
test('profile width 5 narrows the usable zone', ...)
  // jSheet {…, handleProfileWidth:5}: every noHandle piece x >= 5 and x + w <= 115.1 ;
  // result.handleProfileWidth === 5
test('noHandle piece keeps its four edges', ...)
  // edges {left,right,top,bottom all true} on a noHandle piece → placed piece edges unchanged ;
  // costingInput edge total === uncounted edges total === piece-list total (same helpers as v1 tests)
test('noHandle piece follows the ordinary grain rule', ...)
  // grained J panel, noHandle 7×263.2 without grain setting → unplaced oversize ;
  // same with grain 'none' → placed turned
test('fuzz: 2000 random J plans', ...)
  // seeded random pieces (mix of handle / noHandle, kerf 0..0.5, margin 0..1, p 0.5..10):
  // no overlap; every piece inside the sheet; handle pieces touch x=0 or x=W;
  // noHandle pieces inside [p, W − p]
```

- [ ] **Étape 2 :** capturer l'instantané « avant » (étape du test de non-régression) sur le code actuel, puis `node --test tests/optimizer-no-handle-pieces.test.js`. Résultat attendu : ÉCHEC.

- [ ] **Étape 3 : implémenter**
  - **`expandPieces` :**
    - l'interdiction de tourner et l'oubli du ramage de la pièce sur un panneau J ne s'appliquent qu'aux pièces avec poignée (`handleSheet && !p.noHandle`) ;
    - une pièce sans poignée est développée comme sur un panneau ordinaire. `panelGrainFor` rend déjà « vertical » pour un panneau J avec ramage ;
    - `ExpandedPiece.noHandle` est recopié.
  - **`packSheetWithFreeRects` :** un paramètre final facultatif `initialFreeRects?: FreeRect[]`. Absent, la fonction se comporte exactement comme aujourd'hui.
  - **`runHandlePanelPlan` :**
    1. Séparer les pièces avec et sans poignée. S'il n'y a aucune pièce sans poignée, renvoyer exactement le plan actuel.
    2. Pièces avec poignée : `layoutHandleSheets` comme aujourd'hui.
    3. Remplir chaque feuille ouverte, dans l'ordre :
       - prendre `clipToProfileZone(laid.freeRects, …)`, en bornant aussi y à [m, H − m] ;
       - essayer chaque stratégie de `PACKING_STRATEGIES` avec `packSheetWithFreeRects(…, initialFreeRects)` ;
       - garder la stratégie qui place la plus grande surface ; à égalité, la première ;
       - **chutes de la feuille :** les rectangles d'origine qui n'ont reçu aucune pièce restent tels quels (non rognés). Pour les rectangles rognés qui ont reçu une pièce, on garde les restes donnés par le placeur ;
       - **coupes :** celles du placeur, plus, pour chaque rectangle `clipped` qui a reçu une pièce, une coupe `vertical` de la hauteur du rectangle ;
       - `usedArea` reçoit la surface des pièces ajoutées.
    4. Pièces sans poignée restantes :
       - faire la recherche ordinaire `runStrategySearch` sur la feuille virtuelle `{ …sheet, hasHandleProfile: false, width: W − 2 × (p + k) }`, avec la marge sur ses quatre côtés ;
       - décaler ensuite de `p + k` en x les pièces, les chutes et les rectangles ;
       - rendre aux feuilles leur largeur réelle `W`, et recalculer `wasteRate` et `totalAreaAvailable` sur W × H ;
       - ajouter deux coupes `vertical` de longueur H par feuille en plus ;
       - les deux bandes de profil ne sont pas des chutes ;
       - renuméroter avec `renumberPlan` après les feuilles J.
    5. `singleSheetOnly` :
       - aucune feuille en plus quand une feuille J est déjà ouverte ;
       - sinon une seule feuille au total ;
       - les pièces restantes sont non placées, sans motif.
    6. Les pièces sans poignée gardent leurs chants (pas de `handleSideEdges`) et n'ont pas de `handleSide`.
  - **`optimizeCutting2D` :** dans la branche J, poser `handleProfileWidth: handleProfileWidthOf(handleSheet)` sur le résultat final.

- [ ] **Étape 4 :**
  - `node --test tests/optimizer-no-handle-pieces.test.js tests/optimizer-handle-panel.test.js tests/handle-panel-layout.test.js tests/optimizer-panel-grain.test.js tests/edge-cost-placed-pieces.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre.

- [ ] **Étape 5 :** commit `feat(calcul): pièces sans poignée hors des profils sur un panneau J`.

### Task 3: l'affichage (écran et PDF)

**Fichiers :**
- Modifier :
  - `src/lib/cutting/handle-panel.ts` (`isHandlePlanSheet`, `planProfileWidth`) ;
  - `src/app/(site)/atelier/page.tsx` (~2818-2821, ~2912) ;
  - `src/app/api/export-pdf/route.ts` (`HANDLE_PROFILE_CM`, ~872 et le dessin des bandes) ;
  - `src/lib/exports/pdf-schema.ts` (résultat) ;
  - `src/lib/pdf-payload.ts` (résultat transmis).
- Test : `tests/plan-no-handle-display.test.js`

**Interfaces :**
- Consomme (tâche 2) : `OptimizationResult.handleProfileWidth`.
- Produit (remplace la signature de la v1 ; tous les appels sont mis à jour) :
  - `isHandlePlanSheet(result: { handleProfileWidth?: number | null; placedPieces: ReadonlyArray<{ sheetIndex: number; handleSide?: HandleSide | null }> }, sheetIndex: number): boolean`, vrai si `handleProfileWidth` est présent, sinon si une pièce de la feuille a `handleSide` (anciens plans) ;
  - `planProfileWidth(result: { handleProfileWidth?: number | null }): number`, qui rend `handleProfileWidth`, sinon 1,2 (largeur dessinée par la v1).

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/plan-no-handle-display.test.js`)

```js
test('a sheet of noHandle pieces only is still a J sheet', ...)
  // isHandlePlanSheet({handleProfileWidth:3, placedPieces:[{sheetIndex:1}]}, 1) === true
  // isHandlePlanSheet({placedPieces:[{sheetIndex:0, handleSide:'left'}]}, 0) === true   (old plan)
  // isHandlePlanSheet({placedPieces:[{sheetIndex:0}]}, 0) === false
test('profile width drawn from the plan, 1.2 for an old plan', ...)
  // planProfileWidth({handleProfileWidth:5}) === 5 ; planProfileWidth({}) === 1.2
test('atelier draws the sheet bands with planProfileWidth', ...)
  // source text: the sheet-handle-profile rects use planProfileWidth(result) instead of the literal 1.2,
  // and isHandlePlanSheet is called with result (not result.placedPieces)
test('PDF: noHandle-only plan gets the mention and the bands', ...)
  // render the PDF for a plan {handleProfileWidth:3, pieces without handleSide}: mention present,
  // two bands of 3 cm drawn (same assertion style as tests/pdf-handle-profile.test.js)
test('PDF schema and payload keep handleProfileWidth', ...)
test('PDF of a plain plan is byte-identical', ...)
  // as in tests/pdf-handle-profile.test.js
```

- [ ] **Étape 2 :** `node --test tests/plan-no-handle-display.test.js`. Résultat attendu : ÉCHEC.

- [ ] **Étape 3 : implémenter**
  - **Bandes de feuille :** largeur `planProfileWidth(result)` à l'écran et dans le PDF.
  - **Trait sur chaque pièce à poignée :** il reste à 1,2 cm.
  - **Schéma PDF :** `handleProfileWidth` du résultat accepté en facultatif, avec `.catch(undefined)` comme `handleSide`.

- [ ] **Étape 4 :**
  - `node --test tests/plan-no-handle-display.test.js tests/plan-handle-profile.test.js tests/pdf-handle-profile.test.js tests/export-pdf-atelier.test.js tests/pdf-payload.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre ;
  - `npm run test:node` ne doit montrer que les 8 échecs connus.

- [ ] **Étape 5 :** commit `feat(plan, pdf): feuilles J reconnues par le plan, profil à sa vraie largeur`.

---

## PR 2 : saisie et lecture photo

### Task 4: le bouton poignée sur la ligne de pièce, et la largeur du profil sur le panneau

**Fichiers :**
- Modifier :
  - `src/components/PiecesManager.tsx` (prop `handlePanel`, bouton à 3 états à la place du bouton de ramage, copie) ;
  - `src/app/(site)/atelier/page.tsx` :
    - `<PiecesManager handlePanel={…}>` vers la ligne 2157 ;
    - champ de largeur de profil sur la carte panneau, sous la case J vers la ligne 2358 ;
    - `handleProfileWidth` recopié quand on choisit un panneau enregistré, vers la ligne 2211, et retiré quand on décoche J, vers la ligne 2360 ;
  - `src/components/panels/PanelForm.tsx` (champ de largeur de profil sous la case J) ;
  - `src/i18n/messages/{fr,en,ar}.ts`.
- Test : `tests/no-handle-ui.test.js` (assertions sur le texte source et sur une fonction pure d'état).

**Interfaces :**
- Consomme (tâche 1) : `Piece.noHandle`, `Sheet.handleProfileWidth`, `PanelFormValues.handleProfileWidth`.
- Produit :
  - `type PieceHandleState = 'handle' | 'fixed' | 'free'`, exporté par `src/lib/pieces/handle-state.ts` (nouveau fichier) ;
  - `pieceHandleState(piece: Piece): PieceHandleState` :
    - `'handle'` si la pièce n'a pas `noHandle` ;
    - sinon `'free'` si `grain === 'none'` ;
    - sinon `'fixed'` ;
  - `nextHandleState(piece: Piece): Piece`, qui fait passer à l'état suivant :
    - `handle` → `fixed` : `{ noHandle: true, grain: 'vertical', grainDirection: true }` ;
    - `fixed` → `free` : `{ noHandle: true, grain: 'none', grainDirection: false }` ;
    - `free` → `handle` : `noHandle` retiré, `grain` et `grainDirection` remis comme avant le premier appui (absents s'ils l'étaient).
- Textes (clés identiques en fr, en et ar) :
  - `pieces.row.handleTitle.handle` (fr : « Avec poignée ») ;
  - `pieces.row.handleTitle.fixed` (fr : « Sans poignée, sens fixe ») ;
  - `pieces.row.handleTitle.free` (fr : « Sans poignée, peut tourner ») ;
  - `pieces.row.handleAria` (fr : « Poignée de {name} ») ;
  - `atelier.stock.handleProfileWidth` (fr : « Largeur du profil ({unit}) ») ;
  - le message d'erreur réutilise `atelier.stock.handleProfileWidthError`, créé en tâche 1.

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/no-handle-ui.test.js`)

```js
test('handle state cycles handle → fixed → free → handle', ...)
  // pieceHandleState({h,w}) === 'handle'
  // nextHandleState({h,w}) → {noHandle:true, grain:'vertical', grainDirection:true}
  // nextHandleState(that) → {noHandle:true, grain:'none', grainDirection:false}
  // nextHandleState(that) → no noHandle key, no grain key, no grainDirection key
  // a piece {noHandle:true, grain:'horizontal'} reads as 'fixed'
test('PiecesManager swaps the grain button for the handle button only on a J panel', ...)
  // source text: the grain button is rendered when !handlePanel, the handle button when handlePanel,
  // both inside the same actions track (no new grid column, WIDE_SPAN unchanged)
  // the handle button uses pieces.row.handleTitle.* and pieces.row.handleAria
test('a row without a handle gets the light background, on a J panel only', ...)
  // source text: the row class adds the light background when handlePanel && pieceHandleState(piece) !== 'handle',
  // and the selected background still wins
test('atelier passes handlePanel only in 2D on a J panel', ...)
  // source text: handlePanel={cutMode !== '1d' && !!activeSheet.hasHandleProfile}
test('the profile width field shows only when the J box is ticked', ...)
  // PanelForm and atelier card: the field is inside the hasHandleProfile condition
test('duplicating a piece keeps noHandle', ...)
test('the new keys exist in fr, en and ar', ...)
```

- [ ] **Étape 2 :** `node --test tests/no-handle-ui.test.js`. Résultat attendu : ÉCHEC.

- [ ] **Étape 3 : implémenter**
  - **Bouton :**
    - même taille et mêmes classes que le bouton de ramage (`w-[18px] h-[18px] sm:w-5 sm:h-5`) ;
    - allumé (`bg-amber-600 text-white`) en état `handle`, éteint dans les deux autres ;
    - icônes lucide déjà importées ou proches : par exemple `Magnet` ou `GripVertical` pour `handle`, `MoveVertical` pour `fixed`, `Waves` pour `free`.
  - **Ligne sans poignée** (états `fixed` et `free`, sur panneau J seulement) : fond gris clair (`bg-slate-50 dark:bg-slate-800/40`, ou l'équivalent du thème) pour la repérer d'un coup d'œil, comme sur la maquette validée par le propriétaire. Une ligne sélectionnée garde son fond de sélection.
  - **Champ de largeur :** saisi dans l'unité d'affichage, `placeholder` = 3 cm converti dans cette unité. Une valeur invalide sur la carte de l'atelier n'est pas appliquée, et le texte d'erreur est affiché.

- [ ] **Étape 4 :**
  - `node --test tests/no-handle-ui.test.js tests/panel-handle-profile-ui.test.js tests/panels-page.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre ;
  - `npx next lint --file "src/app/(site)/atelier/page.tsx" --file src/components/PiecesManager.tsx` doit être propre.

- [ ] **Étape 5 :** commit `feat(atelier): bouton poignée par pièce et largeur du profil J`.

### Task 5: la lecture photo de la colonne de poignée

**Fichiers :**
- Modifier :
  - `src/lib/vision/read-cut-list.ts` (`SYSTEM_PROMPT`, `RawPiece`, `ReadPiece`, `normalizePiece`, et le passage où la liste lue est rendue) ;
  - `src/app/(site)/atelier/page.tsx` (`readPieces`, vers la ligne 1466).
- Test : `tests/vision-read-handle-column.test.js`

**Interfaces :**
- Consomme (tâche 1) : `Piece.noHandle`.
- Produit :
  - `ReadPiece.noHandle?: true` ;
  - `applyHandleColumnGuard(pieces: ReadPiece[]): ReadPiece[]`, exporté par `read-cut-list.ts` : si **toutes** les pièces ont `noHandle`, il le retire partout ; sinon la liste reste inchangée.

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/vision-read-handle-column.test.js`)

```js
test('handle:false gives noHandle, true or absent gives nothing', ...)
  // a mocked model answer with rows {…, handle:false}, {…, handle:true}, {…} → noHandle true / absent / absent
  // handle:"false" (string) or 0 → absent (only literal false counts)
test('an all-blank handle column is ignored', ...)                               // review focus 5
  // every row handle:false → no piece has noHandle
test('a sheet without a handle column reads as before', ...)                     // review focus 5
  // deepEqual of normalized pieces for an answer without any handle field, before/after
test('the prompt adds the handle column without touching the edge rules', ...)
  // SYSTEM_PROMPT contains 'اليد' and 'poignée' and '"handle"'
  // SYSTEM_PROMPT says the handle column mark is never an edge (regex on « jamais un chant »
  //   near « poignée »)
  // every line of the previous prompt is still present, verbatim (compare with a copy kept in the test)
test('atelier keeps noHandle from the read', ...)
  // source text: readPieces spreads noHandle only when p.noHandle === true
```

- [ ] **Étape 2 :** `node --test tests/vision-read-handle-column.test.js`. Résultat attendu : ÉCHEC.

- [ ] **Étape 3 : implémenter**
  - **Prompt :** on ajoute la règle 6 **après** la règle 5 du JSON, sans modifier les règles 1 à 5. Le texte est fixé :

```
6. Poignée : si la fiche a une colonne de poignée (en-tête اليد, يد, Poignée ou P), ajoute à CHAQUE ligne un champ "handle" : true si la case de cette colonne porte une marque (tiret, trait, croix, coche), false si elle est vide. La marque de la colonne de poignée n'est JAMAIS un chant et n'est jamais une quantité : les chants se lisent seulement selon la règle 4. Si la fiche n'a pas de colonne de poignée, n'ajoute PAS de champ "handle".
```

  - **`normalizePiece` :** `noHandle: true` seulement si `p.handle === false`.
  - **Garde-fou :** `applyHandleColumnGuard` est appliqué à la liste normalisée, avant de la rendre (statut `ok`).
  - **WhatsApp :** il reçoit le même champ et l'ignore. Rien à changer.

- [ ] **Étape 4 :**
  - `node --test tests/vision-read-handle-column.test.js tests/vision-read-cut-list.test.js tests/vision-read-typed-cut-list.test.js tests/whatsapp-photo.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre ;
  - `npm run test:node` ne doit montrer que les 8 échecs connus.

- [ ] **Étape 5 :** commit `feat(lecture): colonne de poignée (اليد) lue sur la fiche`.
