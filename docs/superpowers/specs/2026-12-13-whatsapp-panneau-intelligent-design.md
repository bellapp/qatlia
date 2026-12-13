# Bot WhatsApp : reconnaître la taille du panneau sans liste de séparateurs

Validé par le propriétaire le 13/12/2026 (« A et C », puis « ok »).

## Pourquoi

Après un plan sur le panneau par défaut (278 × 208), environ un prospect sur trois tape la taille de son propre panneau. Le 13/12, 7 recalculs sur 19 plans. Le bot ne la reconnaît que si les deux nombres sont séparés par un signe de sa liste. Depuis le 05/12, chaque relecture a ajouté un séparateur à cette liste : la virgule, le tiret, l'apostrophe, « ف », « sur »… Le 13/12, askorelhsn tape « 210 280 » pendant la lecture de sa photo. L'espace n'est pas dans la liste. Il reçoit donc 15 panneaux calculés en 278 × 208, sans aucune réponse à son message.

Le propriétaire veut que le bot reconnaisse un panneau à ce qu'il est, sans dépendre de la manière dont il est écrit.

## Ce qu'on veut

- Une taille de panneau tapée est reconnue, quel que soit le séparateur : espace, symbole, mot, ou rien du tout.
- Chiffres arabes orientaux, mètres et millimètres sont compris.
- Les cas qui ne sont pas un panneau restent écartés : une pièce avec sa quantité, un prix, un meuble décrit avant la photo, une paire hors des tailles d'un panneau.

**À ne pas faire :**
- Changer ce qui se passe une fois le panneau reconnu (recalcul, liens, 24 h, nombre de lectures).
- Faire reconnaître les pièces par ce code.

**Raté même si ça tourne :**
- Une pièce prise pour un panneau, ce qui refait un plan faux.
- Un message que le bot traitait correctement et qu'il traite moins bien.

## Les façons de faire envisagées

- **A. Une règle sur les nombres.** On extrait les nombres du message, on les ramène en cm, puis on vérifie les tailles d'un panneau. Gratuit, instantané, ça marche même quand le crédit OpenRouter est épuisé.
- **B. L'IA à chaque message.** Comprend tout, mais coûte 1 à 2 s et un appel par message, la réponse peut varier, et tout s'arrête si le crédit est épuisé.
- **C. L'IA en secours de A**, seulement pour les cas douteux.

**Choix du propriétaire : A + C.**

## Comment

### A. La règle, une seule fonction

Elle remplace `panelSizeAlone` (src/lib/whatsapp/router.ts) et `panelSizeInMessage` (src/lib/whatsapp/panel-change.ts), et avec elles les listes de séparateurs `PANEL_PAIR` et `BETWEEN`.

**1. Les nombres.**
- Les chiffres arabes orientaux sont convertis.
- Une décimale reste une décimale (« 2,80 », « 2.80 », « 244.5 »). « 2m80 » vaut 280.
- La règle actuelle de la virgule est conservée : virgule décimale après un seul chiffre, séparateur avant un nombre de trois chiffres (« 280,210 »).

**2. En cm.**
- 1000 et plus = millimètres, divisés par 10.
- Moins de 10 = mètres, multipliés par 100.
- Sinon, des cm.

**3. C'est un panneau** quand il reste exactement deux tailles : la grande de 240 à 310 cm, la petite de 120 à 215 cm. Ces seuils sont repris du code actuel.

**4. Ce n'est pas un panneau quand :**
- un prix est mentionné (درهم, dh, mad, prix, ثمن, فلوس) ;
- une liste de plusieurs pièces est donnée ;
- un 3e nombre est une quantité (« 280x122x4 », « 210-280-2 », « 280,210,2 ») ;
- la paire sort des tailles d'un panneau (« عندي 210* 140 »).

**5. L'épaisseur** n'est pas un 3e nombre (« اللوحة فيها 280 على 210 mdf ديال 18 »). Distinguer une épaisseur d'une quantité est laissé au constructeur, à condition que les cas de test ci-dessous passent.

**6. Avant la photo**, le message doit contenir seulement la taille, éventuellement précédée d'un mot comme لوحة, بانو ou panneau : c'est la règle actuelle de `panelSizeAlone`. « عندي دولاب 250 على 180 » reste un meuble. **Après la photo, ou pendant sa lecture**, une phrase compte aussi (« عندي لوح فيها280×122 »).

### C. L'IA en secours

**Quand l'appeler.** Seulement si les quatre conditions sont réunies :
- A ne trouve rien ;
- le message contient au moins deux nombres ;
- ce n'est pas une liste de pièces ni un prix ;
- le numéro a un plan sur lequel le recalcul est possible (`plannedPhotoRead`), ou une photo est en cours de lecture (`typedPanel`).

**Ce qu'on lui demande.** « Ce message donne-t-il la taille du panneau du client ? Si oui, laquelle ? », avec une réponse JSON. On utilise le modèle texte du bot, déjà configuré (`WHATSAPP_BOT_MODEL`).

**Contrôles.**
- La réponse passe par les mêmes tailles que A.
- Délai maximum : 4 s. En cas de délai dépassé, d'erreur ou de crédit épuisé, le bot se comporte comme aujourd'hui, sans panneau reconnu.
- Chaque appel est journalisé (`[whatsapp] panel: model`), avec le résultat, pour pouvoir compter combien de cas l'IA a sauvés.

### Cas de test obligatoires

Tous les exemples cités dans les commentaires actuels de router.ts, panel-change.ts et photo.ts gardent leur résultat. S'y ajoutent :

| Message | Moment | Résultat attendu |
| --- | --- | --- |
| `210 280` | pendant la lecture | 280 × 210 |
| `2.80/2.10`, `2,80/2,10` | après un plan | 280 × 210 |
| `Lawha 210/280` | après un plan | 280 × 210 |
| `عندي لوح فيها280×122` | après un plan | 280 × 122 |
| `بانو فيه 244/122` | après un plan | 244 × 122 |
| `2m80 sur 2m10` | après un plan | 280 × 210 |
| `٢٨٠ على ١٢٢` | après un plan | 280 × 122 |
| `280x122x4` | après un plan | pas un panneau |
| `250/200 درهم` | après un plan | pas un panneau |
| `عندي 210* 140` | après un plan | pas un panneau |
| `عندي دولاب 250 على 180` | avant la photo | pas un panneau |
| `اللوحة فيها 280 على 210 mdf ديال 18` | après un plan | 280 × 210 |
| `120x244` seul | avant la photo | 244 × 120 |

Pour C, des tests avec un modèle simulé vérifient trois choses : il n'est appelé que dans les conditions ci-dessus, sa réponse hors tailles est rejetée, et un délai dépassé revient au comportement actuel.

## Laissé au constructeur

- Le nom et l'emplacement de la fonction unique.
- La manière de distinguer une épaisseur d'une quantité, dans le respect des tests.
- Le texte exact demandé à l'IA.
