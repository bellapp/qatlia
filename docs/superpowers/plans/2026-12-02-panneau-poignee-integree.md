# Panneau à poignée intégrée (poignée J) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objectif :** sur un panneau coché « poignée intégrée (J) », chaque pièce est posée contre l'un des deux bords profilés de la feuille. Sa première mesure longe ce bord. Le chant du côté poignée n'est jamais compté. Le plan à l'écran et le PDF montrent le profil.

**Architecture :**
- **Un attribut du panneau** (`hasHandleProfile`) circule partout où `hasGrain` circule déjà : panneaux enregistrés, formulaire, carte de l'atelier, `Sheet`, empreinte du calcul, données du PDF.
- **Un module pur** (`src/lib/cutting/handle-panel.ts`) calcule la disposition en deux bandes et la règle de chant, sans rien importer de `binpacking.ts` à l'exécution.
- **`optimizeCutting2D`** passe par lui quand le panneau a la case cochée, et convertit sa sortie en `SheetResult` et `PlacedPiece`. Comme le chant normalisé est posé directement sur `PlacedPiece.edges`, le devis, le recalcul, les métrages non comptés, la liste exportée et les traits de chant suivent sans autre changement.

**Tech :** Next.js 14, TypeScript, Supabase (migration SQL), tests `node:test` en JavaScript avec `loadTsModule` (`tests/helpers/load-ts-module`), jsPDF pour le PDF.

**Spec :** `docs/superpowers/specs/2026-12-02-panneau-poignee-integree-design.md`. À lire avant chaque tâche.

**Nom de l'attribut :** la spec l'appelle `handleProfile`. Le plan le nomme **`hasHandleProfile`** (et `has_handle_profile` en base), sur le modèle de `hasGrain`. Partout, c'est ce nom qui fait foi.

## Contraintes globales

- **Les bords profilés** sont x = 0 et x = `sheet.width`. Ce sont les côtés qui suivent la hauteur (`sheet.height`).
- **La marge de bord** (`margin`) ne s'applique qu'en haut et en bas. Hauteur utile : `H − 2 × margin`. Largeur utile : `W`, toute la feuille.
- **Les deux bandes** respectent `wL + kerf + wR ≤ W` (tolérance 1e-6). Avec un trait de scie nul, `wL + wR ≤ W`.
- **Une pièce de largeur ≥ W** (tolérance 1e-6) n'est pas placée. Son motif est `handle_both_sides`.
- **Première mesure** = `Piece.height`. Elle suit toujours la hauteur de la feuille : jamais de rotation à 90°, et pas d'échange de dimensions pour le ramage.
- **Ramage sur un panneau à poignée :** il est lu comme vertical, quoi que dise `grainOrientation`.
- **Chant, règle par pièce :**
  - `left || right` marqué → un seul côté plaqué, celui opposé à la poignée ; aucun des deux → aucun ;
  - `top` et `bottom` sont inchangés.
- **Panneau sans la case cochée :** plan identique au caractère près à celui d'aujourd'hui.
- **Textes en fr, en et ar.** L'arabe est en darija, en mots simples. Les clés sont les mêmes dans les trois catalogues.
- **Fins de ligne :** `git diff --stat` avant chaque commit. Un fichier LF ne doit pas passer en CRLF.
- **Tests :** `npm run test:node` comporte 8 échecs connus sur `main` : `claims-audit`, `credits-policy:628`, `i18n-catalog:56`, `i18n-secondary-catalog:119` et `:134`, `i18n-workshop-catalog:170`, `:185` et `:239`. Aucun autre échec n'est admis.
- **PR :**
  - trois PR, chacune visant `main` ;
  - PR 1 = tâches 1 et 2, PR 2 = tâches 3 et 4, PR 3 = tâches 5 et 6 ;
  - la migration 024 doit être appliquée par le propriétaire avant le merge de la PR 1.

## Points d'attention pour la revue

