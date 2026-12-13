# Taille du panneau reconnue sans liste de séparateurs — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** le bot reconnaît une taille de panneau tapée à ses dimensions, quel que soit le séparateur. L'IA ne sert qu'en secours.

**Architecture:**
- **Module `panel-size.ts`**, pur, sans appel externe. Il extrait les nombres, les ramène en cm et vérifie les tailles d'un panneau.
- **`panelSizeAlone` et `panelSizeInMessage`** gardent leur nom et leur signature, mais délèguent à ce module : les appelants et les tests existants ne changent pas.
- **Module `panel-model.ts`** : il interroge le modèle texte du bot, avec 4 s maximum. Il est injecté sous forme de fonction `askModel` dans `handlePanelChange`, `typedPanel` et la branche « photo en lecture » du webhook.

**Tech Stack:** TypeScript, Next.js route, tests `node --test` via `tests/helpers/load-ts-module`, avec `stubModule` pour remplacer les modules.

**Spec:** `docs/superpowers/specs/2026-12-13-whatsapp-panneau-intelligent-design.md`

## Global Constraints

- Panneau = la grande taille de 240 à 310 cm, la petite de 120 à 215 cm, bornes comprises.
- Conversion en cm : 1000 et plus = mm (divisés par 10), moins de 10 = mètres (multipliés par 100), sinon des cm.
- Virgule décimale seulement après un seul chiffre (« 2,80 »). Une virgule devant un nombre de trois chiffres sépare deux tailles (« 280,210 »).
- Mots de prix qui excluent tout panneau : درهم, ثمن, فلوس, dh, dhs, mad, prix.
- IA : modèle `config.model` (`WHATSAPP_BOT_MODEL`), clé `config.openrouterKey`, délai maximum 4000 ms, journal `[whatsapp] panel: model`.
- Sans clé, ou en cas de délai dépassé, d'erreur HTTP (402/403 compris) ou de JSON illisible : pas de panneau, le comportement est celui d'aujourd'hui.
- Tous les tests existants qui portent sur `panelSizeAlone` et `panelSizeInMessage` passent **sans modification** : whatsapp-panel-separators, whatsapp-panel-change, whatsapp-router, whatsapp-eastern-digits, whatsapp-typed-furniture.
- Baseline : `npm run test:node` a 10 échecs dus aux fins de ligne CRLF, sur main aussi. Comparer avec ces 10-là.

## Review Focus

1. **Les chiffres du darija en lettres latines** (« war9 », « 3la », « m3a ») ne sont jamais des nombres. Ils restent collés à des lettres latines autres que x, m, cm, mm. → Task 1, `latin darija digits`.
2. **Téléphones et dates écrits avec des espaces** (« 0661 65 83 38 », « 13 12 2026 ») ne sont pas un panneau. L'espace devenant un séparateur, c'est le nouveau risque. → Task 1, `phones and dates`.
3. **Deux pièces sur deux lignes** (« 280 210\n60 45 ») ne sont pas un panneau, et l'IA n'est pas appelée. → Task 1 (`mightBePanel`) et Task 3.
4. **L'IA qui renvoie une taille hors des tailles d'un panneau**, ou une réponse sans panneau : rejetée. → Task 2.
5. **Un panneau tapé pendant la lecture d'une photo et reconnu seulement par l'IA** : le prospect reçoit « panneau noté », et le plan de la photo l'utilise. → Task 3.

---

### Task 1: Reconnaître le panneau à ses dimensions

**Files:**
- Create: `src/lib/whatsapp/panel-size.ts`
- Modify:
  - `src/lib/whatsapp/router.ts:109-133` : `PANEL_WORD`, `PANEL_PAIR`, `panelSizeAlone` ;
  - `src/lib/whatsapp/panel-change.ts:28-103` : `SIZE`, `BETWEEN`, `PANEL_WORD`, `PAIR`, `TRIPLE*`, `COMMA_LIST`, `THICKNESS_MAX`, `MONEY`, `toCm`, `panelSizeInMessage`.
- Test: `tests/whatsapp-panel-size.test.js` (nouveau).

