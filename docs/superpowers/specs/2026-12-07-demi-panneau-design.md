# Débitage avec demi-panneau : design

Date : 2026-12-07. Demandé par le propriétaire, défini avec lui dans la conversation.

## Intention

Un atelier qui vend des panneaux vend aussi des demi-panneaux. Il veut parfois calculer un débitage « sur 3 panneaux et demi » : le client paie 3 panneaux entiers et un demi, et l'autre moitié du dernier panneau reste à l'atelier.

Aujourd'hui l'atelier n'a qu'une taille de panneau, sans quantité. Le moteur ouvre autant de panneaux entiers qu'il faut, et le prix compte des panneaux entiers : un débitage qui remplit 3 panneaux et un peu plus est affiché et chiffré comme 4.

## Règles données par le propriétaire

1. **Une case à cocher dans le bloc du panneau** de l'atelier : « Débitage avec demi-panneau ».
2. **Case cochée : le dernier panneau du plan est un demi-panneau.**
3. **Le demi-panneau est compté à la moitié du prix du panneau.**
4. **Le demi-panneau garde la longueur du panneau** (son plus grand côté) ; c'est le petit côté qui est coupé en deux. Pour un panneau de 278 × 208 : un demi de 278 × 104.

## Précisions de l'assistant, présentées au propriétaire et non contredites

- **Si les pièces ne tiennent pas dans un demi, le dernier panneau reste entier.** Un débitage qui demande 3,7 panneaux donne 4 panneaux, pas 4 et demi.
- **Case décochée par défaut**, enregistrée avec le projet.
- **Atelier seulement.** L'aperçu WhatsApp ne change pas.

## Objectifs

- **Plan juste.** Avec la case cochée, quand toutes les pièces du plan normal tiennent sur N − 1 panneaux entiers et un demi, le plan est fait ainsi, et le dernier panneau est dessiné à sa vraie taille.
- **Prix juste.** Le demi-panneau coûte exactement la moitié du panneau.
- **Chiffres cohérents.** Le nombre de panneaux affiché (« 3 panneaux et demi »), le taux de chute, les chutes et le détail du prix parlent tous du même plan : 3 entiers et un demi.
- **Plans existants inchangés.** Case décochée : exactement le même plan et le même prix qu'aujourd'hui.

## Non-objectifs

- **Demi-panneau coupé en travers** (139 × 208). Un seul sens, celui de la règle 4.
- **Quart de panneau, ou plusieurs demis.** Un demi au plus, toujours le dernier.
- **Panneau à poignée J.** Un demi de panneau J n'a qu'un profil, ce qui demande un autre calcul. La case n'est pas proposée sur un panneau J *(choix de l'assistant)*.
- **Barres (mode 1D).** La case n'est pas proposée.
- **Stock de plusieurs tailles dans l'atelier.** L'atelier garde un seul panneau par projet.
- **WhatsApp**, export DXF : inchangés.
- **Suivi de l'autre moitié** (stock de l'atelier). Elle n'apparaît pas dans le plan : ni panneau, ni chute.

## Anti-objectifs (échec même si « ça marche »)

- **Une pièce de moins placée** qu'avec la case décochée.
- **Un panneau de plus** qu'avec la case décochée (4 entiers et un demi au lieu de 4).
- **Un demi-panneau facturé au prix d'un entier**, ou un entier facturé au prix d'un demi.
- **Un demi dessiné comme un panneau entier**, ou un plan dont le nombre de panneaux, le prix et le dessin ne disent pas la même chose.
- **Toute différence sur un plan quand la case est décochée.**

## Approches considérées

**A. Un vrai demi-panneau en dernier (choisie par le propriétaire).**
- Le moteur calcule le plan normal (N panneaux), puis refait le calcul avec N − 1 panneaux entiers et un panneau de demi-largeur. Si tout rentre, il garde ce plan, sinon le plan normal.
- **Avantage :** le dernier panneau a sa vraie taille ; le prix, les chutes et le taux de chute en découlent, parce que le moteur sait déjà gérer des panneaux de tailles différentes (`getStockSequence`, `sheetPricing`).
- **Coût :** un deuxième calcul ; le PDF, qui dessine aujourd'hui toutes les feuilles à la taille du panneau, doit connaître la taille du demi.

