# Comptes WhatsApp : débitages et paiement par le bot

Date : 19/12/2026. Statut : en attente de validation.

## Pourquoi

Au début, le bot WhatsApp ne devait générer qu'un premier débitage, pour montrer que la solution marche. Ensuite, le client devait passer par le site. En pratique, les gens ont pris l'habitude d'envoyer leur fiche et d'attendre le plan dans WhatsApp. Du 17 au 19/12, 8 prospects sont revenus avec une vraie liste et sont repartis sans plan. Beaucoup ont aussi du mal à se connecter au site (Gmail).

Décision du propriétaire : on garde cette habitude. Le bot devient un vrai moyen d'utiliser QatliA, avec un compte lié au numéro WhatsApp, des crédits consommés par message et un paiement proposé dans la conversation quand les crédits sont épuisés.

Ce que nous appelons un succès : un artisan qui ne sait pas utiliser l'application fait tous ses débitages par WhatsApp, paie par Cash Plus ou virement quand son solde est vide, et continue sans jamais ouvrir le site.

## Objectifs

- Créer automatiquement un compte QatliA pour chaque numéro qui envoie une fiche, avec les 20 crédits d'inscription.
- Consommer les crédits du compte à chaque plan fait par le bot, avec les mêmes règles que sur le site.
- Donner le solde restant dans chaque message de plan.
- Quand le solde est à zéro : demander le moyen de paiement (Cash Plus ou virement), puis le pack, et donner les instructions et le numéro de commande.
- Recevoir la photo du reçu dans le bot et prévenir le propriétaire.
- Le propriétaire valide dans la page Paiements existante ; le bot confirme au client que les crédits sont ajoutés.

## Hors périmètre (pour plus tard)

- Le lien de connexion au site sans Gmail, envoyé par le bot. Il ouvrira le même compte.
- La fusion d'un compte WhatsApp avec un compte Google déjà existant de la même personne.
- D'autres moyens de paiement (carte, Wafacash…). Le choix du moyen doit pouvoir en accueillir d'autres sans refonte.
- Le paiement automatique, sans validation humaine.

## À éviter absolument

- Un deuxième solde à côté de `profiles.credits` : le compte WhatsApp est un compte QatliA normal.
- Une photo de fiche prise pour un reçu, ou un reçu pris pour une fiche et facturé.
- Un crédit retiré pour un plan qui a échoué, ou retiré deux fois pour le même message (webhooks renvoyés par Meta).
- Des messages compliqués : les règles de mots simples restent valables (« رصيد », jamais « كريدي » ; « صوّرها بالتيليفون » ; un seul geste par message ; « الموقع » pour le site).
- Annoncer le coût d'une action en crédits dans les tutos (règle existante). Dans le bot, on donne seulement le solde restant.

## Contraintes trouvées dans le code (origin/main c94a8d2)

