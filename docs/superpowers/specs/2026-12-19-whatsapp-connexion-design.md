# Connexion par WhatsApp et liaison des comptes Google / WhatsApp

Date : 19/12/2026. Fait suite à `2026-12-19-whatsapp-comptes-design.md` (PR #263, en ligne depuis le 19/12 avec la migration 032).

## Pourquoi

Depuis la PR #263, chaque numéro qui envoie une fiche au bot a un vrai compte QatliA : email technique `<numéro>@whatsapp.qatlia.ma`, aucun mot de passe. Ce compte ne peut pas encore ouvrir le site ni l'application. Le site ne propose que Google ou email + mot de passe. Un artisan qui se connecte avec Google tombe sur un autre compte, vide, avec 20 crédits de plus. Au départ, le propriétaire voulait justement éviter aux artisans la connexion par Gmail, qui les bloque.

Ce qu'on veut :

1. Le bot donne un lien de connexion : la personne ouvre son compte (projets, solde, PDF) sans Gmail ni mot de passe.
2. Une personne = un compte, qu'elle passe par Google ou par le bot.

Un succès : un artisan qui n'a fait que WhatsApp appuie sur « 🔑 افتح الحساب ديالي » sous son plan, ouvre le lien et voit ses débitages dans l'application. Quelqu'un qui a les deux comptes les relie une fois, puis retrouve tout, qu'il se connecte avec Google ou avec WhatsApp.

## Objectifs

- Lien de connexion envoyé par le bot, sur demande.
- Bouton « Se connecter avec WhatsApp » sur la page de connexion du site et de l'application.
- Ajouter Google à un compte né du bot.
- Relier un numéro WhatsApp à un compte Google, y compris quand ce numéro a déjà son compte bot : les deux comptes sont alors réunis.

## Hors objectifs

- Code par SMS, ou par WhatsApp avec un modèle d'authentification (coût par connexion, nouveau fournisseur).
- Séparer deux comptes déjà réunis.
- Le paiement par le bot (PR 2 de la spec des comptes), qui reste à faire.

## Anti-objectifs (échec même si « ça marche »)

- Un numéro que la personne ne possède pas peut ouvrir un compte, ou lui prendre ses projets ou ses crédits.
- Une réunion de comptes fait disparaître des projets ou des crédits achetés.
- Le lien de connexion apparaît dans des journaux, des URLs de suivi ou PostHog.
- Le bot envoie un lien de connexion sans qu'on le lui demande.

## Ce qui existe

- **Connexion :**
  - le site propose `signInWithOAuth('google')` ou email + mot de passe ;
  - le retour se fait par `/auth/callback`, qui échange le code contre une session ;
  - l'application Android est le site dans Chrome (TWA, `public/.well-known/assetlinks.json`) : une session ouverte dans Chrome vaut pour l'application.
- **Supabase :**
  - « Allow manual linking » est activé (19/12, par le propriétaire) ;
  - le lien Google se fait donc avec `linkIdentity({ provider: 'google' })` ;
  - `auth.admin.generateLink({ type: 'magiclink', email })` renvoie le lien sans envoyer d'email.
- **Comptes WhatsApp :**
  - `whatsapp_accounts(wa_id → user_id)` relie le numéro au compte ;
  - `whatsapp_existing_user` reprend un compte du site ouvert par un lien `/w/`.
- **Pages et bot :**
  - la page `/account` existe ;
  - le numéro du bot est `BOT_WHATSAPP` (`src/lib/whatsapp/site-contact.ts`).
- **Données d'un compte :** elles sont réparties dans environ 15 tables par `user_id`, dont `projects`, `credit_transactions`, `manual_payments`, `plan_lists`, `typed_list_allowances`, `whatsapp_photo_reads`, `scan_groups`, `image_extractions`, `panel_presets`, `edge_band_prices`, `ateliers` et les parrainages.

## Approches envisagées

- **Lien de connexion envoyé par le bot (choisie, 19/12).** Le numéro WhatsApp prouve que la personne est bien celle du compte. Ni SMS ni mot de passe, et rien ne coûte par connexion.
- Code par SMS ou WhatsApp (connexion par téléphone de Supabase avec Twilio) : écartée, car payante à chaque connexion et elle demande un fournisseur et un modèle approuvé.
- Liaison :
  - réunir automatiquement tout compte qui a la même adresse : impossible, l'email du bot est technique ;
  - laisser la personne relier elle-même (choisie).
- **Crédits lors d'une réunion : option C, choisie par le propriétaire (19/12).** Le compte Google est gardé. Il garde son solde et reçoit les crédits **achetés** sur le compte bot qui ne sont pas encore utilisés. Le cadeau de 20 crédits du compte bot est perdu.

## Conception

### 1. Lien de connexion par le bot

- **Déclencheur. Décision du propriétaire (19/12) : la personne ne tape rien, elle appuie.** Le lien est demandé de trois façons :
  1. **Sous chaque plan** d'un compte : juste après le plan, le bot envoie un court message avec un bouton « 🔑 افتح الحساب ديالي » (« 🔑 Ouvrir mon compte »). Un appui, et le bot envoie le lien.
  2. **Dans le menu du bot** : le menu a déjà ses 3 boutons, le maximum de WhatsApp. Pour un numéro qui a un compte, « 🔑 حسابي » remplace « Démo · كيفاش كيخدم ». C'est mon choix : la démo sert aux nouveaux, et un numéro avec un compte sait déjà comment ça marche.
  3. **Quand la personne le demande, avec ses mots** (« بغيت ندخل للتطبيق », « comment ouvrir mon compte », « كيفاش نشوف المشاريع ديالي »), à l'écrit ou en vocal : l'assistant reconnaît la demande et le bot envoie le lien directement. Il n'y a aucun mot-clé à apprendre. Les mots courts (« دخول », « connexion », « login ») sont reconnus aussi, avant l'assistant.

  La page de connexion du site et de l'application (§2) reste prévue : WhatsApp s'ouvre avec le message déjà écrit, et la personne n'a qu'à appuyer sur Envoyer.
- **Le bot répond par un lien** valable 1 heure et utilisable une seule fois, avec une phrase courte :
  - darija : « 🔑 هاد الرابط كيدخلك للحساب ديالك فالتطبيق. ما تعطيه لحتى واحد. »
  - français : « 🔑 Ce lien vous connecte à votre compte. Ne le partagez avec personne. »
- **Numéro sans compte.** Le compte est créé à ce moment-là, comme à une première fiche (20 رصيد, `signup_source = whatsapp_bot`). C'est mon choix : la personne veut l'application, la faire passer d'abord par une photo serait un détour.
- **Fabrication du lien :**
  - le serveur appelle `generateLink({ type: 'magiclink', email })` avec l'email du compte relié au numéro, qui peut être un compte Google (voir §3) ;
  - il garde le `hashed_token` et envoie un lien de notre site, `https://qatlia.ma/auth/whatsapp?t=<token>` ;
  - **Décision du propriétaire (19/12) : une page avec un bouton.** Le lien ouvre une page qui n'a qu'un grand bouton, « افتح الحساب ديالي » ou « Ouvrir mon compte » selon la langue. Ouvrir la page ne fait rien : c'est l'appui sur le bouton qui envoie le jeton au serveur (POST), qui le vérifie (`verifyOtp({ type: 'magiclink', token_hash })`), ouvre la session et redirige vers `/history`. Un aperçu de lien ou un antivirus qui ouvre la page ne grille donc pas le lien. L'aperçu est aussi coupé dans le message ;
  - si le jeton est expiré ou déjà utilisé, la page dit « lien expiré, demandez-en un autre au bot », avec le bouton WhatsApp qui ouvre la conversation avec le message déjà écrit.
- **Limites :**
  - au plus 3 liens par numéro et par heure, au-delà le bot répond une phrase courte ;
  - le lien n'est jamais écrit dans les journaux ;
  - le message est enregistré dans `whatsapp_messages` avec le jeton masqué.

### 2. « Se connecter avec WhatsApp » sur la page de connexion

- Le bouton apparaît sous « Google », sur la page de connexion et dans la fenêtre de connexion. Il ouvre `wa.me/<BOT_WHATSAPP>?text=دخول` (le texte suit la langue de la page).
- La personne envoie le message et reçoit le lien du §1.
- Sur l'application (TWA), le lien ouvert depuis WhatsApp ouvre Chrome ou l'application. Dans les deux cas, la session est partagée.

### 3. Relier WhatsApp et Google

**Décision du propriétaire (19/12) : un compte peut avoir plusieurs numéros WhatsApp.** C'est le cas d'un atelier avec plusieurs téléphones, le patron et les ouvriers : toutes les fiches sont débitées sur le même compte, et « دخول » depuis n'importe lequel de ces numéros l'ouvre.
- La migration retire la contrainte `UNIQUE` sur `whatsapp_accounts.user_id`. Un numéro reste relié à un seul compte, puisque `wa_id` est la clé.
- `/account` liste les numéros du compte, masqués, et chacun a un bouton « Retirer ».
- Le seul moyen de connexion d'un compte ne peut pas être retiré : sur un compte sans Google ni mot de passe, le dernier numéro reste. C'est mon choix.
- Un numéro retiré qui renvoie une fiche reçoit un nouveau compte bot, comme un numéro nouveau.
- « Relier mon WhatsApp » sur un compte qui a déjà des numéros en ajoute un de plus.

**Cas 1 : compte né du bot, la personne veut aussi Google.**
- Sur `/account`, un bloc « Connexion » montre les moyens de connexion du compte : WhatsApp, avec le numéro masqué `+212 6•• ••• 530`, et Google, avec son adresse.
- Si Google manque, le bouton « Ajouter Google » appelle `linkIdentity({ provider: 'google' })`, avec retour par `/auth/callback?redirect=/account`.
- Si ce Google a déjà son propre compte QatliA, Supabase refuse. La page explique alors : « Ce compte Google a déjà un compte QatliA. Connectez-vous avec Google, puis reliez votre WhatsApp depuis votre compte. » Cela renvoie au cas 3.

**Cas 2 : compte Google, numéro sans compte bot.**
- Sur `/account`, le bouton « Relier mon WhatsApp » :
  - crée un code de liaison (6 caractères faciles à lire, valable 15 minutes, utilisable une fois, rattaché au compte connecté) ;
  - ouvre `wa.me/<BOT_WHATSAPP>?text=ربط <CODE>`.
- Le bot reçoit « ربط <CODE> » et vérifie le code. Il demande une confirmation avec deux boutons, en montrant le compte masqué :
  - « 🔗 غادي نربط هاد الرقم مع الحساب b•••@gmail.com. واخا؟ » ✅ / ❌
- Sur ✅ :
  - `whatsapp_accounts(wa_id, user_id du compte Google)` est créé ;
  - le bot répond « ✅ تربط الحساب ديالك ».
- Ensuite, les fiches du bot sont débitées sur le compte Google, et « دخول » ouvre le compte Google.

**Cas 3 : les deux existent.**
- Même parcours que le cas 2. Le numéro a déjà un compte bot B, différent du compte Google G.
- Le message de confirmation le dit : « هاد الرقم عندو حساب فيه N مشروع. غادي نجمعهم فالحساب b•••@gmail.com. واخا؟ »
- Sur ✅, une fonction SQL réunit B dans G en une seule transaction :
  - **Données :**
    - toutes les lignes de B passent à G : projets et leurs pièces, lectures WhatsApp, historique des crédits, paiements, listes tapées, presets, etc. ;
    - dans les tables à une seule ligne par compte (`profiles`, `typed_list_allowances`, `referral_codes`, `ateliers`), on garde celle de G, et celle de B reste sur B.
  - **Crédits (option C) :**
    - G reçoit `min(solde de B, crédits achetés par B)` ;
    - crédits achetés = somme des ajouts de type achat ou paiement validé dans `credit_transactions` de B ;
    - le reste, c'est-à-dire le cadeau, est perdu ;
    - un mouvement « Crédits repris du compte WhatsApp » est écrit sur G ;
    - le solde de B passe à 0.
  - **Lien du numéro :** `whatsapp_accounts` passe au compte G, et tous les numéros de B avec lui s'il en a plusieurs.
  - **Sort de B :**
    - B n'est pas supprimé : il est marqué `merged_into = G` dans ses métadonnées et ne reçoit plus rien ;
    - son email technique ne peut plus servir, puisque « دخول » donne désormais le lien de G.
  - C'est mon choix plutôt qu'une suppression : rien n'est perdu si un cas imprévu se présente, et on pourra nettoyer plus tard.
- Le bot répond : « ✅ تجمعو الحسابات. لقيتي المشاريع ديالك والرصيد فالحساب ديالك. »

**Ce qui protège la liaison :**
- Le code vient d'une session ouverte sur le compte Google, et la confirmation vient du numéro lui-même.
- Quelqu'un qui pousse une autre personne à envoyer son code ne peut pas récupérer ses données sans que le bot lui montre l'adresse du compte et qu'elle appuie sur ✅.
- **Ajouté après la relecture finale (19/12) : les deux propriétaires confirment.** Le ✅ du numéro ne fait que marquer le code. La liaison se fait quand le compte connecté appuie sur « Confirmer » sur `/account`, qui affiche « Le numéro +212 6•• ••• 077 veut se relier à votre compte ». Un code vu par quelqu'un d'autre (capture d'écran, message pas envoyé) ne suffit donc plus à faire entrer son numéro dans le compte. Le code est tiré au hasard de façon cryptographique.

### 4. Ce que dit le bot et ce que dit l'assistant

- La note « MODE COMPTE » de l'assistant ne dit plus que « le compte WhatsApp n'est pas encore accessible ». Elle dit :
  - pour ouvrir son compte, appuyer sur « 🔑 افتح الحساب ديالي » sous un plan ;
  - si elle demande à ouvrir son compte, le bot lui envoie le lien lui-même : l'assistant ne lui fait rien taper.
- La ligne des FAITS sur le PDF (« créer un compte gratuit ») est remplacée en mode compte par « ouvrez votre compte avec le bouton « 🔑 افتح الحساب ديالي » sous votre plan, puis Exporter le rapport PDF ».
- Mots simples, « رصيد », jamais « سكانيها », et une seule action par message.

## Contraintes

- La production est en ligne, avec de vrais clients : la PR seule, tous les tests, et les échecs comparés à main.
- Migration à appliquer à la main : la table des codes de liaison et la fonction de réunion. Avant qu'elle soit appliquée, le bot et le site se comportent comme aujourd'hui.
- Le jeton de connexion et le code de liaison ne passent jamais par PostHog, les journaux Vercel ou les URLs de suivi.

## Laissé au constructeur

- Le découpage en PR. Ma proposition : PR A = lien de connexion (§1, §2, §4) ; PR B = liaison (§3). Chaque PR fonctionne seule.
- Le nom exact des routes, des tables et des clés de traduction, et la liste exacte des mots-clés de connexion.
- La liste des tables déplacées par la réunion, tirée de la base au moment du travail : toute table avec `user_id` vers `auth.users`.

## Choix faits par Claude (à corriger si besoin)

- Un numéro sans compte qui demande à se connecter reçoit son compte tout de suite, avec 20 رصيد.
- Dans le menu, « 🔑 حسابي » remplace « Démo » pour un numéro qui a un compte, puisque le menu est limité à 3 boutons.
- Le lien de connexion dure 1 heure, et on peut en demander au plus 3 par heure.
- Le code de liaison dure 15 minutes, avec une confirmation ✅ dans WhatsApp.
- Un compte bot réuni est gardé et marqué `merged_into`, pas supprimé.
- Crédits achetés = mouvements `purchase` de B, sauf les remboursements d'optimisation (`reason = 'refund'`), plus les ajouts positifs faits par l'admin (`adjustment`, clé `admin:`), qui sont souvent un paiement en espèces. Les bonus (parrainage, bienvenue) et le cadeau de 20 n'en font pas partie. L'usage est d'abord pris sur le cadeau. Un paiement manuel encore en attente passe à G avec les autres lignes, et sa validation crédite donc G.
- Après la réunion, B est bloqué (ban Supabase) : ses sessions ouvertes s'arrêtent au prochain renouvellement (moins d'une heure), personne ne retombe sur un compte vide.
- Si B a déjà son propre Google (cas 1 fait avant), la réunion est refusée. Le bot répond que ce numéro est relié à un autre compte Google et renvoie vers le conseiller. C'est rare, et on évite de toucher aux identités Supabase.