**B. Un panneau entier dessiné avec le trait de coupe.** Les pièces du dernier panneau sont serrées dans une moitié (bande `StripLimit` de la deuxième passe), un trait montre où couper, et le panneau est compté à moitié. **Écartée :** chaque écran a besoin d'un cas particulier « panneau compté à moitié » (dessin, PDF, prix, chutes, taux de chute), avec plus de risques d'erreur sur les prix.

**C. Le prix seulement.** On ne touche pas au plan ; on facture un demi quand les pièces du dernier panneau tombent par hasard dans une moitié. **Écartée :** la case ne marcherait que de temps en temps, alors qu'un réarrangement aurait suffi.

## Conception

Les noms de champs ci-dessous sont des propositions *(choix de l'assistant)* ; le comportement, lui, est fixé.

### Données

- **`OptimizationOptions.halfLastPanel?: boolean`** (`src/lib/cutting/binpacking.ts`). Absent ou faux : comportement actuel.
  - C'est une option du débitage, pas une propriété du panneau : elle n'entre pas dans les panneaux enregistrés (`panel_presets`), et choisir un autre panneau enregistré ne change pas la case. Pas de migration.
  - **Schéma `/api/optimize`** (`optimize-schema.ts`) : il accepte le champ.
  - **Empreinte du calcul** (`src/lib/plan-inputs.ts`) : elle inclut le champ seulement quand il est vrai, pour que les empreintes actuelles ne changent pas.
  - **Projets enregistrés** : la case revient avec le projet, comme les autres options. Un projet enregistré avant : case décochée.
- **`OptimizationResult.halfPanel?: { sheetIndex: number; width: number; height: number }`** (cm). Présent seulement quand le plan se termine par un demi-panneau. Au niveau du plan, comme `handleProfileWidth`, parce que le PDF ne reçoit pas de liste de feuilles.
- **`sheetsUsed` reste le nombre de feuilles dessinées** (4 pour « 3 panneaux et demi »). La restauration des projets (`restore.ts`), la colonne `sheets_used` et le schéma du PDF comptent des feuilles entières et ne changent pas. Le nombre **affiché** vaut `sheetsUsed − 0,5` quand `halfPanel` est présent.

### Le demi-panneau

- **Taille.** Le grand côté du panneau est gardé. Le petit côté vaut `(petit côté − épaisseur de lame) / 2`. Panneau carré : on coupe la largeur.
- **Marge de bord** : elle s'applique sur les quatre côtés du demi, comme sur un panneau entier *(choix de l'assistant : plus simple, au prix d'une marge sur le côté scié)*.
- **Matériau, couleur, nom, ramage** : ceux du panneau. Le sens du ramage ne change pas, puisque la longueur est gardée.
- **Prix** : exactement la moitié du prix du panneau entier, que ce prix vienne de l'artisan (`pricePerSheet`) ou du catalogue au m² (`sheetPricing`). On ne le recalcule pas à la surface : avec une lame non nulle, la surface du demi est un peu inférieure à la moitié, et le propriétaire a demandé « la moitié du prix ».

### Calcul

Dans `optimizeCutting2D`, sur le calcul ordinaire seulement (`runStrategySearch`, et par groupe dans `runMaterialGroupedSearch`). L'option est ignorée sur un panneau J, en mode 1D, et quand `sheets` contient plus d'une entrée de stock *(choix de l'assistant : l'atelier n'en envoie qu'une)*.

1. **Plan normal** P, comme aujourd'hui : N feuilles, k pièces placées.
2. **Option cochée et N ≥ 1** : nouveau calcul avec le stock « N − 1 panneaux entiers, puis un demi », **limité à N feuilles** (sans cette limite, `getSheetForIndex` continuerait avec des demis).
3. **On garde le plan avec demi** seulement s'il place au moins k pièces sur N feuilles au plus, la dernière étant le demi. Sinon on garde P, sans aucune différence avec la case décochée.
4. **Deuxième passe** (plus grande chute d'un seul morceau, `keepLargestRemnantWhole`) : elle s'applique au plan gardé comme aujourd'hui. Elle ne déplace déjà un panneau qu'entre panneaux de la même entrée de stock, donc le demi reste le dernier.
5. **Taux de chute et surface** : calculés sur N − 1 entiers et un demi (ils découlent de `totalAreaAvailable`).
6. **« Un seul panneau » (`singleSheetOnly`)** : même règle avec N = 1. Le plan est un demi-panneau si toutes les pièces que P place y tiennent.
7. **Matériaux séparés** : l'atelier n'a qu'un panneau, donc un seul groupe reçoit des feuilles ; le demi est sa dernière feuille.
8. **Plan déterministe** : le même débitage donne toujours le même plan, case cochée ou non.
9. **Durée** : le deuxième calcul doit tenir dans le budget de `/api/optimize` (`MAX_EXPANDED_PIECES`, `maxDuration`). Les N − 1 premiers panneaux sont identiques à ceux du premier calcul : il peut repartir de ses points de reprise (`checkpoints`) au dernier panneau au lieu de tout refaire.

### Affichage

- **Case** dans le bloc du panneau de l'atelier, avec les cases « Panneau avec ramage » et « Poignée intégrée (J) ». Cachée en mode 1D et sur un panneau J.
- **Dessin** : la dernière feuille est dessinée à la taille du demi, avec la mention « Demi-panneau 278 × 104 » dans l'unité choisie.
- **Nombre de panneaux** : « 3 panneaux et demi » ; pour un demi seul, « un demi-panneau ». En anglais « 3½ panels », « half a panel » ; en arabe « 3 ألواح ونص », « نص لوح ». Partout où le plan de ce projet affiche un nombre de panneaux au client : atelier, PDF, historique.
- **Détail du prix** (`src/lib/cost-detail.ts`) : une ligne pour les panneaux entiers, une ligne « Demi-panneau » à la moitié du prix.
- **PDF** (`pdf-schema.ts`, `export-pdf/route.ts`) : le schéma accepte `halfPanel` ; la feuille indiquée est dessinée à sa taille, avec la mention. Sans le champ (ancien client, ancien plan) : comme aujourd'hui. Une valeur abîmée se lit comme absente, jamais un refus.
- **Case cochée mais demi impossible** : une ligne discrète sous le résultat, « Les pièces ne tiennent pas sur un demi-panneau : le dernier panneau est entier. » *(choix de l'assistant : sans elle, l'artisan croit que la case ne marche pas)*.
- **Textes** dans `src/i18n/messages/{fr,en,ar}.ts`, en mots simples.

### Tests (à écrire avant le code)

- **Non-régression** : case décochée, les plans de référence existants sont identiques (mêmes instantanés), prix compris.
- **Le demi est pris** : un débitage qui remplit 3 panneaux et moins d'un demi-panneau en longueur donne 4 feuilles, la dernière de `(largeur − lame) / 2`, et `halfPanel` la désigne.
- **Le demi est refusé** : le reste dépasse le demi → plan identique à la case décochée, pas de `halfPanel`.
- **Sens** : une pièce de 230 de long tient dans le demi (278 × 104) ; une pièce de 120 × 120 sur le dernier panneau empêche le demi.
- **Panneau saisi « à l'envers »** (208 × 278) : le demi garde toujours le grand côté.
- **Jamais pire** : sur une batterie de cas aléatoires, case cochée, autant de pièces placées et pas plus de feuilles qu'avec la case décochée ; aucune pièce hors de sa feuille, aucun chevauchement.
- **Prix** : demi = moitié exacte du panneau, avec le prix de l'artisan et avec le prix du catalogue, lame nulle et non nulle ; le détail du prix a ses deux lignes ; le PDF recalcule le même total.
- **Taux de chute** : calculé sur N − 1 entiers et un demi.
- **« Un seul panneau »** : tout tient dans un demi → une feuille, un demi ; sinon un panneau entier comme aujourd'hui.
- **Panneau J, mode 1D** : l'option ne change rien au plan ; la case n'est pas affichée.
- **Empreinte du calcul** : change quand on coche la case ; ne change pas pour un projet existant.
- **Projet enregistré** : la case et le plan avec demi reviennent à l'ouverture.
- **Affichage** : « 3 panneaux et demi » et « un demi-panneau » dans les trois langues ; la mention sur la dernière feuille, à l'écran et dans le PDF ; la ligne « demi impossible ».
- **Deuxième passe** : sur un plan avec demi, le demi reste la dernière feuille.

## Laissé au constructeur

- Les noms exacts des champs et la façon de limiter le deuxième calcul à N feuilles.
- Repartir des points de reprise ou refaire le calcul entier, selon ce qui tient dans le budget de durée.
- Le nombre de panneaux dans l'admin (fiche client, projet) : le même texte que l'atelier si c'est simple, sinon inchangé.
- Le libellé exact de la case et de la ligne « demi impossible », dans les trois langues.
- Le découpage en PR. Suggestion : (1) calcul, prix et résultat, sans case visible ; (2) case, affichage, PDF et textes. Chaque PR vise `main`.