1. **Pièces de même largeur en quantité** (10 tiroirs de 600 × 200, 450 de large) : elles remplissent une bande puis la suivante. Aucune pièce ne se superpose, aucune ne dépasse la hauteur utile. *Test en tâche 3.*
2. **Trait de scie non nul et deux bandes qui remplissent tout juste la largeur** (wL + wR = W) : les deux bandes ne vont pas sur la même feuille ; chacune ouvre la sienne. *Test en tâche 3.*
3. **Projet enregistré avant la fonction, puis rouvert :** `hasHandleProfile` est absent. Le calcul est l'ancien, et l'empreinte du calcul ne change pas tant qu'on ne coche rien. *Test en tâche 1.*
4. **Pièce marquée « libre de tourner » (`grain: 'none'`) ou « ramage horizontal » sur un panneau à poignée :** elle reste non tournée, sa première mesure le long du bord. *Test en tâche 4.*
5. **Option « une seule feuille »** avec plus de pièces que deux bandes ne peuvent en tenir : le surplus est non placé, sans motif `handle_both_sides`, et sans plantage. *Test en tâche 4.*

---

## PR 1 : le réglage du panneau

### Tâche 1 : l'attribut `hasHandleProfile`, de la base jusqu'à `Sheet`

**Fichiers :**
- Créer : `supabase/migrations/024_panel_handle_profile.sql`
- Modifier :
  - `src/lib/panel-preset-rules.ts` (`PanelPresetAttributes`, `presetGrainKey`, `isSamePanel`, nouvelle `isLyingHandlePanel`) ;
  - `src/lib/panel-presets.ts` (`PanelPreset`, `cleanPreset`) ;
  - `src/lib/panel-presets-store.ts` (row, colonnes, `toAccountPreset`, `PresetInputSchema`, `toPresetRow`, `toPresetUpdate`, `selectUserPresets`) ;
  - `src/lib/panel-form.ts` (`PanelFormValues`, `EMPTY_PANEL_FORM`, `panelToForm`, `parsePanelForm`) ;
  - `src/lib/cutting/binpacking.ts` (`Sheet.hasHandleProfile`) ;
  - `src/lib/cutting/optimize-schema.ts` (schéma de la feuille) ;
  - `src/lib/plan-inputs.ts:43-45` ;
  - `src/lib/pdf-payload.ts` (la feuille transmise).
- Test : `tests/panel-handle-profile.test.js`

**Interfaces :**
- Produit :
  - `Sheet.hasHandleProfile?: boolean`, `PanelPreset.hasHandleProfile?: boolean`, `AccountPanelPreset.hasHandleProfile?: boolean` et `PanelFormValues.hasHandleProfile: boolean` ;
  - `isLyingHandlePanel(p: { height: number; width: number; hasHandleProfile?: boolean | null }): boolean`, vrai quand la case est cochée et `width > height` ;
  - `presetGrainKey` renvoie `'vertical'` pour un panneau à poignée avec ramage, quelle que soit l'orientation enregistrée.

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/panel-handle-profile.test.js`)

```js
test('isSamePanel: the same board with and without the J handle are two panels', ...)
  // isSamePanel({h:280,w:207,material:'mdf'}, {...same, hasHandleProfile:true}) === false
test('a grained handle panel reads as vertical grain', ...)
  // presetGrainKey({hasGrain:true, grainOrientation:'horizontal', hasHandleProfile:true}) === 'vertical'
test('isLyingHandlePanel warns only when ticked and wider than tall', ...)
  // {280,207,true} → false ; {207,280,true} → true ; {207,280,false} → false
test('panel form round-trips the handle box and forces a vertical grain', ...)
  // parsePanelForm({...valid, hasHandleProfile:true, hasGrain:true, grainOrientation:'horizontal'}, 'cm').preset
  //   deepEqual includes { hasHandleProfile: true, hasGrain: true, grainOrientation: 'vertical' }
  // panelToForm({..., hasHandleProfile:true}).hasHandleProfile === true ; EMPTY_PANEL_FORM.hasHandleProfile === false
test('account store writes and reads has_handle_profile', ...)
  // toPresetRow('u', {...input, hasHandleProfile:true}).has_handle_profile === true
  // 'has_handle_profile' in toPresetRow('u', {...input}) === false   (insert works before migration 024)
  // toPresetUpdate({...input}).has_handle_profile === false           (unticking is saved)
  // toAccountPreset({...row, has_handle_profile:true}).hasHandleProfile === true
  // toAccountPreset({...row}) has no hasHandleProfile key
test('the account store falls back when the 024 column is missing', ...)
  // fake db: first select errors {code:'42703'}, second succeeds → rows returned; the second
  // select string does not contain 'has_handle_profile' but still contains 'price_per_sheet'
