# Le plan à imprimer, envoyé par le bot WhatsApp (bouton 📄)

Statut : à approuver (approche A choisie par le propriétaire le 20/12/2026).

## Pourquoi

Les artisans bloquent pour imprimer leur plan (propriétaire, 20/12/2026). Aujourd'hui, il faut appuyer sur « 🔑 », ouvrir le compte sur le site, aller au projet, puis appuyer sur « تصدير تقرير PDF » : quatre étapes sur un site, pour des gens peu à l'aise avec la technologie. Le but : le fichier arrive dans WhatsApp, et l'artisan l'ouvre, l'imprime ou le transfère au cyber ou à l'atelier de débit.

## Objectifs

- Sous chaque plan d'un compte WhatsApp, un bouton « 📄 » à côté de « 🔑 ». Un appui envoie dans la conversation le PDF de **ce** plan.
- Ce PDF est celui que fabrique le bouton du site (`/api/export-pdf`), pour les mêmes pièces et le même panneau que l'image envoyée par le bot.
- Rien à taper : l'artisan appuie seulement (règle du propriétaire, 19/12).

## Hors du périmètre (non-objectifs)

- Pas de PDF envoyé automatiquement à chaque plan : il part seulement sur demande (choix du propriétaire).
- Pas de devis client ni de prix dans ce PDF : le bot ne connaît pas les prix de l'artisan.
- Pas de PDF pour une liste trop longue pour que le bot la planifie (au-delà de `BOT_PLAN_MAX_PIECES`) : le bot n'en fait pas de plan, donc pas de bouton.
- Pas de PDF d'un plan modifié ensuite sur le site : c'est le plan du bot, comme son image.

## Ce qui ne doit pas arriver (anti-objectifs)

- Un bouton qui ne répond rien. Si le plan a expiré, l'artisan reçoit quand même une réponse.
- Le mot « PDF » dans un texte en darija (règle existante, `assistant.ts`) : on dit « ورقة المخطط ». Le nom du fichier peut finir en `.pdf`.
- Un PDF d'un plan qui n'est pas celui de ce numéro.
- Un PDF du site qui change : la refonte ne doit modifier aucun octet de ce que produit le bouton du site.

## Contraintes

- La production est en ligne, avec de vrais clients : une PR vers main, tous les tests, et les échecs comparés à ceux de main.
- Le webhook a 60 s. WhatsApp ou YCloud vont chercher le fichier eux-mêmes à l'adresse donnée ; la route doit le fabriquer pendant ce temps.
- Un titre de bouton WhatsApp fait 20 caractères au plus.

## Approches envisagées

- **A (choisie)** : le fichier est fabriqué au moment de l'appui. Le bot envoie un document WhatsApp dont le lien est une nouvelle route `qatlia.ma/w/<code>/plan.pdf`, qui refait le plan à partir du code (comme `plan.png`) et appelle la fabrication du PDF du site. Rien à stocker, le PDF correspond toujours à l'image, et le lien vit 24 h comme le code.
- B : le PDF est fabriqué après chaque plan et rangé dans le stockage. Rejetée : cela allonge chaque plan alors que le webhook est limité à 60 s, il faut ranger puis supprimer des fichiers, et la plupart ne seraient jamais demandés.
- C : « 📄 » ouvre le compte directement sur le bouton PDF du projet. Rejetée : l'artisan passe encore par le site, et c'est justement là qu'il bloque.

## Conception

1. **La fabrication du PDF devient réutilisable.** Le corps de `POST /api/export-pdf` (après la validation `ExportSchema`) part dans une fonction `buildCutPlanPdf(data, business)` qui renvoie les octets et les noms de fichier. La route du site garde la lecture de la requête et de l'atelier (`atelierForCurrentRequest`) et appelle cette fonction. Un test compare le PDF du site avant et après la refonte (même entrée → mêmes pages et mêmes textes).
2. **Nouvelle route `GET /w/<code>/plan.pdf`** (`runtime: nodejs`, sans cache de données comme `plan.png`) :
   - elle ouvre la lecture avec `openPhotoDraft(…, { markOpened: false })` et renvoie 404 si le code est inconnu ou expiré ;
   - elle refait le plan avec `previewPlanFor(draft)`, et renvoie 404 au-delà de `BOT_PLAN_MAX_PIECES` ;
   - elle construit l'entrée `ExportSchema` : nom du projet « QatliA », panneau de la lecture, `result` = le plan, `cm`, `MAD`, sans `costingInput` ;
   - la langue est donnée par un paramètre `?lang=ar|fr` (par défaut `fr`) ;
   - elle répond `application/pdf`, avec `Content-Disposition` et le nom de fichier de `cutPlanFileNames`.
