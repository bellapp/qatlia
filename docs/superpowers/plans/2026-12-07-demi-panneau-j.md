# Demi-panneau sur le panneau J : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** la case « Débitage avec demi-panneau » marche aussi sur un panneau à poignée intégrée (J), dans les deux sens, avec ses profils justes à l'écran et dans le PDF.

**Architecture :** le panneau simple est fait (PR #208). Sur un panneau J, le sens se lit par rapport aux profils : `horizontal` coupe en travers des profils (le demi garde ses deux poignées), `vertical` coupe parallèlement (le demi n'a qu'un profil, à gauche). Le moteur garde les N − 1 feuilles du plan J normal et repose les pièces de la dernière avec le calcul J existant (`runHandlePanelPlan`) sur une feuille de la taille du demi, limité à une feuille. Le calcul J apprend à travailler avec un seul profil (`profiles: 'left'`).

**Tech Stack :** Next.js 14, TypeScript, tests `node --test` (`tests/helpers/load-ts-module.js`), jsPDF.

**Spec :** `docs/superpowers/specs/2026-12-07-demi-panneau-design.md` (règle 6, « Le demi-panneau › Panneau J », « Affichage », tests « Panneau J »). Le plan du panneau simple, déjà fusionné : `docs/superpowers/plans/2026-12-07-demi-panneau-panneau-simple.md`.

## Global Constraints

- Production en service : case décochée, aucun plan, aucun prix, aucune empreinte de calcul ne change, sur un panneau J comme sur un panneau simple. Panneau simple case cochée : plan identique à aujourd'hui.
- Panneau J : ses deux profils courent le long de la **hauteur saisie** (côtés `x = 0` et `x = width`), qu'elle soit le grand côté ou non.
- J `horizontal` : hauteur saisie `(hauteur − lame) / 2`, largeur gardée, deux profils. 278 haut × 208 → 139 × 208 ; saisi 208 haut × 278 → 104 × 278.
- J `vertical` : largeur saisie `(largeur − lame) / 2`, hauteur gardée, **un seul profil, dessiné à gauche** (`x = 0`). 278 × 208 → 278 × 104 ; saisi 208 × 278 → 208 × 139.
- Arrondi à 0,01 cm, comme le panneau simple. La largeur du profil du demi est celle du panneau entier (`handleProfileWidthOf(panneau entier)`).
- Prix du demi : `roundCurrency(prix du panneau entier / 2)`, comme le panneau simple (déjà en place, ne pas toucher).
- Sens par défaut quand on coche la case : `vertical`, sur un panneau J comme sur un panneau simple (décision du propriétaire, 2026-12-08 : « keep vertical for now »). Un sens déjà choisi n'est pas changé quand on coche ou décoche « Poignée intégrée (J) ».
- Règle 7 : le dernier panneau reste le demi ; ce qui n'y tient pas est non placé avec le motif `half_panel`. Rien ne tient : N − 1 feuilles, pas de `halfPanel`. Les N − 1 premières feuilles sont celles du plan J normal.
- Textes : mots simples, fr/en/ar. Ne jamais écrire ce qu'une action coûte en crédits.
- Commits terminés par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` ; un fichier LF ne doit pas devenir CRLF.

## Review Focus

1. **Panneau J saisi couché** (208 de haut × 278 de large) : le sens se lit par rapport aux profils, jamais au grand côté. Test dans la Task 1 et la Task 3.
2. **Demi vertical avec des pièces sans poignée** : elles vont dans la zone libre, et peuvent toucher le côté scié (droit), qui n'a plus de profil ; aucune ne se pose sur le profil gauche. Test dans la Task 2.
3. **Dernière feuille du plan J faite seulement de pièces sans poignée** (feuille « sans profils ») : elle est reposée sur le demi, sans pièce perdue. Test dans la Task 3.
4. **Matériaux séparés sur un panneau J** : les pièces d'un autre matériau restent « pas de panneau de ce matériau », jamais `half_panel`. Test dans la Task 3.
5. **Un plan J enregistré avant, avec la case cochée cachée** : la case apparaît maintenant cochée sur le panneau J ; le plan enregistré ne change qu'au prochain calcul. Pas de code : la case visible suffit (voir « Rulings » du ledger).

---

### Task 1 : taille du demi J, et les profils d'une feuille du plan

**Files :**
- Modify : `src/lib/cutting/half-panel.ts`, `src/lib/cutting/handle-panel.ts`
- Test : `tests/half-panel-j.test.js` (nouveau)

**Interfaces :**
- Produces :
  - `halfPanelSize(sheet: { width: number; height: number; kerf?: number; hasHandleProfile?: boolean }, cut: HalfCut): { width: number; height: number }` — même signature élargie. Avec `hasHandleProfile: true` : `horizontal` coupe la hauteur saisie, `vertical` la largeur saisie, sans lire le grand côté. Sans : inchangé.
  - `handleHalfProfiles(cut: HalfCut): 'both' | 'left'` dans `handle-panel.ts` — `horizontal` → `'both'`, `vertical` → `'left'`.
  - `planHandleSides(result: { handleProfileWidth?: number | null; halfPanel?: { sheetIndex: number; cut: string } | null; placedPieces: ReadonlyArray<{ sheetIndex: number; handleSide?: HandleSide | null }> }, sheetIndex: number): HandleSide[]` dans `handle-panel.ts` — `[]` si `!isHandlePlanSheet(result, sheetIndex)` ; `['left']` si `result.halfPanel?.sheetIndex === sheetIndex && result.halfPanel.cut === 'vertical'` ; sinon `['left', 'right']`.

- [ ] **Step 1 : écrire les tests.**
  - J 278 × 208, lame 0 : `horizontal` → `{ height: 139, width: 208 }` ; `vertical` → `{ height: 278, width: 104 }`.
  - J saisi couché `{ height: 208, width: 278 }` : `horizontal` → `{ height: 104, width: 278 }` ; `vertical` → `{ height: 208, width: 139 }`.
  - Lame 0,4 sur J 278 × 208 : `horizontal` → hauteur 138,8 ; `vertical` → largeur 103,8.
  - Sans `hasHandleProfile`, panneau saisi couché `{ height: 208, width: 278 }` : les résultats d'aujourd'hui (`vertical` → `{ height: 104, width: 278 }`, `horizontal` → `{ height: 208, width: 139 }`).
  - `planHandleSides` : plan sans `handleProfileWidth` et sans poignée → `[]` ; plan J sans `halfPanel` → `['left','right']` sur chaque feuille ; plan J avec `halfPanel: { sheetIndex: 3, cut: 'vertical' }` → `['left']` sur la feuille 3, `['left','right']` sur la feuille 2 ; `cut: 'horizontal'` → `['left','right']` sur la feuille 3.
- [ ] **Step 2 : lancer, voir l'échec.** `node --test <worktree>/tests/half-panel-j.test.js`
- [ ] **Step 3 : écrire** les trois fonctions.
- [ ] **Step 4 : lancer** — puis `tests/half-panel.test.js`, `tests/half-panel-price.test.js`, `tests/handle-panel*.test.js` (tous ceux qui existent).
- [ ] **Step 5 : commit** — `feat(demi-panneau-j): taille du demi sur un panneau J et profils gardés par feuille`.

### Task 2 : le calcul J avec un seul profil

**Files :**
- Modify : `src/lib/cutting/handle-panel.ts` (`HandleSheetSpec`, `clipToProfileZone`, `layoutHandleSheets`), `src/lib/cutting/binpacking.ts` (`layOutHandlePieces`, `fillHandleSheetFreeZones`, `layOutExtraNoHandleSheets`, `runHandlePanelPlan`)
- Test : `tests/handle-panel-one-profile.test.js` (nouveau)

**Interfaces :**
- Consumes : `handleHalfProfiles` (Task 1).
- Produces :
  - `HandleSheetSpec.profiles?: 'both' | 'left'` (absent = `'both'`). `layoutHandleSheets` avec `'left'` : une seule bande par feuille, contre `x = 0` ; jamais de bande à droite ; la bande libre va de la bande à `width`. Le reste de l'algorithme est inchangé.
  - `clipToProfileZone(rects, { width, profileWidth, kerf, profiles?: 'both' | 'left' })` : avec `'left'`, seul le côté gauche est rogné ; `clippedRight` toujours faux.
  - Dans `binpacking.ts`, les profils d'une feuille J se lisent sur la feuille : `sheet.half === 'vertical' ? 'left' : 'both'` (une fonction locale `profilesOf(sheet: Sheet)`). `layOutHandlePieces`, `fillHandleSheetFreeZones` et `layOutExtraNoHandleSheets` la passent. `layOutExtraNoHandleSheets` avec `'left'` : panneau virtuel `width − (p + lame)`, décalé de `p + lame`, **une** coupe de profil sur toute la hauteur au lieu de deux.

- [ ] **Step 1 : écrire les tests.**
  - `layoutHandleSheets` avec `profiles: 'left'`, feuille 104 × 278, lame 0, marge 0 : trois pièces `{ height: 80, width: 40 }` (`HandleItem` : `height` le long du profil ; 3 × 80 = 240 ≤ 278) → toutes `side: 'left'`, `x: 0`, sur une feuille ; une bande libre `x = 40`, largeur 64. Avec `'both'` : les mêmes entrées donnent le résultat d'aujourd'hui (comparer à un appel sans `profiles`, `deepEqual`).
  - `clipToProfileZone` avec `'left'`, `width: 104, profileWidth: 3, kerf: 0` : un rect `x 0, width 104` devient `x 3, width 101`, `clippedLeft: true`, `clippedRight: false`.
  - Par `optimizeCutting2D` sur une feuille J déjà demi (`{ ...J, height: 278, width: 104, half: 'vertical', hasHandleProfile: true }`), sans option : chaque pièce à poignée a `handleSide: 'left'` et `x === 0` ; une pièce sans poignée (`noHandle: true`) est posée avec `x >= 3` (profil 3) et peut aller jusqu'à `x + width === 104` ; une pièce sans poignée seule, sans pièce à poignée, part sur une feuille sans profil gauche (`x >= 3`) avec **une** coupe de toute la hauteur en tête de ses `cuts`.
  - Non-régression : les tests J existants passent sans changement.
- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : écrire.** Ne rien changer au chemin `'both'`.
- [ ] **Step 4 : lancer** — puis tous les tests dont le nom contient `handle` et `tests/optimizer-regression.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau-j): le calcul J sait poser les pièces contre un seul profil`.

### Task 3 : le moteur pose le demi sur un panneau J

**Files :**
- Modify : `src/lib/cutting/binpacking.ts` (`withHalfLastPanel`, `optimizeCutting2D` : la condition `!handleSheet`)
- Test : `tests/optimizer-half-panel-j.test.js` (nouveau)

**Interfaces :**
- Consumes : `halfPanelSize` avec `hasHandleProfile`, `profilesOf` (Tasks 1-2).
- Produces : `result.halfPanel` et `SheetResult.half` sur un plan J, comme sur un panneau simple. `result.handleProfileWidth` inchangé.

- [ ] **Step 1 : écrire les tests** (panneau J 278 × 208, profil 3, lame 0, marge 0, une entrée de stock ; une pièce à poignée est saisie `height × width`, la largeur le long du profil).
  - **Horizontal** : des pièces à poignée qui remplissent 3 feuilles et un peu de la 4e → 4 feuilles ; la 4e fait `height 139, width 208`, `half: 'horizontal'` ; `halfPanel` la désigne ; ses pièces à poignée touchent un des deux profils (`handleSide` `left` ou `right`) ; les feuilles 0 à 2 sont `deepEqual` à celles du plan case décochée.
  - **J saisi couché** (208 haut × 278 large) : `horizontal` → demi `height 104, width 278`, des pièces à poignée des deux côtés possibles ; `vertical` → `height 208, width 139`, toutes `handleSide: 'left'`.
  - **Vertical** : demi `height 278, width 104` ; toutes ses pièces à poignée ont `handleSide: 'left'` et `x === 0` ; aucune n'a `handleSide: 'right'`.
  - **Demi insuffisant** : une pièce à poignée de 200 le long du profil sur la dernière feuille, sens `horizontal` (139 de haut) → non placée, motif `half_panel` ; la dernière feuille reste le demi s'il porte une autre pièce. Ses mesures sont celles saisies (pas tournées).
  - **Rien ne tient** : seule pièce de la dernière feuille trop longue pour le demi → N − 1 feuilles, pas de `halfPanel`, la pièce non placée `half_panel`.
  - **Dernière feuille sans profil** (pièces sans poignée qui débordent sur une feuille sans profils) : elles sont reposées sur le demi ; aucune perdue (placées + non placées = total).
  - **Matériaux séparés** (`considerMaterial`) avec une pièce d'un autre matériau : son motif reste `no_matching_stock`.
  - **Prix** : prix artisan 450 sur le panneau J → la ligne du demi vaut 225, `half: true`.
  - **Case décochée** : un plan J (avec et sans pièces sans poignée) est `deepEqual` au plan d'avant cette branche — comparer à un instantané pris **avant** d'écrire le code (Step 2), dans `tests/fixtures/optimizer-j-unticked-before.json`.
  - **Plan sain** : 60 débitages J aléatoires (graine fixe ; panneau debout ou couché ; lame 0 ou 0,3 ; marge 0 ou 1 ; avec et sans pièces sans poignée ; les deux sens) : pas plus de feuilles que case décochée ; les N − 1 premières identiques ; chaque pièce placée ou non placée, jamais perdue ; aucune pièce hors de sa feuille ni chevauchante ; sur un demi `vertical`, aucune `handleSide: 'right'`.
- [ ] **Step 2 : prendre l'instantané case décochée, puis lancer, voir l'échec.**
- [ ] **Step 3 : écrire.** Dans `withHalfLastPanel`, quand `fullSheet.hasHandleProfile` : la feuille du demi est `{ ...fullSheet, ...halfPanelSize(fullSheet, cut), half: cut, handleProfileWidth: handleProfileWidthOf(fullSheet) }` ; la repose est `runHandlePanelPlan(toLay, halfSheet, { ...options, singleSheetOnly: true }, defaultMaterial)`, renumérotée à la feuille `sheetIndex` et aux numéros à partir de `firstNumber` (`renumberPlan`) ; chacune de ses pièces non placées devient `half_panel` (pièce à poignée remise à ses mesures saisies, `handlePieceAsRead`). Le reste de `withHalfLastPanel` (N − 1 feuilles, rien ne tient, surfaces) est commun. Dans `optimizeCutting2D`, retirer `!handleSheet` de la condition et passer `handleSheet ?? sheets[0]`.
- [ ] **Step 4 : lancer** — puis `tests/optimizer-half-panel.test.js`, tous les tests `handle`, `tests/optimizer-regression.test.js`, `tests/half-panel-price.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau-j): le moteur repose le dernier panneau J sur un demi`.

### Task 4 : la case sur un panneau J, l'icône et les profils à l'écran

**Files :**
- Modify : `src/components/atelier/HalfPanelChoice.tsx`, `src/app/(site)/atelier/page.tsx` (vers 2589-2603 et 3100-3105), `src/i18n/messages/{fr,en,ar}.ts`
- Test : `tests/half-panel-j-ui.test.js` (nouveau ; s'inspirer de `tests/half-panel-ui.test.js`)

**Interfaces :**
- Consumes : `halfPanelSize` avec `hasHandleProfile`, `planHandleSides` (Task 1).
- Produces : `HalfPanelChoiceProps.sheet` reçoit `hasHandleProfile?: boolean`. Clés `atelier.stock.halfTwoHandles` (« 2 poignées » / « 2 handles » / « مقبضين ») et `atelier.stock.halfOneHandle` (« 1 poignée » / « 1 handle » / « مقبض واحد »).

- [ ] **Step 1 : écrire les tests.**
  - Source de `page.tsx` : la case est rendue quand `cutMode !== '1d'`, sans condition sur `hasHandleProfile` ; `HalfPanelChoice` reçoit `hasHandleProfile`.
  - Source de `HalfPanelChoice.tsx` : cocher la case donne `'vertical'`, panneau J ou non (inchangé) ; sur un panneau J, l'icône dessine deux bandes de profil (une par côté de hauteur) et le bouton porte `halfTwoHandles` (horizontal) ou `halfOneHandle` (vertical) ; la taille sous l'icône vient de `halfPanelSize(sheet, cut)`.
  - Icône J dessinée à la proportion **saisie** (pas debout) : pour `{ height: 208, width: 278, hasHandleProfile: true }`, l'icône est plus large que haute.
  - Source de `page.tsx` : le dessin des profils à l'écran itère sur `planHandleSides(result, activeSheetIndex)` (un `rect` par côté), au lieu des deux `rect` fixes.
  - Les trois catalogues ont les deux clés, avec les textes ci-dessus.
- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : écrire.** Icône J : rectangle à la proportion saisie, bande de profil pleine sur `x = 0` et `x = width`, trait de scie `horizontal` en travers des profils, `vertical` parallèle ; moitié gardée remplie (en haut pour `horizontal`, à gauche pour `vertical`) ; la bande de droite n'est dessinée que dans la moitié gardée. Panneau simple : icône inchangée. Retirer de `page.tsx` le commentaire « not yet for a J handle panel ».
- [ ] **Step 4 : lancer** — puis `tests/half-panel-ui.test.js`, les tests i18n (comparer leurs messages d'échec à ceux de `main` : mêmes clés seulement), `tests/plan-handle-profile.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau-j): la case sur le panneau J, ses icônes à poignées et le profil gardé à l'écran`.

