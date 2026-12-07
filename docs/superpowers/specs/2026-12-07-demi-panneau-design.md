# Débitage avec demi-panneau : design

Date : 2026-12-07. Demandé par le propriétaire, défini avec lui dans la conversation.

## Intention

Un atelier qui vend des panneaux vend aussi des demi-panneaux. Il veut parfois calculer un débitage « sur 3 panneaux et demi » : le client paie 3 panneaux entiers et un demi, et l'autre moitié du dernier panneau reste à l'atelier.

Aujourd'hui l'atelier n'a qu'une taille de panneau, sans quantité. Le moteur ouvre autant de panneaux entiers qu'il faut, et le prix compte des panneaux entiers : un débitage qui remplit 3 panneaux et un peu plus est affiché et chiffré comme 4.

## Règles données par le propriétaire

1. **Une case à cocher dans le bloc du panneau** de l'atelier : « Débitage avec demi-panneau ».
2. **Case cochée : le dernier panneau du plan est un demi-panneau.**
3. **Le demi-panneau est compté à la moitié du prix du panneau.**
4. ~~Le demi-panneau garde la longueur du panneau.~~ Remplacée le 07/12 par les règles 5 et 6.
5. **L'atelier choisit le sens du demi : horizontal ou vertical** (propriétaire, 07/12). Pour un panneau de 278 × 208, debout (grand côté en hauteur) :
   - **demi vertical** : trait de scie dans la longueur, le demi garde la longueur, **278 × 104** (l'ancienne règle 4) ;
   - **demi horizontal** : trait de scie en travers, le demi garde la largeur, **139 × 208**.
6. **Le panneau à poignée intégrée (J) a aussi le demi-panneau** (propriétaire, 07/12), avec le même choix. Ses deux profils courent le long de la **hauteur saisie** (`Sheet.hasHandleProfile`, `src/lib/cutting/handle-panel.ts` : les côtés `x = 0` et `x = width`), qu'elle soit le grand côté ou non. Sur un panneau J, le sens se lit donc **par rapport aux profils**, pas au grand côté. Pour un panneau J de 278 de haut et 208 de large :
   - **demi horizontal** (139 × 208) : le demi garde **ses deux poignées**. C'est le sens que les ateliers préfèrent pour un panneau J, d'après le propriétaire ;
   - **demi vertical** (278 × 104) : le demi n'a **qu'une poignée**, sur le côté gardé.

## Précisions de l'assistant, présentées au propriétaire et non contredites

- ~~Si les pièces ne tiennent pas dans un demi, le dernier panneau reste entier.~~ Remplacée le 07/12 par la règle 7 du propriétaire : « c'est mieux de garder la moitié, mais on doit informer sur ça ».
- **Règle 7 (propriétaire, 07/12) : case cochée, le dernier panneau reste un demi, même si toutes les pièces n'y tiennent pas.** Les pièces qui ne tiennent pas sont listées comme non placées, et l'atelier est informé, avec ce qu'il peut faire (décocher la case pour un dernier panneau entier). Un débitage qui demande 3,7 panneaux donne 3 panneaux et demi, et la liste des pièces restantes.
- **Case décochée par défaut**, enregistrée avec le projet, avec le sens choisi.
- **Sens par défaut quand on coche la case** *(choix de l'assistant, à confirmer)* : horizontal sur un panneau J (ses deux poignées), vertical sur un panneau simple (l'ancienne règle 4). L'atelier change le sens d'un clic.
- **Atelier seulement.** L'aperçu WhatsApp ne change pas.

## Objectifs

- **Plan juste.** Avec la case cochée, le plan est fait sur N − 1 panneaux entiers et un demi, et le dernier panneau est dessiné à sa vraie taille. Quand les pièces du dernier panneau du plan normal tiennent sur le demi, toutes les pièces sont placées.
- **Atelier informé.** Une pièce qui ne tient pas sur le demi n'est jamais perdue en silence : elle est listée, avec la raison et ce qu'il faut faire.
- **Prix juste.** Le demi-panneau coûte exactement la moitié du panneau.
- **Chiffres cohérents.** Le nombre de panneaux affiché (« 3 panneaux et demi »), le taux de chute, les chutes et le détail du prix parlent tous du même plan : 3 entiers et un demi.
- **Plans existants inchangés.** Case décochée : exactement le même plan et le même prix qu'aujourd'hui.

## Non-objectifs

- **Choisir le sens automatiquement.** C'est l'atelier qui choisit ; le moteur n'essaie pas les deux sens *(choix de l'assistant : la règle 5 laisse le choix à l'atelier)*.
- **Quart de panneau, ou plusieurs demis.** Un demi au plus, toujours le dernier.
- **Barres (mode 1D).** La case n'est pas proposée.
- **Stock de plusieurs tailles dans l'atelier.** L'atelier garde un seul panneau par projet.
- **WhatsApp**, export DXF : inchangés.
- **Suivi de l'autre moitié** (stock de l'atelier). Elle n'apparaît pas dans le plan : ni panneau, ni chute.

