# Panneau à poignée intégrée (poignée J) : design

Date : 2026-12-02. Demandé par un client et défini avec le propriétaire dans la conversation.

## Intention

Certains panneaux de façade de cuisine arrivent de l'usine déjà profilés. Ce sont souvent des panneaux laqués brillant. Ils ont une **poignée J moulée tout le long des deux côtés qui suivent la hauteur de la feuille**. Une porte ou un tiroir coupé dans ce panneau n'a de poignée que si l'un de ses côtés touche un de ces bords profilés.

Aujourd'hui QatliA place les pièces librement. Il peut poser une façade au milieu de la feuille, sans poignée, ce qui la rend inutilisable. Un client a demandé que QatliA sache débiter ces panneaux.

## Règles données par le propriétaire

1. **Réglage sur le panneau.** On coche « poignée intégrée » quand on ajoute ou modifie un panneau, à côté de la case ramage. Le réglage se fait dans la liste des panneaux et sur la carte panneau de l'atelier.
2. **Toutes les pièces coupées dans ce panneau ont une poignée.** On ne marque rien sur la fiche.
3. **Le côté poignée est la deuxième mesure** de la pièce (règle du 2026-12-03, approuvée par le propriétaire) : pour « 86.6 × 60.7 », la poignée est sur un côté de 60.7. La fiche d'un vrai client le montre : les pièces y sont écrites hauteur × largeur (portes 86.6 × 60.7, tiroirs 34.5 × 59.4…) et le client dessine le chant en U, dont le côté ouvert est la poignée : ⊓ sur les portes (poignée en bas), ⊔ sur les tiroirs (poignée en haut). Le côté ouvert est un côté de la largeur. Le propriétaire l'a confirmé : sur la porte 86.6 × 60.7, la poignée est sur le côté de 60.7 et les trois autres côtés ont un chant. La pièce est donc posée tournée de 90° : sa largeur longe le profil, sa hauteur traverse la feuille. Pour l'arabe (écriture de droite à gauche), on applique la même règle (deuxième mesure lue).
   - *La v1 (2026-12-02) mettait la poignée sur la première mesure ; cette règle est remplacée.*
4. **Les profils sont sur les deux côtés de la feuille qui suivent sa hauteur.**
7. **Chant sur les côtés de la deuxième mesure** (règle du 2026-12-03). Une pièce a deux côtés de la largeur (`top` et `bottom` dans `EdgeBandingConfig`) : l'un est la poignée, l'autre est libre.
   - Un seul des deux marqué, ou les deux : on compte un chant, sur le côté libre (jamais sur la poignée).
   - Aucun marqué : pas de chant de ce côté-là.
   - Les côtés de la hauteur (`left`, `right`) restent comme lus ou saisis. Le ⊓ du client, lu « 2 chants sur la hauteur, 1 sur la largeur », donne 3 chants : les deux côtés de la hauteur et le côté libre de la largeur. Un □ (4 marqués) donne 3 chants, un ⊔ aussi.
   - La règle vaut par pièce, quelle que soit la bande où le calcul la place.
5. **Calcul en deux bandes (approche A, choisie).**
6. **Repère visible à l'écran et dans le PDF.** Le profil est dessiné le long des deux bords, avec la mention « Panneau à poignée J ».

## Objectifs

- **Placement.** Avec un panneau « poignée intégrée », chaque pièce est posée contre l'un des deux bords profilés. Sa deuxième mesure (largeur) longe le bord : la pièce est toujours tournée de 90° (règle 3, 2026-12-03). Une pièce peut aller dans la bande gauche ou la bande droite. Tournée d'un demi-tour à plat, sa poignée passe de l'autre côté, donc l'artisan n'a pas à choisir.
- **Atelier.** Le plan se découpe comme en atelier : 2 coupes en long, puis des coupes en travers dans chaque bande.
- **Chant.** Le côté poignée n'est jamais plaqué : ni compté dans le devis, ni dessiné en trait de chant.
- **Repère.** L'écran et le PDF montrent clairement qu'il s'agit d'un panneau à poignée J, et de quel côté chaque pièce a sa poignée.
- **Aucun changement pour les panneaux sans la case cochée.** Mêmes plans, mêmes résultats qu'aujourd'hui.

## Non-objectifs (v1)

