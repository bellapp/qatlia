---
title: Fiche de débit : comment l’écrire pour qu’elle soit lue sans erreur
description: Cotes, quantités, chants : comment écrire une fiche de débit à la main pour que QatliA la lise sans erreur et calcule le plan de coupe.
date: 2026-12-06
updated: 2026-12-06
image: /landing/fiche-887.png
image_alt: Fiche de débit écrite à la main : une ligne par pièce, cotes, flèche et quantité, avec des traits sous certaines cotes
article: fiche-de-debit
---

Une fiche de débit bien écrite se lit en une photo. Voici les règles que QatliA suit pour la lire.

## Une ligne par pièce

Écrivez chaque pièce sur sa propre ligne : la hauteur, puis la largeur, puis la quantité. Par exemple `45 × 37 → 4` : quatre pièces de 45 sur 37 cm.

- Les cotes peuvent être en centimètres ou en millimètres : `2300 × 1200` est lu comme 230 × 120 cm.
- La quantité est le nombre à droite. Elle peut suivre une flèche, ou être entourée.
- Si la fiche a une colonne de quantité (Qté, Nb, العدد), c’est le nombre de cette colonne qui compte.
- Un nom écrit sur la ligne (« Côté G ») est recopié tel quel. Une ligne sans nom reste sans nom.

## Les chants : une seule façon par fiche

QatliA lit les chants de trois façons. Choisissez-en une et gardez-la sur toute la fiche.

1. **Une colonne de chants**, avec l’en-tête « Chants » ou « حواف ».
2. **Des traits au bout de la ligne**, après la quantité. Par exemple `262 × 70 ① ||` : une pièce, deux chants le long de la hauteur.
3. **Des traits sous les cotes.** Un trait sous la hauteur = un chant le long de la hauteur ; deux traits = deux chants. Même chose sous la largeur.

Une ligne sans marque n’a pas de chant : QatliA n’en invente jamais.

## Avant le calcul, vous vérifiez

QatliA affiche la liste qu’il a lue. Chaque ligne se corrige (hauteur, largeur, quantité, chants) avant de lancer le plan de coupe.
