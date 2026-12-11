# WhatsApp : du dessin de meuble à la liste des pièces, validée avant le plan

Date : 11/12/2026 · Statut : à approuver · Remplace la règle « jamais d'estimation de pièces à partir du dessin » de [2026-12-05-whatsapp-dessins-design.md](2026-12-05-whatsapp-dessins-design.md).

## Intention

Beaucoup de prospects envoient le dessin de leur meuble et pensent que ça suffit. Leur demander de compter eux-mêmes les pièces les perd. Le propriétaire (11/12/2026) : le bot propose lui-même la liste des pièces à partir du dessin, **et la fait toujours valider par la personne** avant tout plan de coupe.

Réussite : plus de prospects qui envoient un dessin obtiennent un plan (chiffre déjà visible sur /admin/whatsapp : « ont ensuite eu un plan »).

## Objectifs, non-objectifs, anti-objectifs

- Objectif : dessin coté d'un ou plusieurs caissons → liste proposée → « صحيح » → le plan, comme pour une liste tapée.
- Non-objectif : meubles atypiques (angles, tiroirs, niches, cuisines en L), photos d'un meuble réel (sans cotes) : réponse actuelle (« كتب ليا القطع », PR #239).
- Anti-objectif : un plan lancé sur une liste que la personne n'a pas validée ; une deuxième lecture gratuite pour le même numéro ; une liste qui change d'une fois à l'autre pour le même dessin.

## Contraintes

- WhatsApp reste un aperçu : un numéro = une lecture gratuite. Tout le parcours « dessin → liste → plan » compte pour **une** lecture.
- Le webhook a 60 s. La première lecture a 45 s (READ_DEADLINE_MS) ; la classification ne tourne que dans les 30 premières secondes (CLASSIFY_UNTIL_MS) avec 8 s (CLASSIFY_TIMEOUT_MS).
- Mots simples en darija, une seule action par message, « القطع » pour les pièces, رصيد et pas كريدي, jamais de coût en crédits.

## Approches

