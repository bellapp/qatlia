# Mode manuel guidé : design

Date : 2026-12-29. Demandé par le propriétaire. Seconde étape, après « Sens des pièces » (en ligne depuis le 2026-12-29). Approuvé par le propriétaire le 2026-12-29.

## Intention

Les clients d'un atelier demandent parfois un débitage « fait d'une telle façon ». Le sens des pièces en règle une partie en un clic. Pour le reste, l'atelier doit pouvoir déplacer lui-même une pièce du plan, sans jamais obtenir un plan que sa scie ne peut pas couper.

## Demandé par le propriétaire

1. Enlever, ajouter et déplacer des pièces dans le plan, comme dans l'éditeur de SketchCut.
2. Mettre des pièces à côté, puis les reprendre dans un panneau.
3. L'approche guidée (B, ci-dessous), choisie le 2026-12-28.

« Ajouter » veut dire remettre une pièce de la liste dans le plan. Une pièce nouvelle s'ajoute dans la liste, comme aujourd'hui.

## Approches

**A. Déplacement libre.** La pièce va où on la pose. Écartée : on peut faire chevaucher deux pièces ou créer un plan impossible à couper, et c'est difficile au doigt sur un téléphone.

**B. Déplacement guidé (retenue).** On choisit une pièce, les places possibles s'allument, elle se cale dans un coin. Moins de liberté au millimètre, mais le plan reste toujours bon.

## Mesures (2026-12-29, essai jetable)

21 listes (19 fiches de clients relues et 2 listes de référence), panneau 278 × 208, lame de 3 mm, 589 pièces essayées une par une sur le plan optimisé.

- 530 pièces (90 %) ont au moins une autre place libre, parfois un simple décalage. 59 n'en ont aucune : sans « à côté » ni panneau neuf, elles seraient bloquées.
- Sur 12 listes, certains coins d'une zone vide doivent être refusés, et sur 4 listes des zones entières : la pièce y tiendrait, mais le panneau ne serait plus coupable de bord à bord.
- Une pièce a au plus 17 zones sur tout le plan, contre plus de 200 positions : on montre des zones.
- Les plans actuels passent tous le contrôle de coupe.
- Trouver les zones d'une pièce prend 41 ms au plus sur un ordinateur, 150 petites pièces sur un panneau comprises : tout se fait dans la page, sans le serveur.
- Refaire les coupes d'un panneau à partir de ses pièces seules, sans soin, peut changer le résultat sans rien déplacer : un panneau est passé de 13,4 à 23,9 mètres, un autre a vu sa plus grande chute tomber de 0,88 à 0,15 m². Voir « Règles du plan ».

## Écran

Sous les boutons de sens, un bouton **« Modifier à la main »**. Il ouvre le mode sur le plan affiché. Il est inactif si le plan est à recalculer, et absent sur l'aperçu gratuit d'une photo.

```
[Annuler]  [Tourner]  [Mettre à côté]
À côté (2) : [ 60×40 ] [ 38×42 ]
┌──────────────────────────────┐
│ pièces │ pièce    │░░░░░░░░░│   ░ place possible
│        │ choisie  │░░░░░░░░░│
└──────────────────────────────┘
[ + Nouveau panneau ]
[ Tout annuler ]          [ Terminer ]
```

- **Toucher une pièce** la choisit. Les places où elle tient s'allument sur ce panneau, et les onglets des autres panneaux qui ont une place sont marqués.
- **Toucher une place** y pose la pièce, calée dans le coin permis le plus proche du doigt.
- **Mettre à côté** enlève la pièce choisie du plan. Elle attend dans la barre au-dessus du panneau, qui suit l'écran ; la toucher la reprend. (D'abord sous le panneau : le propriétaire ne la trouvait pas, 2026-12-29.)
- **Tourner** montre les places de la pièce dans l'autre sens. Inactif si le ramage ou « ne pas tourner » la fixe.
- **Nouveau panneau** pose la pièce choisie sur un panneau neuf : le panneau principal, ou celui de la matière de la pièce quand les matières sont séparées. Avec un stock limité : le panneau principal s'il en reste, sinon le plus petit panneau restant où la pièce tient ; inactif s'il n'y en a pas.
- **Un panneau vidé** disparaît du plan.
- **Annuler** revient d'un pas ; **Tout annuler** ferme le mode et garde le plan d'avant. Il demande confirmation dès qu'une pièce a bougé.
- **Terminer** garde le nouveau plan. Inactif tant qu'une pièce placée au départ attend à côté : aucune pièce ne peut être oubliée. Si sa place a été prise et que le stock est épuisé, il reste à lui faire de la place, ou à revenir avec « Annuler ».
- Une pièce que le calcul n'avait pas pu placer apparaît aussi à côté. Elle peut être placée à la main, mais n'empêche pas de terminer.
- **Pendant le mode**, le prix, le nombre de panneaux et les chutes suivent chaque déplacement. Tout ce qui changerait le plan ou le sortirait est inactif : la liste, le panneau et les réglages, la photo, le calcul, le sens des pièces, « Nouveau débit », les exports et le devis. Toucher une pièce ne lance plus « Voir sur le plan ».
- Si la page est quittée avant « Terminer », le plan d'avant reste.

Après « Terminer », le plan porte la mention **« Modifié à la main »**, avec **« Revenir au plan automatique »**. Ce bouton, un recalcul et un choix de sens, même celui déjà marqué, remplacent le plan : l'écran demande d'abord confirmation.

Textes en français, anglais et arabe, en mots simples, comme le reste de l'atelier.

## Règles du plan

