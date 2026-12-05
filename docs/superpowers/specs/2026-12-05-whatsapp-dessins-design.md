# WhatsApp : dessins de meuble — compter et guider (design court)

Date : 05/12/2026 · Statut : approuvé (05/12/2026)

## Intention

Des prospects envoient le dessin de leur meuble au lieu de la liste des pièces (مراد لحموشي, 05/12/2026 : 6 caissons). Calculer les pièces à partir du dessin est le métier du menuisier, pas celui de QatliA (décision du propriétaire, 05/12/2026). On veut :

1. **savoir combien de cas** il y a, et combien de ces personnes finissent par taper leurs pièces ;
2. **mieux les guider** pour qu'elles fassent leur liste elles-mêmes.

Le chiffre décidera s'il faut un jour un « générateur de caissons » dans l'atelier (piste 3, hors de ce travail).

## Ce qui existe

- La lecture d'une photo qui ne trouve pas de pièces demande si c'est un dessin ou un meuble (`classifyPhoto`, src/lib/vision/read-cut-list.ts). L'échec est enregistré dans `whatsapp_photo_reads` avec `summary.details.notAList` = `drawing` | `furniture` (src/lib/whatsapp/photo.ts).
- La page admin /admin/whatsapp liste les 50 dernières lectures ratées et affiche déjà « Dessin du meuble » / « Photo du meuble ».
- Les pièces tapées passent aussi par `whatsapp_photo_reads` (typed-list.ts, `reservePhotoRead`) : un plan obtenu plus tard par le même numéro y est visible.
- La réponse actuelle (`PHOTO_COPY.notAList`, src/lib/whatsapp/copy.ts) : « C'est un dessin du meuble 👍 … tapez les pièces une par une … ex : 60x40x2 ».

## Approches

1. **Compter** : un bloc de chiffres sur /admin/whatsapp. Choisi.
2. **Guider** : remplacer la réponse par une petite checklist des pièces d'un caisson, sans calcul à sa place. Choisi.
3. Générateur de caissons dans l'atelier : plus tard, si les chiffres le justifient.
4. Offre « dessin → débit » pour les ateliers : plus tard.

## Ce qui sera fait

### 1. Compter

En haut de /admin/whatsapp, sur les **30 derniers jours** :

- nombre de **dessins** reçus et de **photos de meuble** reçues (lectures ratées avec `notAList`) ;
- parmi les numéros concernés, combien ont **ensuite obtenu un plan** (une lecture réussie plus tard pour le même `wa_id`, photo ou pièces tapées).

Exemple d'affichage : « Dessins : 12 · Photos de meuble : 4 · Ont ensuite eu un plan : 5 sur 14 numéros ».

### 2. Guider

Nouveau texte de `PHOTO_COPY.notAList.drawing` (le texte `furniture` suit le même modèle, avec « تصويرة ديال الماوبل » / « une photo du meuble ») :

ar :
```
هادا رسم ديال الماوبل 👍 الحساب ديال البياسات عندك نتا، وأنا نعطيك مخطط التقطيع.
لكل صندوق، ما تنساش:
• الجناب (جوج)
• الفوق والتحت
• الرفوف والأبواب إلا كانو
كتبهم ليا هنا كاملين فـ ميساج واحد: الطول x العرض x العدد
مثلا: 72x56x2
```

fr :
```
C'est un dessin du meuble 👍 Le calcul des pièces, c'est vous ; moi, je vous fais le plan de coupe.
Pour chaque caisson, n'oubliez pas :
• les 2 côtés
• le dessus et le dessous
• les étagères et les portes s'il y en a
Tapez-les ici, toutes dans un seul message : longueur x largeur x nombre
Exemple : 72x56x2
```

Règles respectées : mots simples, une seule action (taper les pièces ici), aucune formule (pas d'épaisseur à déduire : c'est son métier), jamais « écrivez-les sur une feuille ».

## Hors champ

- Lire ou classer les photos d'un numéro dont la lecture gratuite est déjà utilisée (cas de مراد) : ces dessins ne sont **pas comptés**. Angle mort connu ; le corriger coûterait une lecture par photo.
- Toute estimation de pièces à partir du dessin.
- La phrase « الأوراق الأخرى صوّرهم فالورشة » de la réponse « déjà lue » (traitée à part).

## Laissé au constructeur

- La requête exacte du comptage (une ou deux requêtes Supabase, en mémoire sur 30 jours).
- La mise en forme du bloc admin, dans le style des `Badge`/`Notice` existants.
- Mettre à jour les tests qui vérifient les textes `notAList`.