- Le solde est `profiles.credits` (un par utilisateur `auth.users`), avec un défaut de 20 (`010_pricing_v3.sql`). Toute opération passe par `credit_transactions`, dont la clé unique `stripe_payment_id` rend chaque ajout idempotent.
- Débits existants (service role) : `consume_credit` pour une photo (1 crédit couvre jusqu'à 4 feuilles par groupe de scan, `claim_scan_read`), `cover_plan_list` / `release_plan_list` pour les listes tapées (1 crédit pour 5 listes).
- Paiement manuel existant : table `manual_payments` (numéro QIA-AAAAMMJJ-XXXX, statut pending/paid/granted/refused/expired, `method` cashplus_agency/bank_transfer…, 4 packs : 30/80/200/400 crédits pour 50/100/200/300 DH). Validation par `POST /api/admin/payments`, qui appelle `add_credits` avec la clé `manual:<id>`. Page `admin/(secure)/paiements/`. Le RIB vient des variables d'environnement (`bank-transfer.ts`), le numéro Cash Plus est le numéro du conseiller.
- `/api/credits/manual`, `/api/vision` et `/api/optimize` exigent une session web : le bot devra appeler les fonctions SQL avec le service role.
- Aucune colonne ne relie un compte à un numéro WhatsApp. `whatsapp_contacts` (clé `wa_id`) a `lang`, `greeted_at`, `handoff_until`.
- `handle_new_user` remplit un email factice si l'email manque ; `profiles.email` est NOT NULL. Le code n'appelle jamais `auth.admin.createUser` aujourd'hui.
- `alertOwner` envoie déjà des alertes WhatsApp au propriétaire (`OWNER_WHATSAPP_NUMBER`), limitées à une toutes les 6 h par type. Aucune alerte n'existe pour les paiements.
- La lecture gratuite unique repose sur un index unique partiel de `whatsapp_photo_reads` (une lecture ok par `wa_id`, pour toujours) et sur `reservePhotoRead` → `'already'`, avec les exceptions suite de fiche (2 h) et personne pressée.
- Le bot sait envoyer des boutons de réponse (`send.ts`) et lire `button_reply` (`payload.ts`). WhatsApp limite un message à 3 boutons.
- Hors de la fenêtre de 24 h après le dernier message du client, WhatsApp n'accepte que des modèles approuvés par Meta.

## Approches envisagées

- **A. Un vrai compte QatliA créé à partir du numéro** (choisie par le propriétaire). Réutilise le solde, les débits, la commande de paiement, la page Paiements et la fiche client. Prépare la connexion au site sans Gmail. Inconvénient : chaque numéro devient un compte, il faut séparer « inscrit par WhatsApp » dans les chiffres.
- B. Un porte-monnaie propre à WhatsApp. Écarté : il faudrait refaire paiements, fiche client et ajout de crédits, et la personne aurait deux soldes si elle s'inscrit ensuite sur le site.
- C. Lectures gratuites comptées sur le numéro, compte créé au premier paiement. Écarté : deux systèmes de comptage et un passage délicat entre les deux.

## Ce que le propriétaire a décidé

1. Compte créé automatiquement à partir du numéro, avec les 20 crédits offerts.
2. Les plans du bot consomment ces crédits.
3. Solde à zéro : le bot demande d'abord le moyen de paiement, « Cash Plus ou virement », d'autres moyens viendront plus tard.
4. Le propriétaire valide les paiements.
5. Le reçu est envoyé au bot, pas au numéro du conseiller.
6. Une photo = 1 crédit, toujours.
7. Chaque fiche crée un projet dans le compte (sauf si c'est la même que la précédente), pour l'historique dans l'application.

## Le parcours

```
Client : [photo de sa fiche]
Bot    : 📸 كنقرا الورقة ديالك…
Bot    : [carte du plan] … بقا ليك 19 رصيد
   … plans suivants, le solde baisse …
Bot    : سالا الرصيد ديالك. كيفاش بغيتي تخلص؟   [Cash Plus] [Virement]
Client : [Cash Plus]
Bot    : choix du pack (30 رصيد = 50 DH … 400 رصيد = 300 DH)
Client : [80 رصيد – 100 DH]
Bot    : instructions Cash Plus + numéro de commande QIA-…
         « صيفط ليا صورة الوصل هنا »
Client : [photo du reçu]
Bot    : accusé de réception (« غادي نتأكدو ونزيدو ليك الرصيد »)
→ Propriétaire : alerte WhatsApp « commande QIA-…, 100 DH, Cash Plus, <nom> <numéro>, reçu reçu »
→ Propriétaire : valide dans la page Paiements
Bot    : ✅ تزاد ليك 80 رصيد. صيفط الورقة الجاية.
```

## Règles de fonctionnement

### Compte

- Créé à la première fiche (photo ou liste tapée) d'un numéro, pas au simple « سلام » : les gens qui ne font que saluer ne deviennent pas des comptes.
- Avant de créer un compte, le bot cherche un compte existant de ce numéro : quelqu'un qui s'est inscrit sur le site par le lien d'un plan `/w/<code>` a `whatsapp_code` dans ses métadonnées, et ce code mène à son `wa_id` par `whatsapp_photo_reads` (`021_admin_client_phones.sql`). S'il en trouve un (le plus récent s'il y en a plusieurs), il l'utilise : pas de deuxième solde ni de deuxième cadeau de 20 crédits.
- Limite acceptée pour cette version : une personne qui a déjà un compte bot et s'inscrit ensuite avec Google par un lien `/w/` aura deux comptes. Le futur lien de connexion réglera ce cas.
- Un seul compte par `wa_id`, enregistré dans un lien `wa_id → user_id` (nouvelle colonne de `whatsapp_contacts` ou table dédiée, au choix du constructeur). La création doit résister à deux messages simultanés du même numéro.
- Marqué comme inscrit par WhatsApp (`signup_source = whatsapp_bot`, distinct du `whatsapp` des inscriptions par un lien `/w/`, et `signup_medium = bot_account`), pour que les chiffres d'inscription du site ne soient pas faussés et que l'administration puisse filtrer.
- Les numéros qui ont déjà eu leur lecture d'essai (dont les 8 revenus cette semaine) reçoivent aussi leur compte et leurs 20 crédits à leur prochaine fiche.

### Crédits

- **Décision du propriétaire : une photo lue = 1 crédit, toujours**, pour faire simple (le public du bot ne sait pas utiliser l'application). Pas de groupe de 4 feuilles comme sur le site.
- Listes tapées : 1 crédit pour 5 listes, comme sur le site (`cover_plan_list`).
- Le crédit n'est retiré que si le plan est envoyé. Échec de lecture, dessin, photo de meuble, « ما قدرتش نقرا » : rien n'est retiré.
- Un même message WhatsApp (même `wamid`) ne peut pas être facturé deux fois.
- Le solde restant apparaît dans le message de plan, en chiffres simples (« بقا ليك 19 رصيد » / « Il vous reste 19 crédits »).
- Re-plan sur un panneau d'une autre taille tapé par le client : gratuit, comme aujourd'hui.
- Les règles de lecture d'essai unique, de suite de fiche dans les 2 h et de personne pressée disparaissent pour les comptes. Le renvoi vers le site (« الموقع ») n'est plus envoyé quand il reste des crédits.

### Projets (historique)

- **Décision du propriétaire : chaque fiche lue par le bot crée un projet dans le compte** (`projects` + `pieces`), sauf si c'est la même fiche que la précédente. Quand la personne ouvrira l'application avec son compte, elle verra l'historique de ses débitages.
- « Même fiche que la précédente » (choix de Claude) : la liste de pièces lue (dimensions et quantités, sans tenir compte de l'ordre) est identique à celle du dernier projet du compte. Dans ce cas, pas de nouveau projet et pas de crédit retiré : le bot renvoie le plan existant.
- Un re-plan sur une autre taille de panneau tapée par le client met à jour le projet existant (dimensions du panneau), sans nouveau projet ni crédit.
- Nom du projet : la date et l'heure de la fiche (par exemple « WhatsApp 19/12 10:51 »), sauf si le constructeur trouve mieux sans demander d'effort au client.
- Le projet reprend les réglages du plan envoyé : panneau, sens du ramage, chants, poignées intégrées, tels que le bot les a lus.

### Solde à zéro

- Une fiche (photo ou liste tapée) reçue avec un solde de zéro n'est pas lue. Le bot répond par la question de paiement.
- Question 1 : le moyen, avec des boutons (Cash Plus, Virement). La liste vient d'une configuration, pour ajouter d'autres moyens plus tard sans toucher au parcours.
- Question 2 : le pack, parmi les 4 packs existants. Quatre choix dépassent les 3 boutons WhatsApp : message liste ou choix numérotés, au choix du constructeur.
- Le bot crée la commande dans `manual_payments`, avec le moyen choisi, le pack et le numéro QIA-…, puis donne les instructions de ce moyen (numéro Cash Plus, ou RIB) et demande la photo du reçu.
- Une seule commande en attente par compte, comme sur le site. Si le client redemande, le bot rappelle la commande en cours.
- Le propriétaire reçoit une alerte WhatsApp à la création de la commande. Pas de limite « une toutes les 6 h » pour ce type d'alerte : chaque commande compte.

### Reçu

- Règle simple : tant qu'une commande attend et que le solde est à zéro, toute photo est traitée comme un reçu, jamais comme une fiche (un reçu peut tenir en plusieurs photos). Aucune lecture, aucun crédit retiré. Une liste tapée pendant l'attente reçoit « on vérifie votre paiement ; renvoyez votre fiche quand vos crédits sont ajoutés ». Le bot ne garde pas les fiches pour les lire plus tard : le message de validation invite à les renvoyer.
- Le bot accuse réception et copie l'image dans le stockage Supabase (les liens de média WhatsApp expirent), rattachée à la commande. La page Paiements affiche le ou les reçus de chaque commande.
- Le propriétaire reçoit une alerte WhatsApp (commande, montant, moyen, nom, numéro complet, « reçu reçu, voir la page Paiements »).
- Commande en attente : le rappel du bot propose un bouton pour l'annuler (statut `expired`, comme l'annulation sur le site), puis le client peut en refaire une. Une commande sans reçu depuis 7 jours est annulée automatiquement.

### Validation

- Le propriétaire valide dans la page Paiements existante (même bouton, même `add_credits`).
- À la validation, le bot envoie au client « ✅ تزاد ليك 80 رصيد ». Si la validation arrive plus de 24 h après le dernier message du client, ce message doit passer par un modèle WhatsApp approuvé ; le propriétaire doit créer ce modèle dans YCloud (voir « Points à préparer »).
- Un refus est annoncé au client avec le numéro du conseiller.

### Ce qui ne change pas

- Le numéro du conseiller 212600937523 reste le contact humain ; le bot se tait toujours pendant qu'un humain répond (`handoff_until`).
- L'assistant continue de répondre aux questions ; son prompt doit être mis à jour (crédits par WhatsApp, solde, paiement), en gardant « رصيد ».
- Le lien du plan `/w/<code>` et sa durée de 24 h ne changent pas.

## Choix faits par Claude (à corriger si besoin)

- Création du compte à la première fiche plutôt qu'au premier message.
- Listes tapées au tarif du site (1 crédit pour 5) et mêmes 4 packs aux mêmes prix.
- Même fiche renvoyée : pas de crédit, plan existant renvoyé.
- Compte existant d'un numéro retrouvé par `whatsapp_code` et réutilisé.
- Pendant une commande en attente, toute photo est un reçu ; reçus copiés dans le stockage et affichés dans la page Paiements ; bouton d'annulation et annulation automatique au bout de 7 jours sans reçu.
- Pas d'avertissement « solde bas » dans la première version ; le solde affiché dans chaque plan suffit.
- Numéros hors du Maroc (pas +212) : même compte et mêmes crédits, mais à zéro le bot les oriente vers le numéro du conseiller au lieu de Cash Plus et virement, qui ne marchent qu'au Maroc.
- Le message d'accueil et les textes qui parlent d'« un exemple gratuit » ou renvoient vers le site sont réécrits pour parler des 20 رصيد gratuits par WhatsApp.

## Points à préparer par le propriétaire

- Un modèle WhatsApp approuvé pour « crédits ajoutés », pour confirmer une validation faite plus de 24 h après le dernier message du client.
- Vérifier que le numéro Cash Plus et le RIB affichés sur le site sont ceux à donner dans le bot.

## Laissé au constructeur

- Où stocker le lien `wa_id → user_id`, et comment créer l'utilisateur (`auth.admin.createUser` avec le téléphone confirmé ou un email technique, en respectant `handle_new_user` et `profiles.email` NOT NULL).
- Le format exact du choix de pack (message liste ou choix numérotés).
- Le découpage en PR, à condition qu'aucune PR n'empile sur une autre et que chaque PR laisse la production cohérente.
