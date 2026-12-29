# Sens des pièces (Optimisé, Vertical, Horizontal) : design

Date : 2026-12-28. Demandé par le propriétaire. Première étape d'un ensemble de deux ; la seconde, le mode manuel guidé, aura son propre document.

## Intention

Les clients d'un atelier demandent parfois un débitage « fait d'une telle façon ». Aujourd'hui QatliA ne donne qu'un plan, le plus économique, et l'atelier ne peut pas le changer. Il doit pouvoir choisir le sens des pièces en un clic, et voir ce que ce choix coûte en panneaux.

## Demandé par le propriétaire

1. Trois choix : l'alignement **vertical**, l'alignement **horizontal**, et le mode **optimisé** actuel.
2. Le mode manuel vient ensuite, sur le plan obtenu.

## La règle

- **Vertical** : le grand côté de chaque pièce suit la hauteur du panneau, tel qu'il est dessiné à l'écran.
- **Horizontal** : le grand côté de chaque pièce suit la largeur du panneau.
- **Optimisé** : comme aujourd'hui, au même plan près. C'est le choix par défaut.

Le sens porte sur les pièces, pas sur l'ordre des traits de scie. Le plan reste coupable de bord à bord, comme tous les plans de QatliA.

Exceptions :

- **Pièce trop longue** pour tenir dans le sens choisi : elle garde le droit de tourner.
- **Pièce déjà fixée** (ramage, « ne pas tourner ») : son réglage passe avant le sens choisi.
- **Aucune pièce perdue à cause du sens** : si des pièces restent non placées, le calcul est refait en les laissant tourner. Celles qui restent encore sont dans l'alerte « pièces non placées » qui existe déjà.

## Mesures (2026-12-28, essai jetable)

21 listes (19 fiches de clients relues et 2 listes de référence), panneau 278 × 208, lame de 3 mm, toutes les pièces libres de tourner.

| Règle essayée | Vertical | Horizontal |
|---|---|---|
| Grand côté dans le sens choisi (retenue) | 1 liste sur 21 prend un panneau de plus | 4 listes sur 21 |
| Traits de scie dans un seul sens, pièces libres | 1 sur 21 | 0 sur 21 |
| Bandes d'une seule largeur, pièces libres | 8 sur 21 | 8 sur 21 |

L'écart n'a jamais dépassé un panneau avec la règle retenue sur ces listes, de 4 panneaux au plus. Il grandit avec la liste : sur 300 pièces tirées au hasard, 26 panneaux en Vertical et 27 en Horizontal, contre 23 en Optimisé.

Durée : comparable, sauf quand le stock limité ne suffit pas et que le calcul est refait. Pour rester sous les 60 secondes du serveur, il est refait deux fois jusqu'à 100 pièces, une fois jusqu'à 200, jamais au-delà ; sur ces très grandes listes, une pièce peut alors rester de côté à cause du sens, et l'alerte la montre.

## Approches

**A. Orienter les pièces (retenue).** Le plan a l'aspect demandé, et le changement se fait à la préparation des pièces, là où le ramage les fixe déjà. Coût : parfois un panneau de plus.

**B. Imposer le sens des traits de scie.** Presque gratuit en panneaux. Écartée : dans l'essai, un plan « vertical » montrait encore de grandes pièces couchées ; l'atelier croirait à une erreur.

**C. Bandes d'une seule largeur.** Très régulier. Écartée : un panneau de plus dans plus d'un tiers des cas.

## Écran

Au-dessus du plan, dans l'atelier :

```
[ Optimisé ]  [ ▯ Vertical ]  [ ▭ Horizontal ]
Vertical : 4 panneaux, 1 de plus qu'Optimisé
┌──────────────────────────────┐
│            le plan           │
```

- **Un clic recalcule le plan** et le remplace. Le bouton choisi est marqué.
- **La ligne de comparaison** donne le nombre de panneaux et l'écart avec Optimisé. Elle n'apparaît que si le plan optimisé de la même liste a été calculé sur cette page, et si comparer les panneaux est juste : autant de pièces placées, et aucune chute du stock utilisée.
- **Revenir à un choix déjà calculé** pour la même liste est immédiat, sans nouveau calcul.
- **Pendant le calcul**, les boutons sont inactifs. En cas d'échec, l'ancien plan et l'ancien choix restent.
- **Toutes les pièces sont fixées** par le ramage : les boutons Vertical et Horizontal sont inactifs, avec « Le ramage fixe déjà le sens des pièces ».
- **Panneau J et barres (1D)** : les boutons ne sont pas affichés. Sur un panneau J, les poignées fixent déjà le sens.
- **Nouveau travail** : le choix revient en Optimisé.
- Textes en français, anglais et arabe (l'atelier n'a pas de version en darija), en mots simples. Les icônes ne sont pas inversées en arabe.

## Crédits

Recalculer la même liste est gratuit pendant 24 heures (règle actuelle, inchangée).

**Un clic sur un sens ne prend jamais de crédit.** Si la liste n'est plus couverte, ou si les pièces ont changé depuis le plan, le clic garde le choix et l'écran montre l'avis « plan à recalculer » avec son bouton, comme aujourd'hui.

## Ce qui suit le choix

- **PDF, prix, chutes, détail du coût** : ils viennent du plan affiché, donc ils suivent.
- **Projet enregistré** : le choix est gardé avec le projet. Un projet enregistré avant cette option se rouvre en Optimisé, quel que soit le choix à l'écran.
- **Stock limité et plusieurs tailles de panneaux** : le choix s'applique ; une pièce tient « dans le sens choisi » si au moins un panneau du stock la prend ainsi.

## Hors de cette étape

- Déplacer des pièces à la main.
- Un sens différent pour chaque panneau du même plan.
- WhatsApp : le bot continue d'envoyer le plan optimisé.

## Ce serait un échec si

- un plan Optimisé changeait, même un peu ;
- un clic sur un sens prenait un crédit ;
- une pièce avec ramage était tournée ;
- une pièce restait non placée seulement à cause du sens ;
- le PDF montrait un autre plan que l'écran.

## Vérifications

- Les plans de référence existants sont identiques sans le choix, prix et empreinte du calcul compris.
- Vertical et Horizontal : le grand côté de chaque pièce libre suit le sens choisi, sur les listes de référence et sur des listes tirées au hasard ; aucun chevauchement, aucune pièce hors du panneau.
- Pièce de 244 × 44 en Horizontal sur 278 × 208 : elle reste debout, et elle est placée.
- Pièces avec ramage : même orientation dans les trois modes.
- Stock limité avec une chute étroite : aucune pièce non placée à cause du sens.
- Liste non couverte ou modifiée : aucun débit au clic.
- Enregistrement et réouverture d'un projet, ancien et nouveau.
- Écran de téléphone : les trois boutons tiennent sur une ligne, en français comme en arabe.

## Laissé au constructeur

Le nom du champ de l'option, la façon de garder les plans déjà calculés sur la page, le dessin exact des icônes et le libellé final dans chaque langue.