### Task 5 : PDF

**Files :**
- Modify : `src/app/api/export-pdf/route.ts` (vers 933-945 et 1048-1057), `src/lib/exports/pdf-catalog.ts` si besoin
- Test : `tests/pdf-half-panel-j.test.js` (nouveau ; s'inspirer de `tests/pdf-half-panel.test.js` et `tests/pdf-handle-profile.test.js`)

**Interfaces :**
- Consumes : `planHandleSides` (Task 1), `result.halfPanel` et `handleProfileWidth` (Task 3).

- [ ] **Step 1 : écrire les tests.**
  - Plan J avec demi `vertical` : la page du demi dessine **une** bande de profil (à gauche), les autres pages deux. Compter les rectangles de profil comme `tests/pdf-handle-profile.test.js`.
  - Plan J avec demi `horizontal` : deux bandes sur la page du demi, à la taille du demi.
  - Mention de la page du demi J : la mention J et « Demi-panneau » sont toutes les deux écrites (fr, en, ar) ; une page J entière garde la mention J seule ; une page de demi simple garde « Demi-panneau » seule.
  - Case décochée : un PDF J sans `halfPanel` a le même texte qu'avant (comparer les textes, pas d'empreinte).
- [ ] **Step 2 : lancer, voir l'échec.**
- [ ] **Step 3 : écrire.** Les bandes viennent de `planHandleSides(result, pat.sheetIndices[0])`. Mention d'un demi J : « <mention J> · <Demi-panneau> » sur la même ligne, à la place de la mention J seule. Retirer le commentaire « a half is never a handle panel ».
- [ ] **Step 4 : lancer** — puis `tests/pdf-half-panel.test.js`, `tests/pdf-handle-profile.test.js`, `tests/pdf-bidi.test.js`.
- [ ] **Step 5 : commit** — `feat(demi-panneau-j): le PDF dessine le demi J avec ses profils gardés`.

### Task 6 : vérification d'ensemble et PR

- [ ] **Step 1 : tous les tests** — `npm --prefix <worktree> run test:node`. Échecs comparés à ceux de `main` (12 aujourd'hui : blog, catalogue « money saved », client Stripe, six i18n, trois xlsx), messages compris. Aucun échec nouveau.
- [ ] **Step 2 : types et lint** — `tsc --noEmit` (seules erreurs admises : `marked`, `read-excel-file`, absents du `node_modules` local), `npm run lint`.
- [ ] **Step 3 : fins de ligne** — `git diff --stat origin/main...HEAD` : aucun fichier entièrement réécrit.
- [ ] **Step 4 : PR** — vérifier qu'aucune PR de la branche n'est fusionnée, pousser, ouvrir la PR vers `main`. Le corps dit : ce que voit l'atelier sur un panneau J (la case, vertical par défaut avec une poignée, horizontal avec ses deux poignées), le panneau simple inchangé, et comment l'essayer sur l'aperçu. Terminer par `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