**Interfaces:**
- Produces, dans `src/lib/whatsapp/panel-size.ts` :
  - `export type PanelMode = 'alone' | 'sentence'`
  - `export function readPanelSize(text: string, mode: PanelMode): ReadSheet | null`
  - `export function panelInRange(a: number, b: number): ReadSheet | null` : a et b en cm, dans n'importe quel ordre. Renvoie `{ height: max, width: min }` si c'est un panneau, sinon null.
  - `export function mightBePanel(text: string): boolean`
  - `ReadSheet` vient de `@/lib/vision/read-cut-list` : `{ height: number; width: number }`.
- `panelSizeAlone(text)` devient `readPanelSize(text, 'alone')` et `panelSizeInMessage(text)` devient `readPanelSize(text, 'sentence')`. Mêmes exports, mêmes signatures.
- `panel-size.ts` n'importe ni `router.ts` ni `panel-change.ts`, pour éviter les imports circulaires. Il appelle `toLatinDigits` de `@/lib/whatsapp/digits`.

**La règle (ce que le code doit faire)**

1. **Nettoyage.**
   - Appeler `toLatinDigits`.
   - Récrire « 2m80 » et « 2 m 80 » (un chiffre, m, deux chiffres) en « 2.80 ».
2. **Nombres.**
   - Un nombre suit le motif `SIZE` actuel, `(?:\d,\d+|\d+(?:\.\d+)?)`.
   - Il est **ignoré** s'il est collé à une lettre latine, sauf x, X, m, cm, mm. C'est ce qui écarte les chiffres du darija en lettres latines.
   - Collé à une lettre arabe, il compte (« الاوحي280,210 », « فيها280×122 »).
3. **Adjacence.** Deux nombres sont *adjacents* si ce qui les sépare contient :
   - soit aucune lettre (espaces, symboles, ponctuation, tatweel ـ, « .. », « … ») ;
   - soit un seul mot de liaison : x, على, في, ف, فـ, و, sur, par, 3la, fi.
4. **Mode `alone`.**
   - Retirer un éventuel mot de panneau en tête : لوحة, اللوحة, لوح, اللوح, بلاكة, بلاكا, البانو, بانو, panneau, paneau, plaque, panel, lawha, louha, blaka, bano.
   - Le reste doit être exactement deux nombres adjacents, rien d'autre. Ils passent par `panelInRange`.
5. **Mode `sentence`.** C'est null dans chacun de ces cas :
   - un mot de prix ;
   - plus d'une ligne qui contient des nombres ;
   - trois nombres en suite adjacente (pièce + quantité) ;
   - `COMMA_LIST` actuel (`\d{2,4}\s*[,،]\s*\d{2,4}\s*[,،]\s*\d+`) ;
   - plus de deux nombres au-dessus de 40.

   Sinon :
   - **une seule paire adjacente** de nombres au-dessus de 40 : c'est elle ;
   - **aucune paire adjacente** : exactement deux nombres au-dessus de 40, et un mot de panneau dans le message (`PANEL_WORD` actuel de panel-change, élargi aux mots latins ci-dessus).

   Un nombre de 40 ou moins, non adjacent à la paire, est une épaisseur et ne compte pas. Au plus un tel nombre est accepté : deux petits nombres font une date ou une liste, donc null.
6. **`mightBePanel(text)`** est vrai si toutes ces conditions sont réunies :
   - une seule ligne contient des nombres ;
   - pas de mot de prix ;
   - 2 ou 3 nombres en tout, selon la règle 2 ;
   - pas trois nombres en suite adjacente.

- [ ] **Step 1: Écrire les tests qui échouent** dans `tests/whatsapp-panel-size.test.js`