- **Pièces sans poignée sur ce panneau** (joues, fileurs). Rien sur la fiche ne permet de les distinguer, et le propriétaire ne connaît pas ce besoin. La bande du milieu est de la chute. Plus tard, une case « sans poignée » sur la pièce suffirait.
- **Panneau profilé sur un seul côté**, ou profilé sur les côtés de la largeur. Le propriétaire a dit « normalement » deux côtés.
- **Panneau mixte dans un même projet.** L'atelier n'a qu'un panneau par projet (`setSheets([...])`), donc tout le projet est en mode poignée.
- **Lecture de la fiche.** La lecture photo ne change pas : rien n'est à lire en plus.
- **Export DXF.** Il garde les rectangles tels quels.
- **WhatsApp.** L'aperçu WhatsApp n'utilise pas les panneaux de l'artisan.

## Anti-objectifs (échec même si « ça marche »)

- **Une pièce placée sans toucher un profil.** C'est une façade perdue.
- **Un plan qui rogne le profil.** La marge de bord (`margin`) ne doit pas s'appliquer sur les deux côtés profilés, seulement en haut et en bas.
- **Une pièce aussi large que la feuille utile.** Elle toucherait les deux profils et aurait deux poignées. Elle n'est pas placée et elle est signalée.
- **Toute différence sur un plan de panneau ordinaire.**

## Approches considérées

**A. Deux bandes par feuille (choisie par le propriétaire).**
- **Coupe :** on détache une bande le long de chaque profil, d'une largeur fixe pour toute la hauteur, puis on coupe les pièces en travers dans chaque bande.
- **Bande du milieu :** c'est de la chute.
- **Regroupement :** on groupe dans une même bande les pièces de même largeur.
- **Avantage :** c'est la découpe que fait l'atelier, simple à suivre et simple à fiabiliser.
- **Coût :** un peu de perte quand les largeurs varient.

**B. Placement libre contre les bords** : chaque pièce est posée contre un profil, à la hauteur où elle rentre le mieux, et la largeur varie le long d'un même bord.
- **Avantage :** un peu moins de perte.
- **Écartée :** la découpe en escalier est plus dure à suivre, et le développement est plus long et plus risqué.

On ne réutilise pas les stratégies actuelles du placeur (rectangles libres, bandes partagées) en y ajoutant la contrainte « toucher un bord ». Elles ne savent pas ancrer une pièce à un bord, et les modifier ferait courir un risque aux plans ordinaires (anti-objectif).

## Conception

### Données