test('plan inputs key changes with the handle box only', ...)
  // planInputsKey with sheet {…} === planInputsKey with sheet {…, hasHandleProfile:false}
  // planInputsKey with sheet {…, hasHandleProfile:true} differs
test('the optimize schema and the PDF payload keep hasHandleProfile', ...)
  // optimize-schema sheet parse of {…, hasHandleProfile:true} keeps it ; pdf-payload sheet carries it
test('migration 024 adds the column, additive only', ...)
  // file text matches /ALTER TABLE public\.panel_presets\s+ADD COLUMN IF NOT EXISTS has_handle_profile BOOLEAN NOT NULL DEFAULT false/i
```

- [ ] **Étape 2 :** `node --test tests/panel-handle-profile.test.js`. Résultat attendu : ÉCHEC (fonctions ou champs absents).

- [ ] **Étape 3 : implémenter**
  - **Migration :** en-tête sur le modèle de `015_artisan_prices.sql` (date, demande d'un client, « Additive only »), puis la seule instruction `ALTER TABLE … ADD COLUMN IF NOT EXISTS has_handle_profile BOOLEAN NOT NULL DEFAULT false;`.
  - **Store :**
    - `PRESET_COLUMNS` reçoit `has_handle_profile` ;
    - nouveau `PRICE_PRESET_COLUMNS` = colonnes de 015 sans la nouvelle ;
    - `selectUserPresets` essaie `PRESET_COLUMNS`, puis `PRICE_PRESET_COLUMNS`, puis `LEGACY_PRESET_COLUMNS`, en passant à la suivante seulement sur `isMissingColumnError` ;
    - `toPresetRow` n'envoie la colonne que si elle vaut vrai ; `toPresetUpdate` l'envoie toujours (vrai ou faux).
  - **Grain :** `cleanPreset` et `parsePanelForm` posent `hasHandleProfile: true` seulement si coché. Avec la poignée, `grainOrientation` vaut toujours `'vertical'`.
  - **Empreinte du calcul :** `!!s.hasHandleProfile` est ajouté *seulement si vrai* à la clé de la feuille (`...(s.hasHandleProfile ? [true] : [])`), pour que l'empreinte d'un projet existant ne bouge pas.

- [ ] **Étape 4 :** `node --test tests/panel-handle-profile.test.js tests/panel-presets.test.js tests/panel-form.test.js tests/panel-presets-update-route.test.js tests/atelier-panel-choice.test.js`. Résultat attendu : tout passe.

- [ ] **Étape 5 :** commit `feat(panneaux): attribut poignée intégrée (J) et migration 024`.

### Tâche 2 : la case « Poignée intégrée (J) » à l'écran

**Fichiers :**
- Modifier :
  - `src/components/panels/PanelForm.tsx` (case après celle du ramage ; avertissement ; orientation « largeur » désactivée si poignée) ;
  - `src/components/panels/PanelRow.tsx` (badge) ;
  - `src/app/(site)/atelier/page.tsx` : carte panneau près des lignes ~2309-2337 (case, avertissement, bouton « horizontal » désactivé si poignée) ; libellé du panneau dans la liste (~531) ; choix d'un panneau enregistré (~2206 : recopier `hasHandleProfile`) ; panneau de la carte vers enregistrement (~462).
  - `src/i18n/messages/{fr,en,ar}.ts`.
- Test : `tests/panel-handle-profile-ui.test.js` (assertions sur le texte source, comme `tests/payment-wallet.test.js`).

**Interfaces :**
- Consomme : `isLyingHandlePanel` et `PanelFormValues.hasHandleProfile` (tâche 1).
- Produit : les clés i18n ci-dessous, reprises par les tâches 4 à 6.

| Clé | fr |
|---|---|
| `atelier.stock.handleToggle` | Poignée intégrée (J) |
| `atelier.stock.handleToggleAria` | Le panneau a une poignée J sur les deux côtés de sa hauteur |
| `atelier.stock.handleLying` | La poignée suit la hauteur : mettez la grande mesure en premier. |
| `atelier.stock.handleBadge` | Poignée J |
| `atelier.plan.handlePanel` | Panneau à poignée J |
| `atelier.unplaced.handleBothSides` | aussi large que le panneau : elle toucherait les deux poignées |

Pour en et ar, le sens est le même. Par exemple, ar `atelier.stock.handleToggle` = « مقبض مدمج (J) » et `atelier.plan.handlePanel` = « لوحة بمقبض J ».

- [ ] **Étape 1 : écrire les tests qui échouent**
  - Les six clés existent dans les trois langues, non vides ; l'arabe contient des lettres arabes.
  - `PanelForm.tsx` et la carte de l'atelier lient une case à `hasHandleProfile` et affichent `atelier.stock.handleLying` sous la condition `isLyingHandlePanel(`.
  - Le bouton d'orientation horizontale est `disabled` quand `hasHandleProfile`.
  - `PanelRow.tsx` affiche `atelier.stock.handleBadge` quand `hasHandleProfile`.
  - Le choix d'un panneau enregistré dans l'atelier recopie `hasHandleProfile`.
- [ ] **Étape 2 :** lancer le test. Résultat attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter. Cocher la case remet `grainOrientation` à `'vertical'` si le ramage est coché.
- [ ] **Étape 4 :**
  - `node --test tests/panel-handle-profile-ui.test.js tests/panels-page.test.js tests/atelier-presets.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre ;
  - `npm run test:node` ne doit montrer que les 8 échecs connus.
- [ ] **Étape 5 :**
  - commit `feat(panneaux): case poignée intégrée (J) dans la liste et l'atelier` ;
  - ouvrir la PR 1, en précisant dans sa description que la migration 024 est à appliquer avant le merge.

---

## PR 2 : le calcul

### Tâche 3 : le module pur `handle-panel.ts` (disposition en deux bandes et chant)

**Fichiers :**
- Créer : `src/lib/cutting/handle-panel.ts` (aucun import d'exécution depuis `binpacking.ts` ; `import type` autorisé)
- Test : `tests/handle-panel-layout.test.js`

**Interfaces (produites) :**

```ts
export type HandleSide = 'left' | 'right';
export interface HandleItem { id: string; height: number; width: number } // height = première mesure, le long de la feuille
export interface HandleSheetSpec { width: number; height: number; kerf: number; margin: number }
export interface HandlePlacement { id: string; x: number; y: number; width: number; height: number; side: HandleSide }
export interface HandleRect { x: number; y: number; width: number; height: number }
export interface HandleCut { axis: 'horizontal' | 'vertical'; lengthCm: number } // 'vertical' = trait parallèle à la hauteur
export interface HandleSheetLayout { placements: HandlePlacement[]; cuts: HandleCut[]; freeRects: HandleRect[]; usedArea: number }
export interface HandleLayout { sheets: HandleSheetLayout[]; unplaced: { id: string; reason: 'handle_both_sides' | 'oversize' | 'no_room' }[] }

export function layoutHandleSheets(items: HandleItem[], sheet: HandleSheetSpec, maxSheets: number): HandleLayout;
export function handleSideEdges(edges: EdgeBandingConfig | undefined, side: HandleSide): EdgeBandingConfig | undefined;
```

**Algorithme** (non déterminé par les tests seuls) :
1. `Hu = height − 2 × margin`.
   - Une pièce de largeur ≥ `width − 1e-6` est écartée avec `handle_both_sides`.
   - Sinon, une pièce de hauteur > `Hu + 1e-6` est écartée avec `oversize`.
2. **Bandes.**
   - On trie les pièces par largeur décroissante, puis par hauteur décroissante, puis par `id`.
   - Chaque pièce va dans la bande existante où il reste assez de longueur (`used + (used > 0 ? kerf : 0) + h ≤ Hu`) et dont la largeur est ≥ la sienne.
   - On préfère une bande de largeur égale (à 1e-6 près), sinon la plus étroite des bandes plus larges.
   - Faute de bande, on ouvre une bande de la largeur de la pièce.
3. **Feuilles.**
   - On prend les bandes par largeur décroissante (ordre stable).
   - Chaque feuille prend la première bande libre à gauche, puis à droite la première bande libre `b` telle que `wL + (kerf) + b.width ≤ width + 1e-6`. Le trait de scie compte toujours : avec `kerf = 0`, la condition devient `wL + wR ≤ W`.
   - On s'arrête à `maxSheets`. Les pièces des bandes restantes partent dans `unplaced` avec `no_room`.
4. **Positions.**
   - Bande gauche : `x = 0`. Bande droite : `x = width − pièce.width`, contre le profil.
   - `y` part de `margin` et avance de `h + kerf`.
   - `side` vaut `'left'` ou `'right'`.
5. **Coupes, dans cet ordre :**
   - pour chaque bande présente qui ne touche pas l'autre bord, une coupe `vertical` de longueur `height` en `x = wL`, puis en `x = width − wR` ; quand `wL + kerf + wR` atteint `width` à 1e-6 près, une seule coupe ;
   - dans chaque bande, une coupe `horizontal` de longueur égale à la largeur de la bande après chaque pièce, sauf si plus rien ne reste dessous ;
   - une coupe `vertical` de longueur `h` pour chaque pièce plus étroite que sa bande.
6. **`freeRects` :**
   - la bande du milieu (`x = wL + kerf`, largeur `width − wL − wR − 2 × kerf`, si elle est positive), sur `Hu` à partir de `y = margin` ;
   - le bout de chaque bande ;
   - la recoupe à côté de chaque pièce plus étroite que sa bande, côté intérieur.
7. **`usedArea`** = somme de `w × h` des pièces placées.
8. **`handleSideEdges`** :
   - `undefined` renvoie `undefined` ;
   - sinon, on renvoie une copie avec `top` et `bottom` inchangés, et `left` / `right` remplacés : `free = !!(left || right)` ; `side === 'left'` → `{ left: false, right: free }`, `'right'` → `{ left: free, right: false }` ;
   - `color` et `pricePerM` sont recopiés.

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/handle-panel-layout.test.js`). Panneau `W = 207, H = 280, kerf = 0, margin = 0`, sauf mention contraire.

```js
test('every piece touches a profiled edge, unturned', ...)
  // 4 × {h:70,w:45}, 2 × {h:60,w:50}: each placement has x === 0 (side 'left') or x + w === 207 (side 'right'); w/h equal the input
test('ten same-width drawers fill one band then the next, no overlap, within height', ...)  // Review Focus 1
  // 10 × {h:60,w:45}: 4 per band (4×60=240 ≤ 280, 5×60=300 > 280) → bands of 4, 4, 2; pairwise no overlap; every y + h ≤ 280
test('two bands share a sheet only when wL + kerf + wR fits', ...)  // Review Focus 2
  // kerf 0.4: items {h:200,w:103.5}, {h:200,w:103.5} (one band each: 200+200 > 280) → 2 sheets ; kerf 0 → 1 sheet
test('margin trims top and bottom only', ...)
  // margin 1: placements start at y === 1 and end ≤ 279; left placement x === 0
test('a piece as wide as the panel is refused as touching both handles', ...)
  // {h:50,w:207} → unplaced reason 'handle_both_sides' ; {h:300,w:40} → 'oversize'
test('maxSheets 1 leaves the rest with no_room', ...)
  // 12 × {h:100,w:100}: 2 per band × 2 bands = 4 placed on one sheet, 8 'no_room'
test('a narrower piece goes into a wider band before a new band opens', ...)
  // {h:100,w:60}, {h:100,w:50} → 1 band (sheet has 1 band, right empty) ; a vertical trim cut of length 100 exists
test('cuts: one rip per band, crosscuts inside, cut length sums are positive', ...)
  // 2 × {h:100,w:60}, 2 × {h:100,w:80} → left band 80 (widest first), right band 60;
  // vertical cuts of length 280 at count 2; horizontal cuts of 80 and 60
test('the middle strip is a free rect', ...)
  // same input → freeRect {x:80, width:67, y:0, height:280} present
test('handleSideEdges keeps one free long side whatever the band', ...)
  // ({left:true}, 'left') → {left:false,right:true} ; ({left:true}, 'right') → {left:true,right:false}
  // ({left:true,right:true,top:true}, 'left') → {left:false,right:true,top:true}
  // ({top:true}, 'right') → {left:false,right:false,top:true} ; (undefined,'left') → undefined
```

- [ ] **Étape 2 :** `node --test tests/handle-panel-layout.test.js`. Résultat attendu : ÉCHEC (le module n'existe pas).
- [ ] **Étape 3 :** implémenter `layoutHandleSheets` et `handleSideEdges` selon l'algorithme ci-dessus.
- [ ] **Étape 4 :** relancer. Résultat attendu : tout passe.
- [ ] **Étape 5 :** commit `feat(calcul): disposition en deux bandes pour le panneau à poignée J`.

### Tâche 4 : brancher le module dans `optimizeCutting2D`

**Fichiers :**
- Modifier :
  - `src/lib/cutting/binpacking.ts` :
    - `UnplacedReasonCode` et `UNPLACED_REASON_TEXT` reçoivent `handle_both_sides` (« Aussi large que le panneau : elle toucherait les deux poignées. ») ;
    - `PlacedPiece.handleSide?: 'left' | 'right'` ;
    - `panelGrainOf` lit un panneau à poignée avec ramage comme `'vertical'` ;
    - `expandPieces` : sur un panneau à poignée, `rotatable = false`, aucun échange de dimensions, `grain` = `'vertical'` si le panneau a du ramage, sinon `undefined` ;
    - nouvelle fonction interne `runHandlePanelPlan`, appelée par `optimizeCutting2D` à la place de la recherche quand `sheets.find((s) => s.hasHandleProfile)` existe.
  - `src/app/(site)/atelier/page.tsx` (alerte des pièces non placées, ~2631) : pour `u.unplacedReasonCode === 'handle_both_sides'`, afficher `t('atelier.unplaced.handleBothSides')`.
- Test : `tests/optimizer-handle-panel.test.js`

**Interfaces :**
- Consomme :
  - `layoutHandleSheets`, `handleSideEdges` et `HandleSide` (tâche 3) ;
  - `Sheet.hasHandleProfile` (tâche 1).
- Produit : `PlacedPiece.handleSide`, lu par les tâches 5 et 6. Les `PlacedPiece.edges` sont déjà normalisés par `handleSideEdges`.

`runHandlePanelPlan(items: ExpandedPiece[], sheet: Sheet, options: OptimizationOptions, defaultMaterial: MaterialType): PlanCandidate` :
- **Disposition :** elle appelle `layoutHandleSheets(items.map(({id,height,width}) => …), { width, height, kerf, margin }, options.singleSheetOnly ? 1 : Infinity)`.
- **Pièces placées :** construites comme dans `packSheetWithFreeRects` (numérotation continue à partir de 1, `rotated: false`, `grain` de l'item), avec `edges: handleSideEdges(item.edges, side)` et `handleSide: side`.
- **Feuilles :** `buildSheetResult({ ...sheet, margin: 0 }, …, freeRects, options, cuts)`. La marge 0 évite que `buildOffcutsForSheet` jette les chutes collées aux bords profilés. Les coupes reçoivent l'id `sheet${i}_cut_${n}`.
- **Pièces non placées :**
  - `handle_both_sides` et `oversize` reçoivent leur code et leur texte ;
  - `no_room` n'a pas de code, comme aujourd'hui pour le manque de stock.

`optimizeCutting2D` garde tout le reste (coût, métrage, explication) sur le `PlanCandidate` renvoyé, et `candidatesEvaluated: 1`.

- [ ] **Étape 1 : écrire les tests qui échouent** (`tests/optimizer-handle-panel.test.js`). Panneau `{width:207,height:280,kerf:0,margin:0,material:'mdf',quantity:1,hasHandleProfile:true}`.

```js
test('on a handle panel every placed piece touches x=0 or x=width with its handleSide', ...)
test('a piece set free to turn, or with horizontal grain, still runs its first measure along the edge', ...)  // Review Focus 4
  // {height:60,width:120,grain:'none'} and {…, grain:'horizontal'}: placed height === 60, width === 120, rotated === false
test('a grained handle panel lays pieces with vertical grain even if the sheet says horizontal', ...)
test('edge cost: one long side counted per piece, the same in either band', ...)
  // 2 copies of {h:100,w:45,edges:{left:true,right:true,color:'white'}} placed in different bands →
  // each placed edges has exactly one of left/right true ; costingInput.edge.segments lengths equal (1.00 m each)
test('uncountedEdgeMetres and the exported piece list agree with the quote', ...)
  // uncountedEdgeMetres(result) === 0 ; piece-list rows edgesHeight === 1 for that piece
test('a piece as wide as the panel is unplaced with handle_both_sides', ...)
test('singleSheetOnly with too many pieces leaves the rest unplaced without a reason code', ...)  // Review Focus 5
test('a plain panel plan is unchanged', ...)
  // the same pieces on the panel without hasHandleProfile: deepEqual to a snapshot computed
  // before this task (store the expected placements inline in the test, captured from main)
```

- [ ] **Étape 2 :** `node --test tests/optimizer-handle-panel.test.js`. Résultat attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :**
  - `node --test tests/optimizer-handle-panel.test.js tests/optimizer-panel-grain.test.js tests/edge-cost-placed-pieces.test.js tests/plan-edge-lines.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre ;
  - `npm run test:node` ne doit montrer que les 8 échecs connus.
- [ ] **Étape 5 :**
  - commit `feat(calcul): le panneau à poignée J place chaque pièce contre un profil` ;
  - ouvrir la PR 2.

---

## PR 3 : l'affichage

### Tâche 5 : le plan à l'écran

**Fichiers :**
- Modifier :
  - `src/app/(site)/atelier/page.tsx`, dans le SVG `data-testid="cut-plan-svg"` (~2722), juste après le calque de ramage (~2765) :
    - quand `activeSheet.hasHandleProfile`, deux bandes `data-testid="sheet-handle-profile"`, une en `x = 0`, l'autre en `x = width − 1.2`, de largeur 1,2 cm et de hauteur `activeSheet.height` ;
    - remplissage gris foncé (`#334155` en clair, `#94A3B8` en sombre), `pointerEvents="none"` ;
    - la mention `t('atelier.plan.handlePanel')` dans la légende du plan, au même endroit que celle du ramage s'il y en a une, sinon sous le dessin.
  - Page projet de l'admin (`src/app/(site)/admin/(secure)/clients/[id]/projets/[projectId]/page.tsx`) : si elle dessine la feuille elle-même, la même bande et la même mention ; si elle réutilise un composant commun, rien de plus.
- Test : `tests/plan-handle-profile.test.js` (assertions sur le texte source).

- [ ] **Étape 1 :** écrire les tests qui échouent.
  - Le SVG contient `data-testid="sheet-handle-profile"`, sous la condition `activeSheet.hasHandleProfile` ;
  - les deux bandes sont en `x="0"` et à `activeSheet.width - ` ;
  - `atelier.plan.handlePanel` est utilisée.
- [ ] **Étape 2 :** lancer le test. Résultat attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :**
  - le test passe ;
  - `npx tsc --noEmit` est propre ;
  - `npx next lint --file "src/app/(site)/atelier/page.tsx"` est propre.
- [ ] **Étape 5 :** commit `feat(plan): profil de poignée J dessiné sur le panneau`.

### Tâche 6 : le PDF

**Fichiers :**
- Modifier :
  - `src/lib/exports/pdf-schema.ts` (feuille : `hasHandleProfile?: boolean` ; pièce placée : `handleSide?: 'left' | 'right'`) ;
  - `src/lib/exports/pdf-catalog.ts` (texte « Panneau à poignée J » en fr, en et ar) ;
  - `src/app/api/export-pdf/route.ts`, après le ramage (~877) : quand `sheet.hasHandleProfile`, deux rectangles pleins gris foncé (RVB 51, 65, 85) de `1.2 × scale` de large le long des bords gauche et droit du dessin, puis la mention au-dessus du dessin, à droite du titre de la feuille, sans recouvrir la mention de ramage.
- Test : `tests/pdf-handle-profile.test.js`, sur le modèle de `tests/export-pdf-atelier.test.js` (route appelée avec un résultat de calcul, puis le texte du PDF lu).

- [ ] **Étape 1 :** écrire les tests qui échouent.
  - Le schéma accepte et garde `hasHandleProfile` et `handleSide` ;
  - un PDF généré avec `hasHandleProfile: true` contient « Panneau à poignée J » ;
  - sans la case, il ne le contient pas ;
  - la mention existe dans les trois langues du catalogue.
- [ ] **Étape 2 :** lancer le test. Résultat attendu : ÉCHEC.
- [ ] **Étape 3 :** implémenter.
- [ ] **Étape 4 :**
  - `node --test tests/pdf-handle-profile.test.js tests/export-pdf-atelier.test.js tests/pdf-payload.test.js tests/pdf-catalog.test.js` doit passer ;
  - `npx tsc --noEmit` doit être propre ;
  - `npm run test:node` ne doit montrer que les 8 échecs connus.
- [ ] **Étape 5 :**
  - commit `feat(pdf): mention et profil du panneau à poignée J` ;
  - ouvrir la PR 3.