```js
const { readPanelSize, panelInRange, mightBePanel } = loadTsModule('src/lib/whatsapp/panel-size.ts');
const { panelSizeInMessage } = loadTsModule('src/lib/whatsapp/panel-change.ts');
const { panelSizeAlone } = loadTsModule('src/lib/whatsapp/router.ts');

test('askorelhsn 13/12: two sizes parted by a space are the panel', () => {
  assert.deepEqual(panelSizeInMessage('210 280'), { height: 280, width: 210 });
  assert.deepEqual(panelSizeAlone('210 280'), { height: 280, width: 210 });
});
test('the panels typed after a plan on 13/12', () => {
  for (const [text, panel] of [
    ['2.80/2.10', [280, 210]], ['2,80/2,10', [280, 210]], ['Lawha 210/280', [280, 210]],
    ['عندي لوح فيها280×122', [280, 122]], ['بانو فيه 244/122', [244, 122]],
    ['2m80 sur 2m10', [280, 210]], ['٢٨٠ على ١٢٢', [280, 122]],
    ['اللوحة فيها 280 على 210 mdf ديال 18', [280, 210]], ['280 # 210', [280, 210]], ['280=210', [280, 210]],
  ]) assert.deepEqual(panelSizeInMessage(text), { height: panel[0], width: panel[1] }, text);
});
test('not a panel', () => {
  for (const text of ['280x122x4', '250/200 درهم', 'عندي 210* 140', '280 210 4']) assert.equal(panelSizeInMessage(text), null, text);
  assert.equal(panelSizeAlone('عندي دولاب 250 على 180'), null);
  assert.deepEqual(panelSizeAlone('120x244'), { height: 244, width: 120 });
});
test('latin darija digits are letters, not numbers', () => {
  assert.equal(panelSizeInMessage('200×220 PISOR 50 chal man war9'), null);
  assert.deepEqual(panelSizeInMessage('lawha dyali 3la 280 210'), { height: 280, width: 210 });
  assert.equal(mightBePanel('3 lwar9at'), false);
});
test('phones and dates are never a panel', () => {
  for (const text of ['0661 65 83 38', '13 12 2026', '13/12/2026', '0661-65-83-38']) {
    assert.equal(panelSizeInMessage(text), null, text);
    assert.equal(panelSizeAlone(text), null, text);
  }
});
test('panelInRange keeps the panel sizes only, longer side first', () => {
  assert.deepEqual(panelInRange(210, 280), { height: 280, width: 210 });
  assert.deepEqual(panelInRange(240, 120), { height: 240, width: 120 });
  assert.deepEqual(panelInRange(310, 215), { height: 310, width: 215 });
  assert.equal(panelInRange(311, 200), null);
  assert.equal(panelInRange(250, 119), null);
  assert.equal(panelInRange(239, 150), null);
});
test('mightBePanel: one line, two or three numbers, no price, no piece with its count', () => {
  for (const text of ['طول 280 عرض 210', 'deux mètres 80 et 210', '280 210']) assert.equal(mightBePanel(text), true, text);
  for (const text of ['280 210\n60 45', '180x60x2', '250/200 درهم', 'شحال الثمن؟', '280', '1 2 3 4']) assert.equal(mightBePanel(text), false, text);
});
```

- [ ] **Step 2: Lancer pour vérifier l'échec**

Run: `node --test tests/whatsapp-panel-size.test.js`
Expected: FAIL, le module `src/lib/whatsapp/panel-size.ts` est introuvable.

- [ ] **Step 3: Écrire `src/lib/whatsapp/panel-size.ts`** selon la règle ci-dessus. Remplacer ensuite le corps de `panelSizeAlone` (router.ts) et de `panelSizeInMessage` (panel-change.ts) par l'appel à `readPanelSize`, et supprimer les constantes devenues inutiles.
  - Garder les commentaires qui citent les prospects (J, mustaphadakhla85, Abdeltif, Said…) : les placer au-dessus de la règle correspondante, dans panel-size.ts.
  - `router.ts` garde `SIZE`, `DASH` et `DASH_PAIR` s'ils servent encore à `looksLikeMeasurements` et `joinDashPairs`.

- [ ] **Step 4: Lancer les nouveaux tests et tous les anciens tests du panneau**

Run: `node --test tests/whatsapp-panel-size.test.js tests/whatsapp-panel-separators.test.js tests/whatsapp-panel-change.test.js tests/whatsapp-router.test.js tests/whatsapp-eastern-digits.test.js tests/whatsapp-typed-furniture.test.js`
Expected: PASS, 0 échec.

