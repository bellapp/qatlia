# Pièces sans poignée sur un panneau à poignée J : design

Date : 2026-12-03. Suite de `2026-12-02-panneau-poignee-integree-design.md` (PR #167, #168, #169, en production). Demandé par le client qui avait demandé les panneaux J, défini avec le propriétaire dans la conversation.

## Intention

Aujourd'hui, sur un panneau à poignée J, **toutes** les pièces sont posées contre un profil et reçoivent une poignée (règle 2 de la v1). Le client a montré une fiche de mesure réelle où il découpe aussi, **dans le même panneau**, des pièces sans poignée : un côté de 161 × 61, une plinthe de 7 × 263,2, des tasseaux de 70 × 7, une pièce de 65 × 35. Sa fiche a une colonne « اليد » (la main, la poignée) : un tiret = la pièce a une poignée, case vide = pas de poignée.

Ces panneaux coûtent cher (exemple de devis : Alvic Zenit à poignée intégrée 2 profils, 2750 × 1201 × 22 mm, environ 1 783 DH HT le panneau). L'artisan veut donc couper ses pièces sans poignée dans la zone libre du panneau J au lieu d'acheter un autre panneau, et QatliA doit le permettre.

## Règles données par le propriétaire

1. **Une case « Poignée » par pièce**, cochée par défaut sur un panneau J. Décochée = pièce sans poignée.
2. **La lecture photo lit la colonne de poignée** quand la fiche en a une (« اليد », « يد », « poignée ») : tiret ou marque = avec poignée, case vide = sans poignée.
3. **Une pièce sans poignée ne touche jamais un profil.** Elle va d'abord dans la zone libre entre les bandes (aujourd'hui de la chute), et sur une nouvelle feuille s'il n'y a plus de place, toujours hors des profils.
4. **Largeur du profil : 3 cm par défaut, modifiable dans le réglage du panneau.** Le propriétaire ne connaît pas la cote réelle (introuvable chez Alvic), d'où le défaut modifiable.
5. **Une pièce sans poignée suit les règles d'un panneau normal** : elle peut tourner si le ramage le permet (par exemple une plinthe de 263 cm en long dans la hauteur de 275 cm).

## Objectifs

- **Placement.** Les pièces avec poignée sont placées exactement comme aujourd'hui (bandes contre les profils). Les pièces sans poignée remplissent ensuite la zone libre des feuilles déjà ouvertes, hors des profils, puis des feuilles en plus si besoin.
- **Moins de panneaux.** Une pièce sans poignée qui tient dans la zone libre d'une feuille déjà ouverte n'ouvre jamais une nouvelle feuille.
- **Saisie simple.** Rien ne change pour l'artisan qui n'a que des pièces à poignée : la case est cochée par défaut, et une fiche sans colonne de poignée donne des pièces avec poignée, comme aujourd'hui.
- **Plans existants inchangés.** Un projet où aucune pièce n'est décochée donne exactement le même plan qu'avant, sur panneau J comme sur panneau ordinaire.

## Non-objectifs