3. **Envoi d'un document** : `sendDocument(config, to, { link, filename, caption })` dans `send.ts`, pour Meta et pour YCloud (`type: 'document'`). Le message est rangé dans whatsapp_messages avec le kind `plan_pdf`.
4. **Le bouton.** Le message « 📂 » sous chaque plan d'un compte (`offerLogin` dans `plan-answer.ts`, y compris pour « la même fiche renvoyée ») porte deux boutons :
   - « 🔑 … », inchangé ;
   - « 📄 ورقة المخطط » ou « 📄 Plan à imprimer », dont l'id est `pdf:<readId>` : il désigne cette lecture-là, et non la dernière (voir les décisions plus bas).
   Le texte du message « 📂 » reste celui de maintenant.
5. **L'appui** arrive au webhook comme le texte `pdf:<readId>`, avant le routeur, comme `login`.
   - Si la lecture appartient à ce numéro et que son plan est encore valable, le bot envoie le document avec la légende « 📄 ها هي ورقة المخطط ديالك: طبعها ولا صيفطها للي كيقطع ليك. » ou « 📄 Voici votre plan à imprimer : imprimez-le ou envoyez-le à celui qui coupe. ».
   - Si le plan a expiré ou si la lecture n'est pas celle de ce numéro, le bot répond avec le texte expliquant que le plan n'est plus là, suivi du bouton « 🔑 » : le plan reste dans le compte, dans les projets.
   - Si le document ne part pas, le bot envoie le lien du plan en texte : l'artisan a toujours quelque chose.
6. Pas de crédit pris : la fiche est déjà payée, et les exports sont gratuits.

> Note du plan (20/12) : au lieu de la route `plan.pdf` du point 2, le fichier fabriqué par le webhook est rangé dans un bucket public `whatsapp-pdfs`, et c'est ce fichier qui est envoyé. C'est le même modèle que l'image du plan, que WhatsApp abandonnait quand elle était fabriquée à la volée. Voir le « Ruling » du plan.

## Décisions prises après la relecture du constructeur (mes choix, à corriger si besoin)

- **Un plan refait garde son bouton.** Quand le plan est refait sur un autre panneau tapé (`panel-change.ts`), il change de code et l'ancien code ne marche plus. Le bouton porte donc l'**identifiant de la lecture** (`pdf:<readId>`) et non son code. À l'appui, le bot retrouve la lecture de ce numéro et prend son code **actuel** : le PDF est celui du plan tel qu'il est maintenant. Les plans refaits ne renvoient pas de « 📂 » ; le bouton du premier plan suffit. Le texte d'expiration ne parle pas de « 24 h » : il dit seulement que ce plan n'est plus là et propose « 🔑 ».
- **Le fichier est vérifié avant l'envoi.** WhatsApp télécharge le fichier après avoir accepté le message, et l'échec d'un téléchargement ne revient pas au bot. Avant d'envoyer, le webhook fabrique donc lui-même le PDF une fois (`buildCutPlanPdf`, sans réseau). S'il échoue, le bot envoie le lien du plan en texte au lieu du document. La route `plan.pdf` refait ensuite le même fichier quand WhatsApp le demande. Les accusés de livraison restent hors du périmètre.
- **L'en-tête est celui de QatliA, pas de l'entreprise de l'artisan.** La route n'a pas de session, et les comptes créés par le bot n'ont pas de fiche « Mon entreprise ». `buildCutPlanPdf` reçoit `business = null`. On pourra ajouter l'entreprise plus tard, en la cherchant par le compte de la lecture.
- **Le PDF du bot n'affiche que ce que le bot sait.** Une option `botPlan` de `buildCutPlanPdf`, que le site ne passe jamais (son PDF reste identique), retire :
  - l'encadré « COÛT TOTAL ESTIMÉ… Non calculé » ;
  - la ligne « Chiffrage » ;
  - la devise dans l'en-tête ;
  - le matériau « MDF », remplacé par une case vide, puisque le bot ne le connaît pas.

## Laissé au constructeur

- Les textes exacts en arabe et en français (légende, plan expiré), dans les règles de `bot-simple-words` : une action par message, pas de « PDF » en darija.
- La forme exacte de l'appel YCloud pour un document (à vérifier dans leur documentation).
- Comment comparer les deux PDF (avant et après la refonte) dans le test.
- Les relectures YCloud vérifieront ensuite les appuis sur « 📄 » et les messages `plan_pdf`.
