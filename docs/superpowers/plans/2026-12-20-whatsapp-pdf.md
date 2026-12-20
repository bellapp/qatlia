# Plan à imprimer par le bot WhatsApp (bouton 📄) — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** sous chaque plan d'un compte WhatsApp, un bouton « 📄 » qui envoie dans la conversation le PDF de ce plan.

**Architecture:** la fabrication du PDF du site sort de `POST /api/export-pdf` dans une fonction `buildCutPlanPdf`, avec une option `botPlan` qui retire ce que le bot ne sait pas. À l'appui, le webhook retrouve la lecture par son id, refait le plan (`previewPlanFor`), fabrique le PDF, le range dans un bucket public, puis l'envoie comme document WhatsApp. C'est le même modèle que l'image du plan (`deliverPicture` et `storePlanPicture`, 22/11/2026).

**Tech Stack:** Next.js route handlers, jsPDF et jspdf-autotable, Supabase (tables et Storage), API d'envoi YCloud ou Meta, tests `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-20-whatsapp-pdf-design.md`

## Global Constraints

- Le PDF du site ne change pas : les tests PDF existants (`tests/pdf-artifact.test.js`, `tests/export-pdf-route.test.js`, `tests/export-pdf-atelier.test.js`, etc.) restent verts sans modification.
- Pas de « PDF » dans un texte en darija : « ورقة المخطط ». Le nom de fichier peut finir en `.pdf`.
- Titres de bouton : 20 caractères au plus (`MENU_BUTTON_TITLE_MAX`).
- Aucun رصيد n'est pris.
- L'en-tête du PDF est celui de QatliA (`business = null`).
- Shell : jamais `cd X && …` ; modifier les fichiers avec Edit/Write ; lancer les tests dans leur propre appel.
- Production en ligne : `npm run test:node` complet. Les 12 échecs CRLF connus de main (blog, catalogues i18n, xlsx, Stripe) ne comptent pas ; aucun autre échec n'est admis.

## Ruling (écart avec la conception)