- **Lecture des symboles de chant** (⊓, ⊔, □ dessinés par le client). La lecture des chants ne change pas. Les pièces avec poignée suivent la règle de chant du panneau J : depuis le 2026-12-03, un seul chant sur les côtés de la deuxième mesure (le côté libre, l'autre est la poignée), les côtés de la hauteur comme lus (voir `2026-12-02-panneau-poignee-integree-design.md`, règles 3 et 7 ; la v1 parlait de la première mesure).
- **WhatsApp.** L'aperçu WhatsApp n'utilise pas les panneaux J ; sa lecture ne change pas.
- **Optimisation globale** (déplacer des pièces à poignée pour faire de la place aux autres). On remplit gloutonnement la zone libre ; c'est suffisant pour la v2.
- **Panneau profilé sur un seul côté.** Toujours hors champ.
- **Export DXF.** Inchangé.

## Anti-objectifs (échec même si « ça marche »)

- **Une pièce sans poignée qui mord dans un profil** (x < p ou x + largeur > W − p, avec p la largeur du profil). Elle aurait un bout de rainure sur son bord : pièce perdue.
- **Une pièce avec poignée qui perd sa poignée**, ou un plan avec poignée différent d'aujourd'hui quand aucune pièce n'est décochée.
- **Une feuille en plus alors que la pièce sans poignée tenait dans la zone libre** d'une feuille déjà ouverte.
- **Une feuille J sans repère** : une feuille qui ne contient que des pièces sans poignée reste un panneau J ; l'écran et le PDF doivent montrer ses profils (à recouper) et la mention.
- **Toute différence sur un plan de panneau ordinaire.**

## Approches considérées

**A. Remplir la zone libre, puis feuilles en plus hors profils (choisie par le propriétaire).**
- Les pièces avec poignée sont placées d'abord, par le calcul en bandes actuel, sans changement.
- Les pièces sans poignée remplissent ensuite les rectangles libres de chaque feuille, réduits à la zone x ∈ [p, W − p], avec le placeur par rectangles libres existant.
- Ce qui reste va sur des feuilles en plus, dont la zone utile est la largeur sans les deux profils.
- **Avantage :** les plans avec poignée ne bougent pas ; on réutilise le placeur existant.
- **Coût :** pas optimal quand une autre répartition des bandes laisserait plus de place au milieu.

**B. Couper la pièce sans poignée au bord, en sacrifiant le profil.** La pièce se colle à un bord et on recoupe le profil (p cm de perte) : revient à A, mais en mélangeant les deux sortes de pièces dans les bandes. **Écartée :** complique le calcul en bandes et le rend moins lisible pour l'atelier, sans gain clair.

**C. Panneau ordinaire séparé pour les pièces sans poignée.** **Écartée :** l'atelier n'envoie qu'un panneau par projet, et le but du client est justement d'économiser le panneau J.

## Conception

### Données

- **`Piece.noHandle?: boolean`** (`src/lib/cutting/binpacking.ts`). Vrai = pièce sans poignée. Absent ou faux = pièce avec poignée (comportement actuel). Le champ est ignoré sur un panneau ordinaire.
  - Choix du nom *(choix de l'assistant)* : un champ « négatif » absent par défaut garde intacts les projets et pièces enregistrés, et l'empreinte du calcul ne change pas pour eux.
- **Schéma `/api/optimize`** (`optimize-schema.ts`) : il accepte `noHandle`.
- **Empreinte du calcul** (`plan-inputs.ts`) : elle inclut `noHandle` seulement quand il est vrai, comme `hasHandleProfile` pour la feuille, pour que les empreintes actuelles ne changent pas.
- **Projets enregistrés** : les pièces sont gardées telles quelles, donc le champ revient avec le projet.
- **`Sheet.handleProfileWidth?: number`** (cm). Absent = 3 cm. Pris en compte seulement quand `hasHandleProfile` est vrai.
  - **Panneaux enregistrés** : colonne `handle_profile_width numeric` (nulle = 3 cm) dans `panel_presets`, migration **025** (la v1 a laissé deux migrations 024 : la prochaine est bien 025), reportée dans `FULL_DATABASE_SETUP.sql`. Même lecture de repli sans la colonne que pour `has_handle_profile` (le site déployé avant la migration doit marcher).
  - Mêmes ajouts dans `panel-presets.ts` (panneaux de l'appareil), `panel-form.ts`, `panel-presets-store.ts`.
  - Doublons (`isSamePanel`, `findDuplicatePreset`) : deux panneaux J qui ne diffèrent que par la largeur de profil sont deux panneaux différents *(choix de l'assistant)*.
  - Empreinte du calcul : incluse quand le panneau est J et que la valeur est donnée.
  - Bornes *(choix de l'assistant)* : de 0,5 à 10 cm, et strictement moins de la moitié de la largeur du panneau.
- **`OptimizationResult.handleProfileWidth?: number`** (cm) : présent seulement quand le plan vient du calcul J ; vaut la largeur de profil utilisée. Comme l'atelier n'a qu'un panneau par projet, toutes les feuilles d'un plan J sont des feuilles J, y compris une feuille qui ne contient que des pièces sans poignée. Un champ au niveau du plan suffit (le PDF n'a pas de liste de feuilles, seulement des pièces et des chutes). Voir « Affichage ».

### Calcul

Dans `optimizeCutting2D`, branche panneau J (`runHandlePanelPlan`), après le tri par matière existant (`runHandlePanelWithMaterials`) :

1. **Séparer** les pièces avec poignée et les pièces sans poignée (`noHandle`).
2. **Pièces avec poignée** : calcul en bandes actuel (`layoutHandleSheets`), sans aucun changement. Avec zéro pièce sans poignée, la suite ne fait rien et le plan est identique à aujourd'hui (test de non-régression).
3. **Pièces sans poignée, zone libre des feuilles ouvertes** : pour chaque feuille, dans l'ordre :
   - partir des rectangles libres que donne déjà le calcul en bandes (`freeRects` : bande du milieu, bout de bande, recoupes) ;
   - les **réduire à la zone x ∈ [p, W − p]** et y ∈ [margin, H − margin] ; un rectangle qui sort de cette zone est rogné, un rectangle vide disparaît ;
   - **côté rogné : la limite est p + kerf** (on coupe à p, le trait de scie est pris côté pièce). Un rectangle qui commence déjà au-delà (par exemple la bande du milieu, qui commence à wL + kerf ≥ p) n'est pas touché. Le test « hors profil » vérifie x ≥ p et x + largeur ≤ W − p ;
   - y placer les pièces sans poignée avec le placeur par rectangles libres existant (`tryPlaceOnSheet`, `splitFreeRect`, `pruneFreeRects`). `packSheetWithFreeRects` reçoit pour cela une liste de rectangles de départ facultative ; sans elle, il se comporte exactement comme aujourd'hui ;
   - **meilleur effort, pas de garantie absolue** *(choix de l'assistant)* : on essaie les stratégies existantes (ordre des pièces × sens de coupe) sur les zones libres de la feuille et on garde celle qui place la plus grande surface. Le test « zone libre d'abord » vérifie qu'une pièce qui tient seule dans une zone libre n'ouvre pas de feuille ;
   - les coupes de ce remplissage s'ajoutent à celles de la feuille. La coupe en long qui détache le profil n'est comptée **que si une pièce est placée dans un rectangle rogné** (sur la hauteur de ce rectangle) ;
   - **chutes** : les restes de la zone utile restent des chutes, avec la règle actuelle de chute réutilisable. Les bandes de profil [0, p] et [W − p, W] détachées par un rognage ne sont pas des chutes réutilisables. Un rectangle libre qui n'a reçu aucune pièce reste comme aujourd'hui (non rogné), pour que le plan J sans pièce sans poignée soit identique.
4. **Pièces sans poignée restantes : feuilles en plus.** Une feuille en plus est un panneau J dont on retire les deux profils : zone utile x ∈ [p, W − p], y ∈ [margin, H − margin].
   - On y place les pièces avec le calcul ordinaire (recherche de stratégies), sur une feuille virtuelle de largeur W − 2p, puis on décale les positions de p.
   - Les options de l'artisan s'appliquent à ce calcul comme sur un panneau ordinaire : priorité (`optimizationPriority`) et ramage. La séparation par matière est déjà faite avant (`runHandlePanelWithMaterials`) *(choix de l'assistant)*.
   - On ajoute les deux coupes en long qui retirent les profils (à x = p et x = W − p, sur toute la hauteur) ; les deux profils sont des chutes non réutilisables.
   - La feuille virtuelle va de x = p + kerf à x = W − p − kerf (la coupe de profil se fait à p et le trait de scie est pris côté pièce, comme au point 3), et garde la marge de bord sur ses quatre côtés comme une feuille ordinaire *(choix de l'assistant : plus simple, au prix de 2 × margin de largeur)*.
   - `singleSheetOnly` est respecté : ce qui ne tient pas sur la première feuille est non placé avec le motif existant.
5. **Rotation et ramage des pièces sans poignée** : règles d'un panneau normal. Le ramage du panneau J est toujours lu « dans la hauteur » (`panelGrainOf`, inchangé). Dans `expandPieces`, l'interdiction de tourner sur un panneau J ne s'applique plus qu'aux pièces avec poignée (qui, depuis le 2026-12-03, sont posées dans un seul sens : tournées, la deuxième mesure le long du profil).
6. **Pièce sans poignée trop grande** pour la feuille sans profils dans tous les sens permis : motif et texte que donne le calcul ordinaire pour cette feuille, sans changement (`oversize`).
7. **Chant** : une pièce sans poignée garde ses côtés plaqués tels quels (pas de `handleSideEdges`). Une pièce avec poignée garde la règle de chant du panneau J (depuis le 2026-12-03 : sur les côtés de la deuxième mesure).
8. **`handleSide`** reste absent sur les pièces sans poignée. Le plan J porte `handleProfileWidth`.
9. **Ordre des objectifs** : inchangé pour les pièces avec poignée ; puis aucune feuille en plus tant qu'une pièce sans poignée tient dans une feuille ouverte ; puis le moins de feuilles en plus.

### Affichage (écran, PDF)

- **Repère de feuille J** : aujourd'hui `isHandlePlanSheet(placedPieces, i)` regarde si une pièce de la feuille a `handleSide`. Une feuille qui ne contient que des pièces sans poignée ne serait plus reconnue. Le repère devient : le plan porte `handleProfileWidth`, **ou** (anciens plans enregistrés) une pièce de la feuille a `handleSide`. Il reste lu depuis le plan calculé, jamais depuis la carte panneau (règle de la v1).
- **Bandes de profil dessinées** le long des deux bords : largeur **p** = `handleProfileWidth` du plan, au lieu de la constante 1,2 cm actuelle (`page.tsx` et `HANDLE_PROFILE_CM` dans `export-pdf/route.ts`). Ancien plan sans la valeur → 1,2 cm comme aujourd'hui. Le trait sur chaque pièce à poignée reste tel quel.
- **Pièce sans poignée** : rien de spécial, elle se dessine comme sur un panneau ordinaire (pas de trait de poignée).
- **Mention « Panneau à poignée J »** : sur toutes les feuilles d'un plan J, comme aujourd'hui.

### Saisie

- **Liste des pièces de l'atelier** (`src/components/PiecesManager.tsx`) : **pas de nouvelle colonne** (demande du propriétaire : le tableau doit rester compact). Sur un panneau J en mode 2D, **le bouton de ramage de la ligne devient un bouton « poignée » à 3 états** (choix de l'assistant, le propriétaire n'avait pas de préférence) :
  1. **avec poignée** (par défaut, icône J) : `noHandle` absent ; le ramage de la pièce ne compte pas, comme aujourd'hui ;
  2. **sans poignée, sens fixe** : `noHandle: true`, `grain: 'vertical'` (la première mesure suit la hauteur du panneau) ;
  3. **sans poignée, peut tourner** : `noHandle: true`, `grain: 'none'`.
  - Un appui passe à l'état suivant, puis revient au premier. `title` et `aria-label` traduits, comme le bouton de ramage.
  - La rangée garde exactement sa géométrie actuelle (5 boutons de 18 px dans 98 px sur téléphone, commentaire ligne ~1054). Sur un panneau ordinaire, le bouton de ramage est inchangé.
  - Une pièce sans poignée dont le `grain` vaut `'horizontal'` (réglée avant sur un panneau ordinaire) s'affiche en état 2 et le calcul la traite en sens fixe sur la hauteur, comme le ramage forcé du panneau J.
  - La copie d'une pièce garde `noHandle`.
- **Réglage du panneau** : un champ « Largeur du profil (cm) », visible seulement quand la case « Poignée intégrée (J) » est cochée, dans la liste des panneaux (`PanelForm.tsx`) et sur la carte panneau de l'atelier. Vide = 3 cm, avec « 3 » en indication.
- **Lecture photo** (`src/lib/vision/read-cut-list.ts`) :
  - le modèle renvoie un champ `handle` par ligne **seulement si la fiche a une colonne de poignée** (« اليد », « يد », « poignée », « P ») : `true` si la case porte une marque (tiret, trait, croix, coche), `false` si elle est vide ;
  - sans colonne de poignée, le champ est absent ;
  - `handle: false` donne `noHandle: true` sur la pièce ; `true` ou absent ne met rien ;
  - **garde-fou** *(choix de l'assistant)* : si **toutes** les lignes de la fiche reviennent avec `handle: false`, la colonne est traitée comme absente (aucune pièce `noHandle`). Une colonne de poignée toute vide est plus probablement une mauvaise lecture qu'un projet J sans aucune poignée, et l'erreur coûterait des panneaux à ~1 800 DH ;
  - `noHandle` est posé quel que soit le panneau choisi au moment de la lecture : il est ignoré sur un panneau ordinaire et reprend effet si l'artisan passe sur un panneau J ;
  - **risque à couvrir dans le texte du prompt** : la colonne de poignée contient souvent un tiret « — », qui est aussi le symbole d'un chant dans la colonne des chants. Le prompt dit clairement que la marque de la colonne de poignée n'est jamais un chant, et que les chants se lisent seulement dans leur colonne ou sur les cotes.
- **Textes** dans `src/i18n/messages/{fr,en,ar}.ts`.

### Tests (à écrire avant le code)

- **Non-régression** : un plan J sans aucune pièce `noHandle` est identique à celui d'avant (même instantané que la v1) ; un plan de panneau ordinaire avec des pièces `noHandle` est identique au même plan sans le champ.
- **Hors profil** : sur une batterie de cas aléatoires, aucune pièce sans poignée n'a x < p ou x + largeur > W − p ; aucun chevauchement ; tout reste dans la feuille.
- **Zone libre d'abord** : une pièce sans poignée qui tient au milieu d'une feuille ouverte n'ouvre pas de feuille ; une qui ne tient pas ouvre une feuille en plus, avec ses deux coupes de profil.
- **Rotation** : panneau J sans ramage, plinthe 7 × 263,2 sur un panneau 275 × 120,1 → placée en long ; avec ramage et pièce non libre → `oversize` ; pièce à poignée posée dans un seul sens (v1 : jamais tournée ; depuis le 2026-12-03 : toujours tournée, la deuxième mesure le long du profil).
- **Largeur du profil** : p = 3 par défaut ; p = 5 réduit la zone utile en conséquence ; bornes refusées.
- **Chant** : une pièce sans poignée garde ses quatre côtés marqués ; devis, métrages non comptés et liste exportée concordent.
- **Feuille de pièces sans poignée seulement** : le plan porte `handleProfileWidth` ; l'écran et le PDF dessinent les profils et la mention.
- **Panneaux enregistrés** : la colonne `handle_profile_width` est écrite et relue ; lecture de repli sans la migration.
- **Empreinte du calcul** : change quand on décoche une pièce ou qu'on change p ; ne change pas pour un projet existant.
- **Lecture photo** : une réponse avec `handle: false` donne `noHandle: true` ; sans le champ, rien ; le prompt mentionne la colonne de poignée et le piège du tiret.
- **Saisie** : sur panneau J en 2D, le bouton de ramage devient le bouton poignée et passe par les 3 états (avec poignée → sans poignée sens fixe → sans poignée peut tourner → avec poignée) ; sur panneau ordinaire, il reste le bouton de ramage ; pas de nouvelle colonne ; la copie garde `noHandle` ; le champ de largeur n'apparaît que quand la case J est cochée.
- **Lecture photo, garde-fou** : toutes les lignes à `handle: false` → aucune pièce `noHandle`.

## Laissé au constructeur

- L'ordre exact de remplissage des feuilles ouvertes (plus grandes pièces d'abord, plus grandes zones d'abord, etc.), dans le respect de l'ordre des objectifs.
- La place du bouton poignée sur la rangée téléphone.
- Le découpage en PR. Suggestion : (1) données, migration, calcul et affichage ; (2) saisie et lecture photo. Dans cet ordre, la production n'a jamais un bouton qui ne fait rien. Chaque PR vise `main`.