- **`Sheet`** (`src/lib/cutting/binpacking.ts`) : nouveau champ `handleProfile?: boolean`. Vrai quand le panneau a la poignée J sur les deux côtés qui suivent la hauteur de la feuille (`height`) : les bords x = 0 et x = width.
- **Panneau saisi plus large que haut** *(choix de l'assistant)* : si la case est cochée et que la largeur dépasse la hauteur, le formulaire avertit : « la poignée suit la hauteur, mettez la grande mesure en premier ». Le calcul garde la règle telle quelle (profils à x = 0 et x = width). L'avertissement apparaît aux trois endroits de saisie : liste des panneaux, carte panneau de l'atelier, panneaux de l'appareil.
- **Schéma `/api/optimize`** (`src/lib/cutting/optimize-schema.ts`) : il accepte ce champ.
- **Panneaux enregistrés :**
  - colonne `has_handle_profile boolean not null default false` dans `panel_presets` (migration **024**), reportée dans `FULL_DATABASE_SETUP.sql` ;
  - le champ est lu et écrit dans `panel-presets-store.ts` ;
  - lecture de repli sans la colonne tant que la migration n'est pas appliquée, sur le modèle de `price_per_sheet` et `isMissingColumnError` ;
  - mêmes ajouts dans `panel-presets.ts` (panneaux de l'appareil) et `panel-form.ts`.
- **Doublons :** `isSamePanel` et `findDuplicatePreset` comptent ce champ. Un panneau à poignée et le même sans poignée sont deux panneaux différents.
- **Empreinte du calcul** (`plan-inputs.ts`, ligne de `s.hasGrain`) : elle inclut ce champ, pour qu'un plan déjà calculé soit refait quand on coche la case.
- **Projets enregistrés :** ils gardent `sheets` tel quel, donc le champ revient avec le projet.
- **`PlacedPiece`** : nouveau champ `handleSide?: 'left' | 'right'`, le bord de la feuille contre lequel la pièce est posée. Il est absent sur un panneau ordinaire.
- **Ramage avec poignée** (confirmé par le propriétaire) :
  - **La case ramage reste utilisable** (décor bois). Le ramage est dessiné sur le plan et mentionné dans le PDF, comme aujourd'hui.
  - **Son sens est forcé** « dans le sens de la hauteur », le seul compatible avec la poignée. Le choix « largeur » est grisé quand la poignée est cochée. Un panneau enregistré avec ramage en largeur et poignée est lu comme ramage en hauteur.
  - **Le réglage « grain » des pièces est ignoré par le calcul** (`none`, `horizontal` compris) : depuis le 2026-12-03, la deuxième mesure suit toujours la hauteur de la feuille (le ramage longe donc la largeur de la pièce).

### Calcul (approche A)

Il est déclenché dans `optimizeCutting2D` quand le panneau a `handleProfile`. C'est une fonction de placement à part ; les plans ordinaires ne passent pas par elle.

1. **Surface utile.** Elle va sur toute la largeur `W`, car on ne rogne pas les profils. En hauteur, on retire la marge de bord en haut et en bas : `H - 2 × margin`.
2. **Chaque pièce** est posée avec sa largeur (deuxième mesure) le long de la hauteur de la feuille, tournée de 90° (`rotated: true`). `expandPieces` échange une fois sa hauteur et sa largeur ; le calcul en bandes ci-dessous voit la pièce telle que posée. *(v1 : sa hauteur longeait la feuille, sans rotation.)*
3. **Pièces écartées.** Une pièce dont la hauteur (qui traverse la feuille) est ≥ `W` n'est pas placée.
   - Nouveau motif `handle_both_sides` dans `UnplacedReasonCode`, avec un texte fr, en et ar : « sa hauteur est aussi grande ou plus grande que la largeur du panneau : elle toucherait les deux poignées ».
   - Une pièce dont la largeur dépasse la hauteur utile garde le motif existant `oversize`.
   - Une pièce non placée garde ses propres mesures (non échangées).
4. **Chaque feuille** a une bande gauche de largeur `wL` et une bande droite de largeur `wR`, avec `wL + kerf + wR ≤ W`.
   - Si `wL + wR = W` à un trait de scie près, il n'y a pas de bande du milieu : une seule coupe en long.
   - Une bande peut rester vide si une seule bande suffit.
5. **Dans une bande,** les pièces sont empilées bout à bout. La somme des hauteurs plus les traits de scie reste ≤ hauteur utile.
   - Une pièce plus étroite que sa bande est recoupée en largeur ; la recoupe est de la chute.
   - Le calcul préfère des bandes de pièces de même largeur.
6. **Ordre des objectifs :** d'abord le moins de feuilles, puis le moins de recoupes (largeurs identiques par bande), puis la plus grande chute réutilisable.
   - La méthode exacte est laissée au constructeur. Point de départ raisonnable : grouper par largeur ; remplir les bandes par la méthode « première bande où ça rentre, plus grandes hauteurs d'abord » ; associer deux bandes par feuille quand leurs largeurs tiennent ensemble.
   - Les options de priorité (`optimizationPriority`) ne s'appliquent pas à ce mode.
   - `singleSheetOnly` est respecté : ce qui ne tient pas est non placé avec le motif existant.
7. **Coupes (`CutInstruction`)**, dans l'ordre :
   - les coupes en long sur toute la hauteur, à x = `wL` et à x = `W - wR` ;
   - les coupes en travers dans chaque bande ;
   - les recoupes de largeur.
   - Le métrage de coupe se calcule comme aujourd'hui, à partir de ces coupes.
8. **Chutes (`Offcut`)** : la bande du milieu, le bout de chaque bande, et les recoupes. On garde la règle actuelle de chute réutilisable (`minReusableOffcutWidth` et `minReusableOffcutHeight`).
9. **`handleSide`** : il vaut `'left'` pour la bande gauche, `'right'` pour la bande droite.

### Chant

- **Règle (2026-12-03, voir règle 7) :** elle s'applique par pièce, jamais par bande. Les côtés de la deuxième mesure sont `top` et `bottom` de la pièce dans `EdgeBandingConfig`. Le lecteur de fiche range un trait unique sur la largeur toujours en `top` (`src/lib/pieces/edge-marks.ts`).
  - Sur un panneau à poignée, `top` et `bottom` deviennent ensemble « un côté libre plaqué » si au moins l'un des deux est marqué, sinon « aucun ». `left` et `right` ne changent pas.
  - La pièce est posée tournée d'un quart de tour dans le sens des aiguilles d'une montre (`edgeSidesOnPlan`, `src/lib/cutting/edge-lines.ts`) : son `bottom` est contre le bord gauche, son `top` contre le bord droit. La poignée est donc `bottom` dans la bande gauche et `top` dans la bande droite ; le chant de largeur est sur l'autre (`handleSideEdges`, `src/lib/cutting/handle-panel.ts`).
  - Le côté poignée n'est jamais compté ni dessiné.
  - *v1 : la règle portait sur `left` et `right` d'une pièce non tournée.*
- **Pourquoi par pièce :** deux exemplaires d'une même pièce doivent avoir le même prix de chant, quelle que soit la bande où le calcul les met.
- **Endroit du changement :** une fonction pure « côtés plaqués effectifs d'une pièce sur panneau à poignée » sert à tous ceux qui lisent les côtés d'une pièce :
  - le coût du chant (`edgeSegmentOf` / `bandedLengthM`) et le recalcul (`repriceCostingInput`) ;
  - les métrages non comptés (`src/lib/uncounted-edges.ts`) ;
  - la liste des pièces exportée (`src/lib/exports/piece-list.ts`), qui garde ainsi un chiffre par ligne ;
  - le dessin des traits (`src/lib/cutting/edge-lines.ts`, qui reçoit en plus `handleSide`).
- **Le calcul en bandes ne regarde pas le chant.**

### Affichage (écran, PDF, admin)

- **Le long des deux bords profilés de la feuille :** une bande dessinée, avec un motif distinct du trait de chant bleu, par exemple un aplat gris foncé de 1 à 1,5 cm à l'échelle avec une petite forme de J. La forme exacte est laissée au constructeur ; elle doit rester lisible en noir et blanc dans le PDF.
- **En-tête de la feuille :** la mention « Panneau à poignée J », en fr, en et ar, à l'écran et dans le PDF, là où s'affiche aujourd'hui la mention de ramage (`export-pdf/route.ts`, autour de `grainLabelBelow`).
- **Sur chaque pièce,** le côté poignée est marqué. Comme la pièce touche le profil dessiné, cela peut suffire ; sinon on ajoute un petit repère sur ce côté.
- **Page projet de l'admin :** elle montre la même chose si elle réutilise le même dessin.
- **`pdf-schema.ts`** porte `handleProfile` sur la feuille et `handleSide` sur la pièce.

### Saisie

- **Liste des panneaux** (`src/components/panels/PanelForm.tsx`, `PanelRow.tsx`) : une case « Poignée intégrée (J) » à côté de la case ramage. La ligne du panneau affiche un petit badge.
- **Carte panneau de l'atelier** (`src/app/(site)/atelier/page.tsx`, près de la case ramage, ligne ~2315) : la même case.
- **Textes** dans les trois catalogues `src/i18n/messages/{fr,en,ar}.ts`.

### Tests (à écrire avant le code)

- Panneau à poignée : chaque pièce placée touche x = 0 ou x = W, est tournée à 90° (sa largeur le long du profil, depuis le 2026-12-03), et a le bon `handleSide`.
- Deux bandes sur une feuille : `wL + kerf + wR ≤ W`, et aucun chevauchement.
- La marge de bord ne s'applique qu'en haut et en bas.
- Une pièce de hauteur ≥ W n'est pas placée, avec le motif `handle_both_sides`.
- Chant sur les côtés de la deuxième mesure (`tests/handle-second-measure.test.js`, sur la fiche du client) :
  - un marqué, un compté ; deux marqués, un compté ; aucun marqué, zéro ;
  - même prix pour deux exemplaires placés l'un dans la bande gauche, l'autre dans la bande droite ;
  - le trait de chant est dessiné sur le côté libre ;
  - la liste des pièces exportée et les métrages non comptés donnent le même total que le devis.
- Avertissement quand la case est cochée sur un panneau plus large que haut.
- Un plan de panneau ordinaire est identique à celui d'avant, en comparant le plan de quelques cas existants.
- Panneaux enregistrés : la colonne est écrite et relue, la lecture de repli fonctionne sans la migration, et les doublons tiennent compte de la case.
- L'empreinte du calcul change quand on coche la case.
- Le PDF : la mention et la bande de profil sont présentes quand la case est cochée, absentes sinon.

## Laissé au constructeur

- L'algorithme exact de répartition en bandes, dans le respect de l'ordre des objectifs ci-dessus.
- Le dessin exact du profil J et du repère sur la pièce.
- Le découpage en PR. Suggestion : (1) données, migration et saisie ; (2) calcul et chant ; (3) affichage écran et PDF. Chaque PR vise `main`.
