# Articles du blog qatlia.ma

Un fichier par article et par langue :

```
content/blog/fr/<slug>.md   →  https://qatlia.ma/blog/<slug>
content/blog/ar/<slug>.md   →  https://qatlia.ma/ar/blog/<slug>
content/blog/en/<slug>.md   →  https://qatlia.ma/en/blog/<slug>
```

Le slug est le nom du fichier : minuscules sans accent, chiffres et tirets (`ecrire-une-fiche-de-debit`). Il peut
être différent d'une langue à l'autre.

## En-tête

Entre deux lignes `---`, au tout début du fichier, une ligne `champ: valeur` par champ. Les sept champs sont
obligatoires, aucun autre n'est accepté :

```
---
title: Fiche de débit : comment l’écrire pour qu’elle soit lue sans erreur
description: Cotes, quantités, chants : comment écrire une fiche de débit à la main pour que QatliA la lise sans erreur.
date: 2026-12-06
updated: 2026-12-06
image: /blog/fiche-de-debit.webp
image_alt: Fiche de débit écrite à la main, une ligne par pièce
article: fiche-de-debit
---
```

| Champ | Règle |
|---|---|
| `title` | Le titre (H1 de la page), 110 caractères au plus. |
| `description` | La description pour Google, de 50 à 160 caractères. |
| `date` | Première publication, `AAAA-MM-JJ`. |
| `updated` | Dernière mise à jour, `AAAA-MM-JJ`, pas avant `date`. Affichée sur la page. |
| `image` | Chemin d'une image sous `public/` (`/blog/<nom>.webp`, `.png` ou `.jpg`). Le fichier doit exister. |
| `image_alt` | Ce que montre l'image. |
| `article` | L'identifiant de l'article, **le même dans ses versions fr, ar et en**. C'est lui qui relie les traductions (liens « Aussi en », hreflang). |

Une valeur peut être entre guillemets (`title: "…"`), utile si elle commence par un caractère spécial.

## Texte

- Markdown : `##` et `###` pour les intertitres (jamais `#`, le titre de l'en-tête est le H1), listes, **gras**, liens,
  tableaux.
- Le HTML écrit dans le texte s'affiche tel quel, il n'est pas interprété.
- Arabe : mettez les mesures entre accents graves (`` `230 × 120` ``), sinon elles s'affichent à l'envers
  (« 120 × 230 »).
- Pas de lien d'appel à l'action à écrire : la page ajoute à la fin un encadré vers `/atelier`, les liens vers
  l'article précédent et suivant, et la liste des articles.

## Publier

1. Ajouter le ou les fichiers (et l'image dans `public/blog/`).
2. Ajouter l'article dans `public/llms.txt`, section « Blog » (un test le vérifie).
3. `npm run test:node` : un fichier mal formé fait échouer les tests et le build, avec le nom du fichier.
4. Après le déploiement : `npm run indexnow`.