- [ ] **Step 5: Commit**

```bash
git add src/lib/whatsapp/panel-size.ts src/lib/whatsapp/router.ts src/lib/whatsapp/panel-change.ts tests/whatsapp-panel-size.test.js
git commit -m "feat(whatsapp): la taille du panneau reconnue à ses dimensions, quel que soit le séparateur"
```

---

### Task 2: Demander à l'IA

**Files:**
- Create: `src/lib/whatsapp/panel-model.ts`
- Test: `tests/whatsapp-panel-model.test.js` (nouveau)

**Interfaces:**
- Consumes: `panelInRange` (Task 1).
- Produces:
  - `export const PANEL_MODEL_TIMEOUT_MS = 4000`
  - `export async function askPanelSize(input: { text: string; apiKey: string; model: string; fetchImpl?: typeof fetch; timeoutMs?: number }): Promise<ReadSheet | null>`
- **L'appel :** POST vers `https://openrouter.ai/api/v1/chat/completions`, avec les mêmes en-têtes que `askAssistant` (assistant.ts:262-268), `response_format: { type: 'json_object' }`, `temperature: 0`, `max_tokens` 200 et `reasoning: { effort: 'low', exclude: true }`.
- **Ce qu'on demande au modèle :** répondre `{"panel":{"long":<cm>,"short":<cm>}}` si le message donne la taille d'un panneau entier (planche à découper), et `{"panel":null}` sinon (pièce, meuble, prix, question). Le texte exact du message système est laissé à l'implémenteur.
- **Contrôle de la réponse :** elle passe par `panelInRange`. On journalise `[whatsapp] panel: model` avec `found` / `none` / `rejected` / `error`, sans le texte du client.

- [ ] **Step 1: Écrire les tests qui échouent.** Un faux `fetchImpl` renvoie `{ choices: [{ message: { content } }] }`.
  - `content = '{"panel":{"long":280,"short":210}}'` → `{ height: 280, width: 210 }`
  - `content = '{"panel":{"long":2.8,"short":2.1}}'` → null : hors tailles, rien n'est converti ici.
  - `content = '{"panel":{"long":250,"short":60}}'` → null
  - `content = '{"panel":null}'` → null
  - `content = 'pas du json'` → null
  - réponse HTTP 402 → null
  - fetch qui ne répond pas, avec `timeoutMs: 50` → null en moins de 1 s
  - le corps envoyé contient `"model":"m"`, et le message de l'utilisateur est le texte du client.

- [ ] **Step 2: Lancer pour vérifier l'échec**

Run: `node --test tests/whatsapp-panel-model.test.js`
Expected: FAIL, module introuvable.

- [ ] **Step 3: Écrire `askPanelSize`.** `AbortSignal.timeout(timeoutMs ?? PANEL_MODEL_TIMEOUT_MS)`, avec un try/catch global qui renvoie null.

- [ ] **Step 4: Lancer**

Run: `node --test tests/whatsapp-panel-model.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/lib/whatsapp/panel-model.ts tests/whatsapp-panel-model.test.js
git commit -m "feat(whatsapp): l'IA en secours pour reconnaître une taille de panneau"
```

---

### Task 3: Brancher l'IA là où un panneau est attendu

**Files:**
- Modify:
  - `src/lib/whatsapp/panel-change.ts` (`handlePanelChange`, vers la ligne 105) ;
  - `src/lib/whatsapp/photo.ts` (`typedPanel`, vers la ligne 378, et son appel ligne 362) ;
  - `src/app/api/whatsapp/webhook/route.ts` (vers les lignes 658-682).
- Test: `tests/whatsapp-panel-change.test.js`, `tests/whatsapp-webhook-route.test.js`, et le test qui couvre `typedPanel` (`grep -l typedPanel tests/` : sinon, ajouter `tests/whatsapp-typed-panel.test.js`).