## Anti-objectifs (échec même si « ça marche »)

- **Une pièce non placée sans que l'atelier le voie** : chaque pièce qui ne tient pas sur le demi est listée avec sa raison.
- **Une pièce non placée alors que le dernier panneau du plan normal tenait sur le demi.**
- **Un panneau de plus** qu'avec la case décochée (4 entiers et un demi au lieu de 4).
- **Un des N − 1 premiers panneaux différent** de celui du plan normal.
- **Un demi-panneau facturé au prix d'un entier**, ou un entier facturé au prix d'un demi.
- **Un demi dessiné comme un panneau entier**, ou un plan dont le nombre de panneaux, le prix et le dessin ne disent pas la même chose.
- **Toute différence sur un plan quand la case est décochée.**

## Approches considérées

**A. Un vrai demi-panneau en dernier (choisie par le propriétaire).**
- Le moteur calcule le plan normal (N panneaux), garde ses N − 1 premiers panneaux, et repose les pièces du dernier sur un demi-panneau dans le sens choisi par l'atelier. Ce qui ne tient pas est listé comme non placé (règle 7).
- **Avantage :** le dernier panneau a sa vraie taille ; le prix, les chutes et le taux de chute en découlent, parce que le moteur sait déjà gérer des panneaux de tailles différentes (`getStockSequence`, `sheetPricing`).
- **Coût :** le PDF, qui dessine aujourd'hui toutes les feuilles à la taille du panneau, doit connaître la taille du demi. Le moteur ne redistribue pas les pièces entre les panneaux pour faire tenir le demi (voir « Calcul », point 9).

**B. Un panneau entier dessiné avec le trait de coupe.** Les pièces du dernier panneau sont serrées dans une moitié (bande `StripLimit` de la deuxième passe), un trait montre où couper, et le panneau est compté à moitié. **Écartée :** chaque écran a besoin d'un cas particulier « panneau compté à moitié » (dessin, PDF, prix, chutes, taux de chute), avec plus de risques d'erreur sur les prix.

**C. Le prix seulement.** On ne touche pas au plan ; on facture un demi quand les pièces du dernier panneau tombent par hasard dans une moitié. **Écartée :** la case ne marcherait que de temps en temps, alors qu'un réarrangement aurait suffi.

## Conception