La conception prévoyait une route `GET /w/<code>/plan.pdf` que WhatsApp viendrait chercher. À la place, le webhook fabrique le fichier et le range dans un bucket public `whatsapp-pdfs`, sous le nom `<code>.pdf`, avant l'envoi.
- **Pourquoi :** c'est le modèle déjà éprouvé pour l'image du plan. WhatsApp abandonnait une image dessinée à la volée (« (#131053) Media upload error », 21/11/2026), alors que les fichiers statiques passent tout de suite. Le fichier est de toute façon fabriqué une fois pour être vérifié (décision 2 de la conception).
- **Si c'est faux :** des fichiers PDF publics avec des noms impossibles à deviner, exposés autant que le lien du plan ; ils partent avec la lecture quand elle expire. Ajouter la route plus tard reste simple.

## Review Focus

1. Contact en darija : le PDF est en arabe, et la police Amiri est chargée sans planter (Task 1, test `ar`).
2. Appui sur un `pdf:<readId>` qui n'est pas celui de ce numéro, ou inconnu : jamais de PDF, toujours la réponse « plus là » avec « 🔑 » (Task 4).
3. Appui après un changement de panneau (le code a changé) : le PDF part avec le code **actuel** de la lecture (Task 3 et Task 4).
4. Liste au-delà de `BOT_PLAN_MAX_PIECES` : pas de bouton (Task 5). Si un `pdf:` arrive quand même, l'artisan reçoit le lien du plan en texte (Task 4).
5. Fabrication, stockage ou envoi qui échoue : l'artisan reçoit le lien du plan en texte, jamais le silence (Task 4).

---

### Task 1: `buildCutPlanPdf` et l'option `botPlan`

**Files:**
- Create: `src/lib/exports/cut-plan-pdf.ts`
- Modify: `src/app/api/export-pdf/route.ts` (le corps de `POST` part dans la fonction ; la route garde la validation, la lecture de l'atelier et la `Response`)
- Modify: `src/lib/exports/pdf-catalog.ts` (une clé `recap.titleNoCost` : fr `Récapitulatif`, en `Summary`, ar `ملخص`)
- Test: `tests/cut-plan-pdf.test.js`

**Interfaces:**
- Produces: `export type CutPlanPdfData = z.infer<typeof ExportSchema>` ;
  `export async function buildCutPlanPdf(data: CutPlanPdfData, business: Atelier | null, options?: { botPlan?: boolean }): Promise<{ bytes: ArrayBuffer; fileNames: DocumentFileNames }>`.
  - `Atelier` vient de `@/lib/atelier-server` ;
  - `business` doit déjà être filtré (`name.trim()` non vide) par l'appelant ;
  - le logo est validé dedans, comme aujourd'hui.

- [ ] **Step 1: Écrire les tests qui échouent.** Ils lisent le texte avec pdfjs comme `tests/pdf-artifact.test.js` (reprendre `baseBody`, `loadPdf` et `pageText`).
  - `buildCutPlanPdf without botPlan gives the same pages and text as POST /api/export-pdf` : même `baseBody('fr')`, parsé par `ExportSchema`, avec `business` à null. Le nombre de pages est égal et le texte de chaque page est égal.
  - `the bot plan leaves out what the bot does not know` : pour `fr` et `ar`, avec `costingInput` absent, `material: ''` et `botPlan: true`. Le texte de toutes les pages ne contient ni `cat.totalCostLabel`, ni `cat.costUnavailable`, ni `cat.currencyLabel`, ni `cat.recap.costingLabel`, ni `cat.recap.financialHeader`, ni `cat.recap.title`, ni `MDF`. Il contient `cat.cuttingList.title` et `cat.recap.titleNoCost`. Les chaînes viennent de `pdfCatalogFor(locale, 'MAD')`.
  - `the bot plan in Arabic embeds the Arabic font` : avec `ar` et `botPlan: true`, les octets commencent par `%PDF` et le texte de la page 1 contient `cat.cuttingList.title`.
- [ ] **Step 2: Lancer les tests.** `node --test tests/cut-plan-pdf.test.js`. Attendu : ÉCHEC, `buildCutPlanPdf` n'existe pas.
- [ ] **Step 3: Implémenter.** Déplacer le corps sans le réécrire : `atelierForCurrentRequest` remonte dans la route avant l'appel. Sous `botPlan` :
  - pas d'encadré de coût sur la page 1 (le rectangle, `totalCostLabel` et le montant) ;
  - pas de `currencyLabel` dans l'en-tête ;
  - la colonne financière du récapitulatif est vide, avec un en-tête vide, et le titre devient `recap.titleNoCost` ;
  - les cellules de prix de « Panneaux utilisés » sont vides au lieu de `costUnavailable`.
- [ ] **Step 4: Lancer les tests.** `node --test tests/cut-plan-pdf.test.js tests/pdf-artifact.test.js tests/export-pdf-route.test.js tests/export-pdf-atelier.test.js`. Attendu : tout passe.
- [ ] **Step 5: Commit.** `refactor(pdf): fabrication du plan PDF réutilisable, option botPlan`.

### Task 2: Envoyer un document

**Files:**
- Modify: `src/lib/whatsapp/send.ts` (un type `Message` `{ document: { link; filename; caption } }`, la branche `content()` et `sendDocument`)
- Test: `tests/whatsapp-send-document.test.js`

**Interfaces:**
- Produces: `export async function sendDocument(config: WhatsAppConfig, to: string, document: { link: string; filename: string; caption: string }, fetchImpl?: typeof fetch): Promise<string | null>`.

- [ ] **Step 1: Écrire le test qui échoue.**
  - `a document goes as type document, with its link, file name and caption, to Meta and to YCloud`.
  - Pour les deux configurations (comme dans `tests/whatsapp-store-send.test.js`), le corps envoyé contient `type: 'document'` et `document: { link, filename, caption }`.
  - Le wamid est renvoyé.
- [ ] **Step 2: Lancer le test.** `node --test tests/whatsapp-send-document.test.js`. Attendu : ÉCHEC.
- [ ] **Step 3: Implémenter.** La forme est la même chez Meta et chez YCloud (documentation YCloud : `type: 'document'`, avec `document.link`, `caption` et `filename`).
- [ ] **Step 4: Lancer le test.** Attendu : il passe, et `tests/whatsapp-store-send.test.js` reste vert.
- [ ] **Step 5: Commit.** `feat(whatsapp): envoi d'un document`.

### Task 3: Retrouver la lecture et ranger le PDF

**Files:**
- Modify: `src/lib/whatsapp/photo-store.ts` (ajout de `readForPdf` ; `removePlanPdfs` est appelé aux trois endroits qui appellent `removePlanPictures`)
- Create: `src/lib/whatsapp/plan-pdf-store.ts`
- Test: `tests/whatsapp-plan-pdf-store.test.js`

**Interfaces:**
- Produces :
  - `export async function readForPdf(db: SupabaseClient, waId: string, readId: string, now: Date): Promise<{ code: string; draft: PhotoDraft } | 'expired' | null>`. Il cherche une ligne `id = readId`, `wa_id = waId`, `status = 'ok'`, et renvoie son code **actuel**. Il renvoie `'expired'` si `expires_at` est passé ou si les pièces sont purgées, et `null` si la lecture n'existe pas ou n'est pas celle de ce numéro.
  - `export async function storePlanPdf(db, code: string, bytes: Uint8Array): Promise<string | null>` : bucket `whatsapp-pdfs`, public, `application/pdf`, 10 Mo au plus, fichier `<code>.pdf`, créé à la première utilisation comme dans `plan-picture-store.ts`. Il ne lève jamais d'erreur et renvoie null en cas d'échec.
  - `export async function removePlanPdfs(db, codes: string[]): Promise<void>`.

- [ ] **Step 1: Écrire les tests qui échouent** (avec `tests/helpers/fake-supabase.js`).
  - `readForPdf: the read of this number, with its current code` : les filtres `eq id`, `eq wa_id`, `eq status ok`, et le résultat `{ code, draft: { pieces, sheet } }`.
  - `readForPdf: another number's read or none gives null; past expires_at gives 'expired'`.
  - `storePlanPdf stores <code>.pdf as application/pdf and returns its public link; creates the bucket when missing; null on failure`.
  - `a replaced or expired read removes its PDF too` : `removePlanPdfs` est appelé avec l'ancien code là où `removePlanPictures` l'est.
- [ ] **Step 2: Lancer les tests.** `node --test tests/whatsapp-plan-pdf-store.test.js`. Attendu : ÉCHEC.
- [ ] **Step 3: Implémenter.**
- [ ] **Step 4: Lancer les tests.** Attendu : ils passent, et `tests/whatsapp-photo-store.test.js` reste vert.
- [ ] **Step 5: Commit.** `feat(whatsapp): lecture par id et PDF rangé pour l'envoi`.

### Task 4: `sendPlanPdf`, l'appui sur 📄

**Files:**
- Create: `src/lib/whatsapp/plan-pdf.ts`
- Modify: `src/lib/whatsapp/copy.ts` (`PDF_COPY`, `PDF_BUTTON_PREFIX`, `pdfButton`, et l'id `` `pdf:${string}` `` dans `MenuButton['id']`)
- Modify: `src/lib/whatsapp/photo-summary.ts` (exporter `atelierSheet`)
- Modify: `src/lib/whatsapp/deliver.ts` (`DeliverKind` reçoit `'plan_pdf'`)
- Test: `tests/whatsapp-plan-pdf.test.js`

**Interfaces:**
- Consumes : `buildCutPlanPdf` (Task 1), `sendDocument` (Task 2), `readForPdf` et `storePlanPdf` (Task 3), `deliver` et `recordOutbound`, `previewPlanFor` et `atelierSheet`, `photoLink`, `loginOfferButton`.
- Produces :
  - `export const PDF_BUTTON_PREFIX = 'pdf:'` ;
  - `export function pdfButton(lang: Lang, readId: string): MenuButton`, avec pour titre `📄 ورقة المخطط` ou `📄 Plan à imprimer` ;
  - `export function pdfTapReadId(text: string | null): string | null` : l'uuid après `pdf:`, sinon null ;
  - `export async function sendPlanPdf(input: { db; config; waId: string; readId: string; lang: Lang; now: Date }): Promise<'sent' | 'link' | 'expired'>`.
- Copy (`PDF_COPY`) :
  - `caption` : ar `📄 ها هي ورقة المخطط ديالك: طبعها ولا صيفطها للي كيقطع ليك.` ; fr `📄 Voici votre plan à imprimer : imprimez-le ou envoyez-le à celui qui coupe.` ;
  - `gone` : ar `هاد المخطط ما بقاش هنا. كتلقاه فالحساب ديالك، فالمشاريع:` ; fr `Ce plan n'est plus disponible ici. Vous le trouvez dans votre compte, dans vos projets :` ;
  - `fallback(lang, link)` : ar `ها هو المخطط ديالك، حلو وطبعو من تما 👇\n${link}` ; fr `Voici votre plan, ouvrez-le pour l'imprimer 👇\n${link}`.

- [ ] **Step 1: Écrire les tests qui échouent.** Les modules `photo-store`, `plan-pdf-store`, `send`, `store` et `cut-plan-pdf` sont remplacés par des stubs (`tests/helpers/stub-module.js`).
  - `a tap on its read: the PDF of the read's current code goes as a document, logged plan_pdf`. Vérifier :
    - `buildCutPlanPdf` est appelé avec `botPlan: true`, `business` à null, `locale` égal à `lang`, `currency: 'MAD'`, `material: ''`, `projectName: 'QatliA'`, et `result` égal au plan ;
    - `storePlanPdf(code, bytes)` est appelé ;
    - `sendDocument` est appelé avec le lien rangé, `filename` à `QatliA_plan_<code>.pdf` et `caption` à `PDF_COPY.caption[lang]` ;
    - une ligne `plan_pdf` est enregistrée et la fonction renvoie `'sent'`.
  - `another number's read, an unknown id or an expired read: the gone text with the 🔑 button, never a document` : `deliver(…, PDF_COPY.gone[lang], 'fixed', [loginOfferButton(lang)])` et le retour `'expired'`.
  - `a list too long to plan, a PDF that cannot be built or stored, or a refused document: the plan's link as text` : `PDF_COPY.fallback(lang, photoLink(code))` et le retour `'link'`.
  - `pdfTapReadId reads the uuid after pdf:, nothing else` : `pdf:<uuid>` donne l'uuid ; `pdf:`, `pdf:abc`, `2` et `null` donnent null.
  - `the button titles fit WhatsApp's 20 characters and say no « PDF » in darija`.
- [ ] **Step 2: Lancer les tests.** `node --test tests/whatsapp-plan-pdf.test.js`. Attendu : ÉCHEC.
- [ ] **Step 3: Implémenter.** `sheet` vaut `atelierSheet(draft)`, réduit aux champs d'`ExportSchema` : `width`, `height`, `kerf`, `margin`. Les bytes passent dans `new Uint8Array(bytes)` pour le stockage.
- [ ] **Step 4: Lancer les tests.** Attendu : ils passent.
- [ ] **Step 5: Commit.** `feat(whatsapp): envoyer le plan à imprimer d'une lecture`.

### Task 5: Le bouton 📄 sous le plan

**Files:**
- Modify: `src/lib/whatsapp/plan-answer.ts`
- Test: `tests/whatsapp-plan-account.test.js`

**Interfaces:**
- Consumes : `pdfButton` (Task 4).

- [ ] **Step 1: Écrire et adapter les tests.**
  - Le test `an account's plan is followed by the button to open the account` attend maintenant les boutons `[loginOfferButton('ar'), pdfButton('ar', 'r1')]`.
  - Le test `the same sheet again gets the button too` attend `[loginOfferButton('fr'), pdfButton('fr', 'r0')]` : l'id est celui de la lecture renvoyée.
  - Nouveau test, `a list over BOT_PLAN_MAX_PIECES gets the 🔑 button only` : 1001 pièces donnent les boutons `[loginOfferButton('ar')]`.
- [ ] **Step 2: Lancer les tests.** `node --test tests/whatsapp-plan-account.test.js`. Attendu : ÉCHEC sur ces trois tests.
- [ ] **Step 3: Implémenter.** `offerLogin` reçoit l'id de la lecture (`readId`, ou `same.id` pour la même fiche) et le fait que la liste est planifiée (`planned`, ou `samePlanned`). Le bouton 📄 n'est ajouté que si la liste est planifiée.
- [ ] **Step 4: Lancer les tests.** Attendu : tout passe.
- [ ] **Step 5: Commit.** `feat(whatsapp): bouton 📄 sous le plan d'un compte`.

### Task 6: L'appui arrive au webhook

**Files:**
- Modify: `src/app/api/whatsapp/webhook/route.ts`
- Test: `tests/whatsapp-webhook-route.test.js`

**Interfaces:**
- Consumes : `pdfTapReadId` et `sendPlanPdf` (Task 4).

- [ ] **Step 1: Écrire les tests qui échouent.** Ajouter un stub de `@/lib/whatsapp/plan-pdf` qui garde la vraie `pdfTapReadId` et enregistre les appels à `sendPlanPdf`.
  - `a tap on 📄 sends that read's plan, even while the advisor talks, with no assistant` : en mode compte, `buttonTap('wamid.pdf1', WA_ID, 'pdf:<uuid>')` donne un appel à `sendPlanPdf` avec `{ waId: WA_ID, readId: uuid, lang }`, aucun appel à l'assistant et aucun autre envoi.
  - `outside account mode a pdf: text is not taken as a tap` : la suite habituelle se déroule et `sendPlanPdf` n'est pas appelé.
- [ ] **Step 2: Lancer les tests.** `node --test tests/whatsapp-webhook-route.test.js`. Attendu : ÉCHEC.
- [ ] **Step 3: Implémenter.** La branche se place juste avant celle de `tappedLogin` : `accounts && event.kind === 'text'`, puis `pdfTapReadId(event.text)`, puis `sendPlanPdf`. Elle marque le contact comme accueilli s'il ne l'était pas, puis `return`.
- [ ] **Step 4: Lancer les tests.** Attendu : ils passent.
- [ ] **Step 5: Commit.** `feat(whatsapp): un appui sur 📄 envoie le plan à imprimer`.

### Fin

- [ ] Lancer `npm run test:node` (sortie dans le scratchpad, lire la fin) : seuls les 12 échecs CRLF connus.
- [ ] Lancer `npx tsc --noEmit` : aucune erreur en dehors des modules locaux manquants déjà connus (`posthog-js`, `marked`, `read-excel-file`).
- [ ] Faire relire toute la branche par un relecteur neuf, puis pousser et ouvrir la PR vers main, après avoir vérifié qu'aucune PR n'existe déjà pour la branche.