- Une zone est un rectangle vide où la pièce tient, dans les marges et avec l'épaisseur de la lame. Un de ses quatre coins est permis si le panneau reste coupable de bord à bord avec la pièce posée là. La zone s'allume si au moins un coin est permis.
- Une pièce ne va que sur un panneau de sa matière quand les matières sont séparées, et garde le sens de son ramage.
- Les chants tournent avec la pièce, à l'écran, dans le PDF et dans le prix, pièces carrées comprises.
- Les numéros des pièces ne changent pas quand elles bougent.
- Un demi-panneau garde sa taille ; il reçoit des pièces comme un autre.
- Chutes, mètres de coupe, pertes et prix sont recalculés pour les panneaux touchés seulement. Un panneau non touché garde exactement ses valeurs.
- Les coupes d'un panneau touché sont comptées comme le fait le calcul automatique, et cherchées avec le même soin : peu de mètres, une grande chute. C'est la première chose à construire et à mesurer, avant l'écran.
- Ouvrir le mode et terminer sans rien déplacer ne change rien, et n'enregistre rien.

## Crédits et enregistrement

- **Modifier à la main ne prend aucun crédit** : rien n'est envoyé au serveur de calcul.
- **« Revenir au plan automatique »** le remet aussitôt s'il est connu de la page. Sinon il est recalculé sans crédit pendant les 24 heures gratuites ; après, l'écran montre « Recalculer » comme aujourd'hui, et rien ne part sans ce clic.
- **« Terminer » enregistre le plan comme une nouvelle ligne de l'historique**, une seule fois, pas à chaque déplacement. Le plan automatique reste dans l'historique.
- Un projet rouvert garde son plan modifié et sa mention.
- PDF, PNG, DXF et devis montrent le plan modifié.
- Si la liste ou le panneau change ensuite, l'avis « plan à recalculer » s'affiche, comme aujourd'hui.

## Livraison

1. **Au doigt et au clic** : tout ce qui précède. Cela marche aussi à la souris.
2. **Glisser à la souris sur ordinateur**, dans une seconde PR, une fois la première en ligne : les mêmes places s'allument, la pièce se cale au lâcher. Depuis le panneau ou depuis « À côté » (où chaque pièce garde sa forme et sa couleur, en petit et à une seule échelle : propriétaire, 30/12/2026), sur le panneau affiché ; pour un autre panneau, on passe par le clic. Le plan défile quand la souris approche d'un bord.
3. **Glisser au doigt sur téléphone** (propriétaire, 30/12/2026) : le premier toucher choisit la pièce ; un doigt posé sur la pièce choisie, sur le panneau ou dans « À côté », la glisse, avec les mêmes places et le même défilement près des bords. Un doigt posé ailleurs fait défiler la page. Un second doigt annule le geste. Les deux touches marchent toujours.

## Hors de cette étape

- Panneau J et barres (1D) : le bouton n'est pas affiché. Sur un panneau J, la place d'une pièce dépend de sa poignée.
- Échanger deux pièces en un geste : on passe par « à côté ».
- Retirer pour de bon une pièce, ou en ajouter une nouvelle : cela se fait dans la liste, puis on recalcule, et le nouveau plan remplace les déplacements.
- Déplacer une rangée entière, changer une mesure dans le plan, poser au millimètre près.
- WhatsApp : le bot continue d'envoyer le plan optimisé.

## Ce serait un échec si

- un plan modifié n'était pas coupable à la scie, ou si deux pièces se touchaient sans la lame ;
- une pièce disparaissait du plan sans que l'atelier le voie ;
- le PDF ou le devis montrait un autre plan ou un autre prix que l'écran ;
- une pièce avec ramage était tournée ;
- un crédit était pris ;
- un plan modifié était effacé sans demander.

## Vérifications

- Sur les 21 listes et sur des listes tirées au hasard, des suites de déplacements au hasard : toujours les mêmes pièces au total, aucun chevauchement, rien hors du panneau, chaque panneau coupable.
- Prix et chutes après déplacement : comparés à un calcul indépendant. Panneau non touché : valeurs identiques.
- Coupes refaites sur les plans automatiques non modifiés des 21 listes : pas plus de 3 % de mètres en plus par panneau, et une plus grande chute au moins égale à 95 %. Sinon, s'arrêter et en parler au propriétaire.
- Panneau vidé ou ajouté, demi-panneau vidé, panneau ajouté après un demi : écran, onglets, PDF, matières et prix d'accord entre eux.
- Pièce tournée avec un seul chant, carrée ou non : le chant reste sur le bon côté.
- Liste dont l'ordre des lignes a changé : la pièce déplacée reste reliée à sa ligne.
- « Annuler » répété jusqu'au début redonne exactement le plan de départ.
- Ramage, « ne pas tourner », matières séparées, demi-panneau, stock limité, marges, lame à zéro.
- Enregistrement et réouverture ; ancien projet sans détail de coupe : le mode s'ouvre, ou son bouton n'est pas affiché, jamais d'erreur.
- Temps pour trouver les places sur un panneau très chargé, avec un processeur de téléphone.
- Écran de 360 et 384 px, en français et en arabe, clair et sombre. Essai réel avec un compte connecté.

## Laissé au constructeur

Le nom du champ qui marque un plan modifié, le dessin des zones quand elles se recouvrent, l'ordre des coupes choisi quand plusieurs sont possibles, le découpage des fichiers et le libellé final dans chaque langue. À noter : un plan modifié a la même clé de calcul que le plan automatique ; la mention, pas la clé, doit les distinguer, y compris dans la mémoire des plans déjà calculés.
