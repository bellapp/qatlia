# Quantité panneaux : plusieurs tailles de panneau en stock, avec leurs quantités

*Conception, 2026-12-08. Demande d'un client, relayée par le propriétaire, capture de CutList Optimizer à l'appui.*

## Intention

Un artisan a dans son atelier, en plus de ses panneaux entiers, de **grands morceaux** restés d'anciens travaux (par exemple 278 × 75, 200 × 90). Il veut les **saisir avec leurs quantités** pour que QatliA place les pièces dessus et qu'il achète moins de panneaux neufs. C'est la fonction « stock » de CutList Optimizer :

```
Longueur  Largeur  Qté
278       208      3
278       75       1
200       90       1
```

Aujourd'hui l'atelier ne connaît qu'**un** panneau, utilisé autant de fois que nécessaire.

## Décisions du propriétaire

1. **Une section « Quantité panneaux » sous le panneau actuel** (option 1 de trois). Le formulaire du panneau ne change pas (matériau, couleur, prix, ramage, J, préréglages). La section liste les autres tailles, chacune avec ses mesures et sa quantité ; elles reprennent tout le reste du panneau principal. Le nom « Quantité panneaux » vient du propriétaire (pas « Chutes »).
2. **Le stock saisi est une limite stricte.** Ce qui ne rentre pas dans le stock est déclaré **non placé**, comme dans CutList Optimizer.
3. **Prix d'un panneau de la liste = prix du panneau principal × (sa surface / surface du panneau principal).** Exemple : 278 × 75 coûte 75/208 du prix du 278 × 208.
4. **La case « Débitage avec demi-panneau » disparaît de l'atelier, partout, J compris** (2026-12-08 : « la solution est plus générale… pour ne pas perturber l'utilisateur »). Un demi devient une ligne de la liste (278 × 104, quantité 1).
5. **« Quantité panneaux » existe aussi sur le panneau J** (« un grand morceau du panneau J » se garde comme un morceau de panneau simple). **Le nombre de poignées de chaque ligne est déduit de sa taille**, sans choix à faire (voir « Panneau J »).

Les autres approches écartées : un tableau où chaque ligne est un panneau complet (matériau, couleur, prix par ligne : trop lourd à saisir au téléphone, formulaire à refaire) ; une copie exacte du tableau de CutList Optimizer (perd « quantité vide = autant que nécessaire » et le prix à la surface).

## Ce que voit l'artisan

```
Panneau          278 × 208   [matériau, couleur, prix, ramage… inchangés]
                 Quantité [   ]   vide = autant que nécessaire

Quantité panneaux
                 278 × 75    Qté [1]   ✕
                 200 × 90    Qté [1]   ✕
                 [+ Ajouter un panneau]
```