1. **L'IA lit seulement les mesures du dessin, le code calcule les pièces.** Choisi par le propriétaire : même dessin → même liste, règles testables, une règle à changer si un menuisier monte autrement.
2. L'IA écrit directement la liste : couvre plus de formes, mais oublis et épaisseurs fausses d'une fois à l'autre, difficile à vérifier. Écartée.
3. Validation sur le site (liste pré-remplie dans l'atelier) : écartée, elle fait quitter WhatsApp avant d'avoir vu le moindre résultat.

## Ce qui sera fait

### 1. Lire les caissons sur le dessin

Quand la lecture ne trouve pas de pièces et que `classifyPhoto` répond `drawing`, on obtient pour chaque caisson dessiné :
hauteur, largeur, profondeur, nombre de séparations verticales, nombre d'étagères, nombre de portes, et l'unité des cotes (cm ou mm).

Choix (à moi) : **le même appel** que `classifyPhoto` rend ces caissons quand c'est un dessin (le prompt `CLASSIFY_PROMPT` est étendu), pour ne pas ajouter un appel dans les 60 s. Son délai passe de 8 à 15 s si nécessaire.

Pas de caisson lisible (pas de cotes, profondeur absente, meuble atypique) → réponse actuelle `PHOTO_COPY.notAList.drawing`.
Profondeur absente mais hauteur et largeur lues : on ne devine pas, réponse actuelle (choix à moi).

### 2. Calculer les pièces (code, règles fixes)

Approuvé par le propriétaire (11/12/2026). Épaisseur e = 18 mm. Pour un caisson H × L × P :

Un caisson peut avoir s séparations verticales (propriétaire, 11/12/2026 : un placard de 240 en 3 cases = un seul caisson avec 2 séparations, pas 3 caissons). Les cases sont de largeur égale : largeur de case c = (L − 2e − s·e) / (s + 1).

| Pièce | Mesure | Nombre | Chant (propriétaire, 11/12/2026) |
|---|---|---|---|
| Côtés (الجناب) | H × P | 2 | bord avant |
| Dessus et dessous (الفوق والتحت) | (L − 2e) × P | 2 | bord avant |
| Séparations (الفواصل) | (H − 2e) × P | s | bord avant |
| Étagères (رفوف) | c × (P − 20 mm) | n étagères (total du caisson) | bord avant |
| Portes (أبواب), en applique | (H − 3 mm) × (L / n portes − 3 mm) | n portes | 4 côtés |
| Fond | aucun (contreplaqué mince, hors panneau) | — | — |

Le chant passe dans `ReadPiece.edges` avec la convention du lecteur (`edgesFromCounts(edgesHeight, edgesWidth)`, src/lib/pieces/edge-marks.ts) : chaque pièce est écrite avec la cote du bord avant en premier, donc bord avant = `edgesHeight 1, edgesWidth 0` ; portes = `2, 2`, donc dans le plan, la liste de l'atelier et les mètres de chant (PR #238). La proposition l'affiche ; le menuisier le corrige par « بدّل » s'il veut autre chose.

H × L × P sont les cotes extérieures du caisson (choix à moi).

Mesures toujours en **cm** (un dessin en mm est converti), dans la proposition comme dans les pièces gardées : `planAndAnswer`, `summarizeCutList` et `plausiblePanel` attendent des cm (choix à moi). Arrondi à 0,1 cm. Caissons identiques : les quantités s'additionnent.

### 3. Proposer et demander la validation

Un message texte suivi de deux boutons (sendButtons existe déjà) :

```
شفت الرسم ديال الماوبل 👍 هادي القطع اللي حسبت (لوح 18 مم، بلا ظهر):
صندوق 1 — 80x60x56
80x56x2 (الجناب)
56.4x56x2 (الفوق والتحت، شريط قدام)
56.4x54x1 (رف)
76.7x58.7x1 (باب)
واش صحيح؟
[✅ صحيح]  [✏️ بدّل]
```

La version française suit le même modèle. Les ids des boutons ne doivent pas être 1/2/3 (déjà pris par le menu).

La proposition est gardée dans la lecture ratée du dessin (`whatsapp_photo_reads.summary.details`, à côté de `notAList`), avec ses pièces calculées.

### 4. La réponse

- « ✅ صحيح » (bouton), ou un texte qui dit oui (نعم, صحيح, واخا, oui, ok…) seul, dans les 24 h suivant la proposition : on prend les pièces gardées et on lance le chemin des pièces tapées (`reservePhotoRead` avec `typed: true`, puis `planAndAnswer`), **sans relire** le texte par le modèle. C'est la lecture gratuite du numéro.
- « ✏️ بدّل » : « كتب ليا القطع مصححين هنا فـ ميساج واحد: الطول x العرض x العدد ». La liste tapée ensuite suit le chemin actuel (`handleTypedList`).
- Toute autre réponse : traitée comme aujourd'hui (assistant, liste tapée, photo…).
- Numéro qui a déjà eu sa lecture : pas de proposition (comme aujourd'hui, la classification ne tourne qu'avec une lecture en cours).
- « ✅ » alors que le plan ne peut pas se faire (plafond du jour, échec) : les textes d'échec existants (choix à moi).
- Profondeur seulement sur une autre photo : pas de combinaison de photos, réponse actuelle (choix à moi).
- Le prompt de l'assistant qui dit « jamais d'estimation de pièces à partir d'un dessin » est mis à jour en même temps.

## Laissé au constructeur

- Forme exacte du JSON des caissons et du prompt étendu.
- Où intercepter le bouton et le « oui » dans le webhook (avant `decide`, comme les autres chemins de lecture).
- Les mots exacts acceptés comme « oui ».
- Les tests : règles de calcul (un caisson, plusieurs, portes 1/2, étagères 0), proposition gardée, oui → plan sans relecture, بدّل → demande, numéro déjà servi → rien.