Les noms de champs ci-dessous sont des propositions *(choix de l'assistant)* ; le comportement, lui, est fixé.

### Données

- **`OptimizationOptions.halfLastPanel?: 'horizontal' | 'vertical'`** (`src/lib/cutting/binpacking.ts`). Le champ porte à la fois la case et le sens. Absent : comportement actuel.
  - C'est une option du débitage, pas une propriété du panneau : elle n'entre pas dans les panneaux enregistrés (`panel_presets`), et choisir un autre panneau enregistré ne change ni la case ni le sens. Pas de migration.
  - **Schéma `/api/optimize`** (`optimize-schema.ts`) : il accepte le champ.
  - **Empreinte du calcul** (`src/lib/plan-inputs.ts`) : elle inclut le champ seulement quand il est présent, pour que les empreintes actuelles ne changent pas.
  - **Projets enregistrés** : la case et le sens reviennent avec le projet, comme les autres options. Un projet enregistré avant : case décochée.
- **`OptimizationResult.halfPanel?: { sheetIndex: number; width: number; height: number; cut: 'horizontal' | 'vertical' }`** (cm). Présent seulement quand le plan se termine par un demi-panneau. Au niveau du plan, comme `handleProfileWidth`, parce que le PDF ne reçoit pas de liste de feuilles.
- **`sheetsUsed` reste le nombre de feuilles dessinées** (4 pour « 3 panneaux et demi »). La restauration des projets (`restore.ts`), la colonne `sheets_used` et le schéma du PDF comptent des feuilles entières et ne changent pas. Le nombre **affiché** vaut `sheetsUsed − 0,5` quand `halfPanel` est présent.

### Le demi-panneau

- **Taille d'un panneau simple**, le panneau étant pris debout (grand côté en hauteur, quel que soit le sens de saisie) :
  - **vertical** : le grand côté est gardé ; le petit côté vaut `(petit côté − épaisseur de lame) / 2`. 278 × 208 → 278 × 104 ;
  - **horizontal** : le petit côté est gardé ; le grand côté vaut `(grand côté − épaisseur de lame) / 2`. 278 × 208 → 139 × 208 ;
  - panneau carré : « vertical » coupe la largeur, « horizontal » la hauteur.
- **Marge de bord** : elle s'applique sur les quatre côtés du demi, comme sur un panneau entier *(choix de l'assistant : plus simple, au prix d'une marge sur le côté scié)*.
- **Matériau, couleur, nom, ramage** : ceux du panneau. Le sens du ramage ne change pas : le trait de scie coupe le panneau sans le tourner, dans un sens comme dans l'autre.
- **Panneau J** (règle 6) : le sens se lit par rapport aux profils, jamais au grand côté. La largeur du profil (`handleProfileWidth`) est celle du panneau.
  - **horizontal** : trait de scie **en travers des profils**. La hauteur saisie vaut `(hauteur − épaisseur de lame) / 2`, la largeur est gardée, et le demi garde ses deux profils. 278 de haut × 208 → 139 × 208 ; saisi 208 de haut × 278 → 104 × 278, toujours deux profils.
    - **Calcul** : les N − 1 premières feuilles sont celles du plan J normal P. Les pièces de la dernière feuille de P sont reposées par `layoutHandleSheets` sur une feuille de la taille du demi. Le demi remplace la dernière feuille ; les pièces qui n'y tiennent pas sont non placées (règle 7). `layoutHandleSheets` ne reçoit qu'une taille de feuille : il n'a pas besoin d'une liste de tailles.
  - **vertical** : trait de scie **parallèle aux profils**. La largeur saisie vaut `(largeur − épaisseur de lame) / 2`, la hauteur est gardée, et le demi n'a qu'un profil, sur un seul côté de la hauteur. Le profil gardé est dessiné à gauche *(choix de l'assistant : les deux moitiés sont symétriques)*. Les pièces à poignée se rangent toutes en une bande contre ce profil ; les pièces sans poignée vont dans le reste, comme aujourd'hui. C'est le seul calcul nouveau du côté J.
  - Une pièce à poignée qui ne tient pas sur le demi (trop longue pour 139 en horizontal) est non placée, comme toute pièce (règle 7).
  - **Icône** du choix du sens sur un panneau J : dessinée à la proportion du panneau tel qu'il est saisi, les profils sur ses côtés de hauteur. Le trait « horizontal » coupe donc toujours en travers des profils dessinés.
- **Prix** : exactement la moitié du prix du panneau entier, que ce prix vienne de l'artisan (`pricePerSheet`) ou du catalogue au m² (`sheetPricing`). On ne le recalcule pas à la surface : avec une lame non nulle, la surface du demi est un peu inférieure à la moitié, et le propriétaire a demandé « la moitié du prix ».

### Calcul

Dans `optimizeCutting2D` : le calcul ordinaire (`runStrategySearch`, et par groupe dans `runMaterialGroupedSearch`) et le calcul J (`runHandlePanelPlan`). L'option est ignorée en mode 1D, et quand `sheets` contient plus d'une entrée de stock *(choix de l'assistant : l'atelier n'en envoie qu'une)*.

1. **Plan normal** P, comme aujourd'hui, deuxième passe comprise : N feuilles. C'est le plan que l'atelier voit case décochée.
2. **Option cochée et N ≥ 1** : les N − 1 premières feuilles de P sont gardées telles quelles. Les pièces de la dernière feuille de P sont reposées sur une feuille de la taille du demi, avec chaque stratégie de placement (`packSheetWithStrategy`) ; on garde celle qui laisse le moins de pièces, puis celle qui pose la plus grande surface, puis la première.
3. **Pièces qui ne tiennent pas sur le demi** (règle 7) : non placées, avec le motif `half_panel` et sa phrase. Les pièces que P ne plaçait déjà pas gardent leur motif ; elles ne sont pas proposées au demi.
4. **Aucune pièce ne tient sur le demi** : pas de dernière feuille. Le plan a N − 1 feuilles, sans `halfPanel`, et toutes les pièces de la dernière feuille de P sont non placées avec le motif `half_panel`.
5. **Taux de chute et surface** : calculés sur N − 1 entiers et un demi.
6. **« Un seul panneau » (`singleSheetOnly`)** : même règle avec N = 1 : le plan est un demi-panneau.
7. **Matériaux séparés** : l'atelier n'a qu'un panneau, donc un seul groupe reçoit des feuilles ; le demi est sa dernière feuille.
8. **Plan déterministe** : le même débitage donne toujours le même plan, case cochée ou non.
9. **Durée et limite assumée** *(choix de l'assistant, mesuré le 07/12)* : le calcul actuel prend déjà 14 s pour 500 pièces et 75 s pour 1000 sur la machine de développement, pour un budget de 60 s (`maxDuration` de `/api/optimize`). Refaire tout le calcul avec « N − 1 entiers et un demi » le doublerait : exclu. Reposer la dernière feuille ne coûte qu'un panneau. En contrepartie, le moteur ne déplace pas de pièces entre les N − 1 premiers panneaux et le demi : une pièce trop large pour le demi reste non placée même si un échange avec un panneau entier l'aurait casée. L'atelier en est informé et peut décocher la case.

### Affichage

- **Case** dans le bloc du panneau de l'atelier, avec les cases « Panneau avec ramage » et « Poignée intégrée (J) ». Cachée en mode 1D seulement : elle est proposée aussi sur un panneau J.
- **Choix du sens**, sous la case quand elle est cochée : deux boutons, **chacun avec une icône** qui montre le sens d'un coup d'œil (propriétaire, 07/12 : « c'est plus clair pour l'utilisateur »).
  - **L'icône** : le panneau debout (rectangle plus haut que large), coupé par le trait de scie, **horizontal** sur un bouton, **vertical** sur l'autre. La moitié gardée est remplie, l'autre reste vide, en pointillé *(choix de l'assistant)*.
  - **Panneau J** : les deux profils de poignée sont dessinés sur les grands côtés de l'icône. On voit ainsi que le demi horizontal les garde tous les deux, et que le demi vertical n'en garde qu'un.
  - **Sous l'icône** : la taille du demi calculée sur le panneau de l'atelier, dans l'unité choisie (« 139 × 208 », « 278 × 104 »). Sur un panneau J, en plus : « 2 poignées » ou « 1 poignée ».
  - **Le mot** « Horizontal » ou « Vertical » reste dans le nom accessible du bouton (`aria-label`) et dans la bulle d'aide. À l'écran, l'icône et la taille suffisent *(choix de l'assistant : sur un téléphone, deux boutons avec icône, mot et taille seraient trop serrés)*.
  - **Bouton choisi** : bordure et fond de la couleur de la marque, comme les autres choix de l'atelier (`aria-pressed`).
  - **Icônes** dessinées en SVG dans le composant, à la proportion du panneau de l'atelier. Elles ne viennent pas d'une bibliothèque, qui n'a ni le trait de scie ni les poignées J.
  - **Sens d'écriture** : l'icône n'est pas inversée en arabe. Un trait vertical reste vertical.
- **Dessin** : la dernière feuille est dessinée à la taille du demi, avec la mention « Demi-panneau 278 × 104 » dans l'unité choisie. Sur un panneau J, seuls les profils que le demi garde sont dessinés.
- **Nombre de panneaux** : « 3 panneaux et demi » ; pour un demi seul, « un demi-panneau ». En anglais « 3½ panels », « half a panel » ; en arabe « 3 ألواح ونص », « نص لوح ». Partout où le plan de ce projet affiche un nombre de panneaux au client : atelier, PDF, historique.
- **Détail du prix** (`src/lib/cost-detail.ts`) : une ligne pour les panneaux entiers, une ligne « Demi-panneau » à la moitié du prix.
- **PDF** (`pdf-schema.ts`, `export-pdf/route.ts`) : le schéma accepte `halfPanel` ; la feuille indiquée est dessinée à sa taille, avec la mention. Sans le champ (ancien client, ancien plan) : comme aujourd'hui. Une valeur abîmée se lit comme absente, jamais un refus.
- **Pièces qui ne tiennent pas sur le demi** (règle 7) : elles apparaissent dans l'alerte « pièces non placées » qui existe déjà, chacune avec « ne tient pas sur le demi-panneau ». Une ligne sous le titre de l'alerte dit quoi faire : « Décochez « Débitage avec demi-panneau » pour les placer sur un panneau entier. »
- **Textes** dans `src/i18n/messages/{fr,en,ar}.ts`, en mots simples.

### Tests (à écrire avant le code)

- **Non-régression** : case décochée, les plans de référence existants sont identiques (mêmes instantanés), prix compris.
- **Le demi est pris** : un débitage qui remplit 3 panneaux et moins d'un demi-panneau en longueur donne 4 feuilles, la dernière de `(largeur − lame) / 2`, et `halfPanel` la désigne.
- **Le demi ne suffit pas** (règle 7) : le reste dépasse le demi → la dernière feuille est quand même le demi, `halfPanel` la désigne, et les pièces en trop sont non placées avec le motif `half_panel`. Les N − 1 premières feuilles sont celles de la case décochée.
- **Rien ne tient sur le demi** : N − 1 feuilles, pas de `halfPanel`, les pièces de la dernière feuille non placées avec le motif `half_panel`.
- **Sens vertical** : une pièce de 230 de long tient dans le demi (278 × 104) ; une pièce de 120 × 120 sur le dernier panneau est non placée.
- **Sens horizontal** : une pièce de 120 × 120 tient dans le demi (139 × 208) ; une pièce de 230 de long sur le dernier panneau est non placée.
- **Même débitage, deux sens** : le sens choisi est celui du demi dessiné, jamais l'autre.
- **Panneau saisi « à l'envers »** (208 × 278) : « vertical » garde toujours le grand côté, « horizontal » le petit.
- **Panneau J, horizontal** : le demi (139 × 208) a ses deux profils ; les pièces à poignée touchent un des deux ; le plan des N − 1 premiers panneaux est celui du calcul J actuel, et seules les pièces de la dernière feuille sont reposées sur le demi.
- **Panneau J saisi à l'envers** (208 de haut × 278 de large, profils sur les côtés de 208) : « horizontal » donne 104 × 278 avec ses deux profils, jamais un demi qui coupe les profils ; « vertical » donne 208 × 139 avec un profil.
- **Panneau J, vertical** : le demi (278 × 104) a un profil ; toutes ses pièces à poignée le touchent ; aucune pièce sur l'emplacement du profil retiré n'est comptée comme posée contre une poignée.
- **Panneau J, demi insuffisant** : une pièce à poignée trop longue pour le demi → non placée avec le motif `half_panel` ; le demi reste la dernière feuille.
- **Plan sain** : sur une batterie de cas aléatoires, case cochée, pas plus de feuilles qu'avec la case décochée, les N − 1 premières identiques, chaque pièce soit placée soit listée non placée (aucune perdue), aucune pièce hors de sa feuille, aucun chevauchement ; et quand la dernière feuille du plan normal tient sur le demi, aucune pièce non placée.
- **Prix** : demi = moitié exacte du panneau, avec le prix de l'artisan et avec le prix du catalogue, lame nulle et non nulle ; le détail du prix a ses deux lignes ; le PDF recalcule le même total.
- **Taux de chute** : calculé sur N − 1 entiers et un demi.
- **« Un seul panneau »** : tout tient dans un demi → une feuille, un demi ; si une partie seulement tient, le demi reste (règle 7) et ce qui ne tient pas est listé non placé avec le motif `half_panel` ; si rien ne tient, pas de demi (Calcul, point 4). Jamais un panneau entier à la place.
- **Mode 1D** : l'option ne change rien au plan ; la case n'est pas affichée.
- **Empreinte du calcul** : change quand on coche la case et quand on change de sens ; ne change pas pour un projet existant.
- **Projet enregistré** : la case, le sens et le plan avec demi reviennent à l'ouverture.
- **Choix du sens** : deux boutons à icône, chacun avec son `aria-label` (« Horizontal », « Vertical » dans les trois langues) et `aria-pressed` ; la taille sous chaque icône est celle du demi calculé ; sur un panneau J, l'icône dessine les profils et le bouton dit « 2 poignées » ou « 1 poignée ».
- **Affichage** : « 3 panneaux et demi » et « un demi-panneau » dans les trois langues ; la mention sur la dernière feuille, à l'écran et dans le PDF ; dans l'alerte des pièces non placées, la raison « ne tient pas sur le demi-panneau » et la ligne « Décochez… ».

## Laissé au constructeur

- Les noms exacts des champs et la façon de limiter le deuxième calcul à N feuilles.
- Repartir des points de reprise ou refaire le calcul entier, selon ce qui tient dans le budget de durée.
- Le nombre de panneaux dans l'admin (fiche client, projet) : le même texte que l'atelier si c'est simple, sinon inchangé.
- Le libellé exact de la case et de la ligne « Décochez… », dans les trois langues.
- Le découpage en PR. Suggestion :
  1. calcul, prix et résultat pour un panneau simple, dans les deux sens, sans case visible ;
  2. case, choix du sens, affichage, PDF et textes ;
  3. panneau J, sens horizontal (le calcul J actuel sur un panneau plus court) ;
  4. panneau J, sens vertical (la bande contre un seul profil).

  Chaque PR vise `main`. Tant que la 4 n'est pas faite, le bouton « Vertical » n'est pas proposé sur un panneau J.

  Découpage retenu (07/12) : les points 1 et 2 dans une seule PR, pour que le propriétaire puisse essayer la case sur l'aperçu avant de fusionner (plan `docs/superpowers/plans/2026-12-07-demi-panneau-panneau-simple.md`). Tant que le panneau J n'est pas fait, la case n'est pas proposée sur un panneau J. Le panneau J (points 3 et 4) a son propre plan, après la fusion.