- **Quantité du panneau principal** *(proposition acceptée, 2026-12-08)* : un champ nouveau, **vide par défaut = autant que nécessaire**, exactement le comportement d'aujourd'hui. Un nombre saisi devient une limite.
- **Lignes ajoutées** : longueur, largeur, quantité (1 par défaut, entier de 1 à 100). On peut en supprimer une. Elles n'ont **pas** de quantité vide : une ligne ajoutée est toujours limitée.
- **Ce qu'elles reprennent du panneau principal** au moment du calcul : matériau, couleur, épaisseur de lame et marge, ramage et son sens, libellé. Modifier le panneau principal (y compris choisir un préréglage) **ne supprime jamais** les lignes ajoutées.
- **Mesures** dans l'unité d'affichage de l'atelier (cm ou mm), comme le panneau.
- **Une ligne plus grande que le panneau principal** est acceptée (un artisan peut avoir un grand panneau d'une autre taille). Son prix suit la même règle de surface.

### Panneau J

Sur un panneau à poignée intégrée, le champ Quantité et la section « Quantité panneaux » sont là, comme sur un panneau simple. Chaque ligne affiche le nombre de poignées que le calcul en déduit :

```
Quantité panneaux
  139 × 208   Qté 1   2 poignées   ✕
  278 × 104   Qté 1   1 poignée    ✕
```

**Règle** (lue par rapport aux poignées, jamais par rapport au grand côté, comme pour le demi-panneau J : un J saisi couché, 208 de haut × 278 de large, se lit de la même façon) :

- la mesure **en travers des poignées** de la ligne est **égale** à celle du panneau principal (208) : le morceau a été coupé en travers, il garde **2 poignées** ;
- elle est **plus petite** : il a été coupé le long des poignées, il garde **1 poignée**, d'un côté — le même cas que le demi vertical de la PR #209, que le calcul sait déjà traiter (`profiles: 'left'`) ;
- elle est **plus grande** : impossible pour un morceau de ce panneau ; la ligne est refusée à la saisie avec un message *(choix du développeur de la conception)*.

Une bande coupée au milieu du panneau n'a aucune poignée et a la même taille qu'un morceau à 1 poignée : **non gérée** (rare ; l'artisan n'a pas de raison de la garder comme panneau J).

Les mesures **le long des poignées** (278 ou moins) sont libres.

Le calcul J actuel n'utilise qu'**une** taille de panneau, illimitée : il doit apprendre, en mode stock limité, à utiliser plusieurs tailles, chacune avec sa limite et son nombre de poignées, avec les mêmes règles qu'un panneau simple (choix du panneau à ouvrir, critère, ordre dans le plan).

### Quand la section n'existe pas *(choix du développeur de la conception, après relecture)*

- **Mode 1D (barres)** : section et champ Quantité cachés, non envoyés.
- **Lignes cachées et enregistrement** : les lignes ajoutées sont enregistrées avec le projet, le brouillon et le travail en attente de connexion même quand elles sont cachées (rien de ce que l'artisan a tapé ne se perd). Elles sont enregistrées **à part** de la liste `sheets`, qui reste exactement ce qui a été envoyé au calcul.

### La case demi-panneau disparaît

- L'atelier ne montre plus la case et n'envoie plus `halfLastPanel`.
- **Anciens projets et brouillons** qui l'avaient cochée : le plan enregistré reste affiché tel quel (demi compris, à l'écran, au PDF, au prix) ; l'option est retirée à la restauration, donc le **prochain calcul** se fait sans demi.
- **Le moteur garde** son code du demi-panneau (l'API l'accepte toujours ; un plan enregistré avec un demi reste lisible). Ce n'est plus qu'un chemin que l'atelier n'emprunte pas *(choix du développeur de la conception : retirer le code moteur est un autre chantier, sans gain pour l'artisan)*.
- Les textes de l'atelier propres à la case (libellés, icônes, « ne tient pas sur le demi-panneau » et son conseil) ne sont plus montrés par l'atelier ; leur retrait des catalogues est laissé au développeur.

## Le calcul

### Mode stock limité

Le moteur gagne une option, par exemple `stockLimits: true`, que **seul l'atelier** envoie, et **seulement quand une limite existe** : une quantité saisie sur le panneau principal, ou au moins une ligne ajoutée (visible). Un travail d'un seul panneau sans quantité, le cas de presque tous les clients aujourd'hui, ne l'envoie pas : il passe par le calcul actuel, au plan près, et sa clé « plan à recalculer » ne change pas *(choix du développeur de la conception, après relecture)*.

- **Sans l'option** (WhatsApp, anciens appels, anciens projets recalculés par une autre voie) : comportement d'aujourd'hui, inchangé, y compris « le dernier panneau se répète sans fin ». Aucun test existant ne doit changer.
- **Avec l'option** :
  - une entrée de stock **avec** `quantity` est utilisée au plus ce nombre de fois ;
  - une entrée **sans** `quantity` (le panneau principal laissé vide) est illimitée ;
  - quand le stock est épuisé, les pièces restantes sont non placées avec un **nouveau code `no_stock_left`**, affiché par l'atelier avec la phrase qui existe déjà : `atelier.unplaced.noStock` (« pas assez de panneaux en stock », fr/en/ar). Le code est traduit par l'atelier, jamais le texte français brut.

### Quel panneau ouvrir

Le moteur actuel suit la liste dans l'ordre et **s'arrête** dès qu'un panneau ne reçoit aucune pièce : un petit morceau placé avant le grand panneau couperait le calcul. En mode stock limité :

- le moteur **choisit** quel panneau du stock ouvrir à chaque étape, au lieu de suivre l'ordre de saisie ;
- un panneau trop petit pour toutes les pièces restantes est **sauté**, pas une fin de calcul ;
- **critère du meilleur plan**, dans cet ordre : le moins de pièces non placées ; puis le **coût du stock utilisé** le plus bas (les petits morceaux, moins chers, passent donc en premier quand ils suffisent) ; puis le critère habituel de l'option « priorité d'optimisation » ;
- le résultat est **déterministe** (mêmes entrées, même plan) et reste dans le temps de calcul actuel.

La méthode (essayer plusieurs ordres, recherche par panneau…) est laissée au développeur.

**Ordre des panneaux dans le plan** (onglets, pages du PDF, DXF) *(choix du développeur de la conception, après relecture)* : regroupés par ligne de stock, dans l'ordre de la saisie — d'abord les panneaux principaux, puis chaque ligne ajoutée dans l'ordre de la liste — et les pièces renumérotées dans cet ordre. L'atelier retrouve ainsi ses panneaux dans l'ordre où il les a écrits, quel que soit l'ordre trouvé par la recherche.

### Options existantes en mode stock limité

- **« N'utiliser qu'un panneau du stock »** : un seul panneau au total, celui que le moteur juge le meilleur parmi le stock.
- **« Séparer les matériaux »** : sans effet nouveau, les lignes ajoutées ont le matériau du panneau principal.
- **Ramage** : chaque ligne a le ramage et le sens du panneau principal ; la règle « le ramage court le long de la première mesure » s'applique à chaque ligne avec ses propres mesures.

## Le prix

- Chaque panneau du plan est facturé à **son** prix : le panneau principal à son prix saisi, ou au prix catalogue s'il n'en a pas ; une ligne ajoutée à `prix principal × surface ligne / surface principale`, où « prix principal » est le prix saisi, ou à défaut le prix catalogue du panneau principal.
- **Changer le prix ou la couleur du panneau principal met à jour tout de suite** le prix des lignes ajoutées dans le détail du chiffrage, comme il le fait déjà pour le panneau principal. Aujourd'hui la mise à jour (`repriceCostingInput`) ne touche que les lignes de la taille du panneau principal : elle doit aussi recalculer les lignes ajoutées.
- **Main-d'œuvre « par panneau »** : chaque panneau du plan compte, ligne ajoutée comprise *(choix du développeur de la conception : un morceau découpé est un panneau travaillé)*.
- Le détail du chiffrage montre une ligne par taille, avec sa taille et son prix (déjà le cas, groupé par taille).
- Ne jamais afficher de coût en crédits (règle du projet).

## Où les tailles différentes doivent apparaître juste

Aujourd'hui, plusieurs écrans dessinent ou comptent chaque panneau à la taille du panneau principal. Avec des tailles mélangées, chacun doit utiliser **la taille de chaque panneau du plan** :

- **Plan à l'écran** : dessin, cotes et encadré de mesures de chaque onglet ; donc aussi l'**export PNG**.
- **Onglets** : inchangés (numéro et rendement), le rendement de chaque panneau étant calculé sur sa propre surface.
- **PDF** : taille de chaque page de plan ; surface totale et chute globale ; chute par motif ; deux motifs identiques sur des tailles différentes ne sont **pas** fusionnés ; le tableau « panneaux utilisés » a **une ligne par taille** (taille, nombre, surface, prix). Le PDF a besoin pour cela des tailles par panneau dans ce qu'il reçoit (aujourd'hui il ne reçoit que le panneau principal).
- **DXF** : le contour de chaque panneau à sa taille.
- **Poignées J** (écran, PNG, PDF) : chaque panneau du plan dessine **ses** poignées, deux ou une, comme le demi vertical le fait déjà.
- **Repère « ½ »** (onglet et bandeau de la PR #210) : ne s'affiche plus que pour un ancien plan enregistré avec un demi.
- **Compteurs** (« 4 panneaux », tuile du résumé, PDF) : chaque panneau du plan compte pour un.
- **Devis** : déjà groupé par taille, à vérifier seulement.
- **JSON** et **fiche projet de l'admin** : déjà justes.

## Enregistrement

- Le projet enregistre déjà la liste `sheets` entière ; la restauration la remet. Garder le panneau principal en **première position** (le reste du code le suppose, 1D compris).
- **Anciens projets, brouillons, travail en attente de connexion** : tous ont `quantity: 1` sur le panneau principal, qui veut dire aujourd'hui « illimité ». À la restauration d'un enregistrement **sans** le mode stock limité dans ses options, la quantité du panneau principal est **retirée** (vide = autant que nécessaire). Un ancien projet garde ainsi son comportement. Un nouvel enregistrement sans limite n'a de toute façon pas de quantité sur le panneau principal : la règle ne lui change rien.
- **Préréglages de panneau** : inchangés (un panneau, sans quantité). En choisir un remplace le panneau principal et garde les lignes ajoutées.
- **Plan à recalculer** : changer une quantité (y compris vide ↔ un nombre), ajouter ou supprimer une ligne marque le plan comme à recalculer.

## Limites

- Au plus **20 lignes ajoutées** *(choix du développeur de la conception)*. Le serveur accepte déjà 100 entrées de stock.
- Quantité : entier de 1 à 100 (limite déjà imposée par le serveur).
- Mesures : mêmes règles de validation que le panneau principal.

## Textes

- fr : « Quantité panneaux », « Quantité », « vide = autant que nécessaire », « Ajouter un panneau ».
- en et ar à écrire ; en darija simple (pas de mot technique, un message = une idée). Le texte « pas assez de panneaux en stock » existe déjà dans les trois langues.

## Hors champ

- Lignes avec leur propre matériau, couleur ou prix.
- Morceau de J sans aucune poignée (bande du milieu), mode 1D.
- Mémoriser le stock de l'atelier d'un projet à l'autre, ou retirer du stock les morceaux utilisés.
- Le bot WhatsApp.

## Points de vigilance (relevés dans le code)

- L'atelier remplace la liste entière à chaque modification du panneau (`setSheets([...])` à une douzaine d'endroits) : les lignes ajoutées doivent vivre à part et être assemblées au moment du calcul et de l'enregistrement.
- L'atelier envoie la lame et la marge du panneau principal ; les lignes ajoutées doivent recevoir les mêmes valeurs.
- La clé « plan à recalculer » (`planInputsKey`) confond aujourd'hui une quantité absente et 1 : à corriger pour ce mode.
- `src/lib/quotation-items.ts` contient des octets nuls : les outils d'édition le refusent, à garder en tête si on doit y toucher.
- Production en ligne : PR seule vers `main`, suite complète, échecs comparés à `main`.
