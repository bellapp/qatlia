# 0003 — Un crédit couvre une fiche photographiée, ou cinq listes saisies

Date : 2026-12-10 — Statut : accepté (décision du fondateur)

## Contexte

Depuis le 30 octobre 2026, un crédit ouvrait 24 heures de calculs gratuits,
quelle que soit la liste calculée. La lecture d'une photo restait payée à
chaque fois, mais un atelier qui tape ses listes payait au plus un crédit par
jour : 42 projets pour 2 crédits chez l'un, 150 projets pour une vingtaine de
crédits chez un autre. Sur 155 comptes en 90 jours, un seul avait épuisé ses
crédits, et les plus gros utilisateurs n'avaient aucune raison d'acheter.

## Décision

- **Fiche photographiée** : inchangé. Un crédit couvre la lecture de la fiche
  (jusqu'à 4 feuilles), son plan et les recalculs de cette liste pendant
  24 heures.
- **Liste saisie** : un crédit couvre 5 listes saisies, avec les recalculs de
  chacune pendant 24 heures. Les listes restantes d'un crédit n'expirent pas.
- **Même liste** : un calcul porte sur une liste déjà ouverte quand au moins la
  moitié des dimensions de la plus longue des deux se retrouvent dans l'autre.
  La quantité, le nom et le sens d'une pièce ne comptent pas. La liste ouverte
  suit son dernier calcul, pour qu'une liste corrigée ou complétée reste
  elle-même.
- **Essais gratuits** : toujours 20 à l'inscription.

## Options écartées

- **Un crédit par liste saisie** : les ateliers qui tapent leurs listes
  auraient payé 200 à 300 DH par mois pour un travail de saisie qu'ils font
  eux-mêmes, avec le risque de les perdre.
- **Dix listes par crédit** : presque aucun changement pour les gros
  utilisateurs.
- **Plafond mensuel de plans manuels** (proposé par un conseil extérieur) : une
  seconde limite à expliquer, alors que le crédit en est déjà une.
- **5 essais gratuits au lieu de 20** : la moyenne est de 2 crédits utilisés,
  donc presque personne de plus ne serait bloqué, et « 20 essais gratuits »
  figure dans les publicités et les vidéos.

## Conséquences

- Le serveur doit reconnaître une liste : il garde, pendant 24 heures, les
  dimensions des listes ouvertes de chaque compte (migration 031). Tant que
  cette migration n'est pas appliquée, l'ancienne règle s'applique.
- Une erreur de reconnaissance coûte au plus un cinquième de crédit pour une
  liste saisie.
- L'atelier affiche, après un calcul compté, le nombre de listes saisies encore
  comprises dans le crédit.
- Les conditions générales, la page d'achat et les faits donnés au bot
  WhatsApp énoncent la nouvelle règle.