**Interfaces:**
- Consumes: `readPanelSize`, `mightBePanel` (Task 1) ; `askPanelSize` (Task 2).
- Produces:
  - `export type AskPanel = (text: string) => Promise<ReadSheet | null>` dans `panel-size.ts` (type seul).
  - `handlePanelChange(input)` accepte `askModel?: AskPanel`.
  - `typedPanel(db, waId, photoAt, askModel?: AskPanel)` : le 4e paramètre est optionnel, et `drawing-answer.ts` reste inchangé.

**Ce qui change :**
- **`handlePanelChange`.**
  - Si `panelSizeInMessage` donne null, que `mightBePanel(text)` est vrai et que `askModel` est fourni : lire d'abord `plannedPhotoRead`. S'il n'y a pas de plan, renvoyer `'fallback'` sans appeler l'IA. S'il y en a un, `panel = await askModel(text)`.
  - La suite est inchangée.
- **`typedPanel`.** Pour un texte envoyé *depuis la photo* où `panelSizeInMessage` donne null et `mightBePanel` est vrai : `await askModel?.(text)`. Les textes envoyés avant la photo ne passent jamais par l'IA (règle `alone`).
- **`photo.ts:362`.** Passer `askModel` construit depuis `config`, quand `config.openrouterKey` existe.
- **`route.ts`.**
  - Construire `const askModel = config.openrouterKey ? (text) => askPanelSize({ text, apiKey: config.openrouterKey, model: config.model }) : undefined`.
  - Pendant la lecture (`readWait === 'running'`) : `const panel = panelSizeInMessage(input.message) ?? (mightBePanel(input.message) && askModel ? await askModel(input.message) : null)`.
  - Passer `askModel` à `handlePanelChange`.

- [ ] **Step 1: Écrire les tests qui échouent.**
  - **panel-change** : avec `askModel` simulé qui compte ses appels et renvoie `{ height: 280, width: 210 }` :
    - `'طول 280 عرض 210'` avec un plan → plan refait sur 280 × 210, `'handled'`, 1 appel ;
    - `'280x210'` → `'handled'`, 0 appel (A suffit) ;
    - `'طول 280 عرض 210'` sans plan (`planned = null`) → `'fallback'`, 0 appel ;
    - `'280 210\n60 45'` → 0 appel ;
    - `askModel` qui renvoie null → `'fallback'`.
  - **typedPanel** :
    - `'طول 280 عرض 210'` envoyé après la photo, avec `askModel` → `{ height: 280, width: 210 }` ;
    - le même texte envoyé avant la photo → null, 0 appel ;
    - sans `askModel` → null.
  - **webhook route** : photo en lecture, `panelSizeInMessage` stub → null, message `'طول 280 عرض 210'`, `@/lib/whatsapp/panel-model` stub `askPanelSize` → `{ height: 280, width: 210 }`. Le message « panneau noté » (`panelNoted`) doit partir. Sans `openrouterKey`, aucun appel.

- [ ] **Step 2: Lancer pour vérifier l'échec**

Run: `node --test tests/whatsapp-panel-change.test.js tests/whatsapp-webhook-route.test.js tests/whatsapp-typed-panel.test.js`
Expected: FAIL sur les nouveaux tests seulement.

- [ ] **Step 3: Faire les branchements décrits ci-dessus.**

- [ ] **Step 4: Lancer les tests du bot, puis la suite complète**

Run: `node --test tests/whatsapp-*.test.js`
Expected: PASS

Run: `npm run test:node > "$TEMP/panneau-tests.txt" 2>&1; tail -40 "$TEMP/panneau-tests.txt"`
Expected: seulement les 10 échecs CRLF habituels, à comparer avec main.

Run: `npx tsc --noEmit -p .`
Expected: aucune erreur.

- [ ] **Step 5: Commit**

```bash
git add src/lib/whatsapp/panel-change.ts src/lib/whatsapp/photo.ts src/app/api/whatsapp/webhook/route.ts src/lib/whatsapp/panel-size.ts tests/
git commit -m "feat(whatsapp): l'IA cherche le panneau quand la règle ne le trouve pas, après un plan ou pendant la lecture"
```

Vérifier les fins de ligne avec `git diff --stat` avant chaque commit.
