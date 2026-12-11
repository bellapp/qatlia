# WhatsApp : dessin → liste des pièces validée — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a drawing with dimensions sent on WhatsApp gets a computed piece list with « ✅ صحيح / ✏️ بدّل » buttons; « صحيح » makes the plan as the number's one free read.

**Architecture:** the classify call (read-cut-list.ts) also returns the drawn carcasses; a pure module computes the pieces with the owner's fixed rules; photo.ts sends the proposal and keeps it in the failed read's details; a new drawing-answer.ts turns « صحيح » into a typed read (reservePhotoRead typed + planAndAnswer) without a second model call.

**Tech Stack:** TypeScript, Next.js route, Supabase, node:test with `loadTsModule` / `stubModule` (tests/helpers).

**Spec:** docs/superpowers/specs/2026-12-11-whatsapp-dessin-liste-design.md

## Global Constraints

- Panel thickness e = 1.8 cm; doors 0.3 cm smaller; shelves 2 cm less deep; no back panel. All sizes in cm, rounded to 0.1.
- Edges (`edgesFromCounts(edgesHeight, edgesWidth)`): every piece written front-edge first with `edgesHeight 1, edgesWidth 0`; doors `2, 2`.
- One free read per number for the whole drawing → list → plan path.
- Proposal valid 24 h. Button ids are never `1`/`2`/`3`.
- Darija: simple words, « القطع », one action per message, never a credit cost.
- Tests: `npm run test:node`; baseline is 12 known failures (blog, claims-audit, credits-policy Stripe, i18n ×6, pieces-import-file ×3). `npx tsc --noEmit -p .` only the `marked` / `read-excel-file` errors.
- Run `git diff --stat` before each commit (CRLF risk).

## Review Focus

1. A drawing read in **mm** (e.g. 800×600×560) → pieces in cm (80×60×56), never « larger than the panel ». Test in Task 2.
2. « صحيح » typed **without** a pending proposal (or after 24 h, or after a newer failed read) → normal routing, nothing planned. Test in Task 4.
3. « صحيح » twice / a number already served → no second plan. Test in Task 4.
4. A carcass missing depth, or with 0/negative numbers → no proposal, current `notAList.drawing` text. Test in Task 2 and Task 3.
5. A panel size typed before the drawing (Saudi case 280×133) → the confirmed plan uses it. Test in Task 4.

---

### Task 1: Pieces from carcasses + proposal text

**Files:**
- Create: `src/lib/whatsapp/drawing-pieces.ts`
- Test: `tests/whatsapp-drawing-pieces.test.js`

**Interfaces:**
- Produces:
  - `export interface DrawnCarcass { height: number; width: number; depth: number; dividers: number; shelves: number; doors: number }` (cm, outside sizes)
  - `export function piecesFromCarcasses(carcasses: DrawnCarcass[], lang: Lang): ReadPiece[]`
  - `export function proposalText(carcasses: DrawnCarcass[], pieces: ReadPiece[], lang: Lang): string`

- [ ] **Step 1: Write the failing tests**

```js
// one carcass 80 x 60 x 56, 1 shelf, 1 door, no divider
const p = piecesFromCarcasses([{ height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 1 }], 'ar');
assert.deepEqual(p.map(({ height, width, quantity }) => [height, width, quantity]),
  [[80, 56, 2], [56.4, 56, 2], [56.4, 54, 1], [79.7, 59.7, 1]]);
assert.deepEqual(p[0].edges, edgesFromCounts(1, 0));
assert.deepEqual(p[3].edges, edgesFromCounts(2, 2));
// 240 x 200 x 60, 2 dividers, 3 shelves, 6 doors: cases (240-3.6-3.6)/3 = 77.6
const q = piecesFromCarcasses([{ height: 200, width: 240, depth: 60, dividers: 2, shelves: 3, doors: 6 }], 'fr');
assert.deepEqual(q.map(({ height, width, quantity }) => [height, width, quantity]),
  [[200, 60, 2], [236.4, 60, 2], [196.4, 60, 2], [77.6, 58, 3], [199.7, 39.7, 6]]);
// identical carcasses add up; zero shelves / doors / dividers give no line
const r = piecesFromCarcasses([{ height: 72, width: 40, depth: 56, dividers: 0, shelves: 0, doors: 0 }, { height: 72, width: 40, depth: 56, dividers: 0, shelves: 0, doors: 0 }], 'ar');
assert.deepEqual(r.map((x) => x.quantity), [4, 4]);
// proposal text: header with 18 مم and بلا ظهر, one line per piece « HxWxQ (name) », the question
const t = proposalText([{ height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 1 }], p, 'ar');
assert.match(t, /18 مم/); assert.match(t, /بلا ظهر/); assert.match(t, /80x56x2 \(الجناب/); assert.match(t, /واش صحيح/);
assert.doesNotMatch(t, /البياسات|كريدي/);
assert.ok(looksLikeMeasurements(p.map((x) => `${x.height}x${x.width}x${x.quantity}`).join('\n')));
```

Names: ar `الجناب`, `الفوق والتحت`, `الفواصل`, `رف`, `باب`; fr `côtés`, `dessus et dessous`, `séparations`, `étagère`, `porte`. Header ar: `شفت الرسم ديال الماوبل 👍 هادي القطع اللي حسبت (لوح 18 مم، بلا ظهر، السينتة قدام وفالأبواب كاملة):` then `صندوق N — HxWxD` per carcass; end `واش صحيح؟`. fr mirrors it (`panneau 18 mm, sans fond, chant devant et tout autour des portes`, `C'est bon ?`).

- [ ] **Step 2: Run** `node --test tests/whatsapp-drawing-pieces.test.js` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** in `drawing-pieces.ts`. Order of lines per spec table: sides, top/bottom, dividers, shelves, doors. Identical (height, width, name, edges) lines across carcasses merge by summing quantity. Round with `Math.round(x * 10) / 10`.
- [ ] **Step 4: Run** the test — Expected: PASS.
- [ ] **Step 5: Commit** `feat(whatsapp): pièces d'un caisson dessiné et texte de proposition`.

### Task 2: The classify call returns the carcasses

**Files:**
- Modify: `src/lib/vision/read-cut-list.ts` (CLASSIFY_PROMPT, classifyPhoto ~l.476-512)
- Test: `tests/vision-read-cut-list.test.js`

**Interfaces:**
- Consumes: `DrawnCarcass` (Task 1).
- Produces: `export async function classifyImage(imageDataUrl: string, options: { timeoutMs: number }): Promise<{ kind: NotAListKind; carcasses: DrawnCarcass[] } | null>`; `classifyPhoto` stays, returning `(await classifyImage(...))?.kind ?? null`; `export function parseCarcasses(raw: unknown): DrawnCarcass[]`.

- [ ] **Step 1: Write the failing tests**
  - `CLASSIFY_PROMPT` matches `/"carcasses"/`, `/"unit"/`, `/séparations|dividers/`; still matches `"drawing"`, `"furniture"`, `"list"`, `"other"`.
  - `classifyImage` with a model answer `{"kind":"drawing","unit":"mm","carcasses":[{"height":800,"width":600,"depth":560,"dividers":0,"shelves":1,"doors":1}]}` → `{ kind: 'drawing', carcasses: [{ height: 80, width: 60, depth: 56, dividers: 0, shelves: 1, doors: 1 }] }`.
  - `parseCarcasses` drops a carcass with missing/zero/negative height, width or depth; non-integer or negative counts become 0; unit missing = cm.
  - `kind` other than drawing → `carcasses: []`.
  - `max_tokens` of the call is 800.
- [ ] **Step 2: Run** `node --test tests/vision-read-cut-list.test.js` — Expected: FAIL on the new tests only.
- [ ] **Step 3: Implement.** Prompt addition (French, like the rest): for "drawing" only, list each carcass drawn with its outside height, width, depth, number of vertical dividers, shelves, doors, and the unit of the dimensions ("cm" or "mm"); a carcass without its depth written is left out; a corner unit, drawers or anything else than boxes with shelves/doors/dividers → `"carcasses": []`. JSON: `{"kind":"drawing","unit":"cm","carcasses":[...]}`.
- [ ] **Step 4: Run** the test file — Expected: PASS.
- [ ] **Step 5: Commit** `feat(vision): la classification lit les caissons d'un dessin`.

### Task 3: photo.ts sends the proposal with buttons and keeps it

**Files:**
- Modify: `src/lib/whatsapp/photo.ts` (input type, l.305-317, CLASSIFY_TIMEOUT_MS l.65)
- Modify: `src/lib/whatsapp/copy.ts` (`MenuButton.id` union, new `DRAWING_BUTTONS`)
- Modify: `src/lib/whatsapp/deliver.ts` (`DeliverKind` + `'drawing_proposal'`)
- Modify: `src/app/api/whatsapp/webhook/route.ts` `handlePhotoMessage` (pass `deliverChoice`)
- Test: `tests/whatsapp-photo.test.js`

**Interfaces:**
- Consumes: `classifyImage` (Task 2), `piecesFromCarcasses`, `proposalText` (Task 1).
- Produces:
  - `MenuButton.id: '1' | '2' | '3' | 'list_ok' | 'list_edit'`
  - `export const DRAWING_BUTTONS: Record<Lang, readonly MenuButton[]>` — ar `✅ صحيح` / `✏️ بدّل`, fr `✅ C'est bon` / `✏️ Corriger`
  - handlePhoto input `deliverChoice?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>`
  - failed read `summary.details.proposal: ReadPiece[]` (cm, with edges)

- [ ] **Step 1: Write the failing tests** (stub `classifyImage` in the existing `stubModule('@/lib/vision/read-cut-list', …)`, returning `state.kind ? { kind: state.kind, carcasses: state.carcasses ?? [] } : null`; existing classify assertions now expect `timeoutMs: 12000`):
  - drawing + one carcass + `deliverChoice` given → `deliverChoice` called once with `proposalText(...)` and `DRAWING_BUTTONS[lang]`; no `notAList.drawing` text; `state.failures[0].details.proposal` deep-equals `piecesFromCarcasses(carcasses, lang)`; `details.notAList === 'drawing'`.
  - drawing + `carcasses: []` → `notAList.drawing` text as today, no `proposal`.
  - drawing + carcasses but no `deliverChoice` (read again path) → `notAList.drawing` text, no `proposal`.
  - `deliverChoice` returns false → falls back to the `notAList.drawing` text (proposal still stored).
  - furniture → unchanged.
- [ ] **Step 2: Run** `node --test tests/whatsapp-photo.test.js` — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** `CLASSIFY_TIMEOUT_MS = 12_000`. In the drawing branch: pieces = `piecesFromCarcasses`; when non-empty and `deliverChoice` exists, set `found.proposal = pieces` and pass `first = () => deliverChoice(proposalText(...), DRAWING_BUTTONS[lang])` to the existing `fail(...)`. Route: `deliverChoice: (text, buttons) => deliver(db, config, waId, text, 'drawing_proposal', buttons)`.
- [ ] **Step 4: Run** the photo, webhook-route and router test files — Expected: PASS.
- [ ] **Step 5: Commit** `feat(whatsapp): un dessin coté reçoit la liste des pièces à valider`.

### Task 4: « صحيح » makes the plan, « بدّل » asks for the list

**Files:**
- Modify: `src/lib/whatsapp/photo-store.ts` (new `latestDrawingProposal`)
- Modify: `src/lib/whatsapp/photo.ts` (export `typedPanel`)
- Modify: `src/lib/whatsapp/copy.ts` (`PHOTO_COPY.drawingEdit`)
- Create: `src/lib/whatsapp/drawing-answer.ts`
- Modify: `src/app/api/whatsapp/webhook/route.ts` `handleInbound` (before `decideFor`, after `if (!config.enabled) return;`)
- Test: `tests/whatsapp-drawing-answer.test.js`, `tests/whatsapp-photo-store.test.js`, `tests/whatsapp-webhook-route.test.js`

**Interfaces:**
- Consumes: `summary.details.proposal` (Task 3), `DRAWING_BUTTONS` ids (Task 3), `reservePhotoRead`, `latestPhotoRead`, `failPhotoRead`, `planAndAnswer`.
- Produces:
  - `export async function latestDrawingProposal(db, waId: string, now: Date): Promise<{ pieces: ReadPiece[]; at: Date } | null>` — the newest `failed` row of the number created in the last 24 h; null when it has no `summary.details.proposal` array.
  - `export function drawingReply(text: string | null): 'ok' | 'edit' | null` — `list_ok` or a message that is only a yes (نعم, ايه, إيه, صحيح, واخا, مزيان, oui, ok, d'accord, c'est bon, with optional emoji/punctuation) → `'ok'`; `list_edit`, بدّل, بدل, corriger → `'edit'`; anything else null.
  - `export async function handleDrawingAnswer(input: { db; config: Pick<WhatsAppConfig, 'photoDailyCap'>; waId; reply: 'ok' | 'edit'; lang; now; deliver; deliverImage? }): Promise<'handled' | 'none'>`
  - `PHOTO_COPY.drawingEdit` ar `كتب ليا القطع مصححين هنا فـ ميساج واحد: الطول x العرض x العدد`, fr `Tapez ici la liste corrigée, dans un seul message : longueur x largeur x nombre`.

- [ ] **Step 1: Write the failing tests**
  - store: newest failed row with proposal → `{ pieces, at }`; newest failed row without proposal → null; row older than 24 h → null.
  - `drawingReply`: `'list_ok'`, `'صحيح'`, `'واخا 👍'`, `'Oui'` → ok; `'list_edit'`, `'بدّل'` → edit; `'صحيح بغيت نزيد رف'`, `'2'`, `null` → null.
  - answer ok with proposal: `reservePhotoRead` called with `{ typed: true }`; `planAndAnswer` gets `read.pieces` = proposal and `typed: true`; no model call; → handled.
  - ok, panel 280x133 typed 5 min before the proposal → `read.sheet` = `{ height: 280, width: 133 }` (via `typedPanel(db, waId, at)`).
  - ok without proposal, or `latestPhotoRead` not null (already served) → `'none'`, nothing reserved.
  - reservation `busy` → handled, nothing sent; `daily_cap`/`unavailable` → `'none'`.
  - plan fails → `failPhotoRead`, `PHOTO_COPY.ourFault[lang]` sent, handled.
  - edit with proposal → `drawingEdit` sent, handled; edit without proposal → `'none'`.
  - webhook: button `list_ok` after a stored proposal → plan sent, `decide` not reached (no greeting/menu); `'صحيح'` without proposal → normal assistant path.
- [ ] **Step 2: Run** the three test files — Expected: new tests FAIL.
- [ ] **Step 3: Implement.** In `handleInbound`: `const reply = event.kind === 'text' ? drawingReply(event.text) : null; if (reply && (await handleDrawingAnswer({...})) === 'handled') { mark greeted if null; return; }`.
- [ ] **Step 4: Run** `npm run test:node` — Expected: 12 baseline failures only.
- [ ] **Step 5: Commit** `feat(whatsapp): صحيح lance le plan de la liste proposée, بدّل demande la liste corrigée`.

### Task 5: Assistant prompt

**Files:**
- Modify: `src/lib/whatsapp/assistant.ts` (l.107 and the note l.181)
- Test: `tests/whatsapp-assistant.test.js`

- [ ] **Step 1: Write the failing test:** the system prompt no longer matches `/Ne calcule jamais ses pièces à sa place/`; it matches `/liste proposée|boutons/` and still says to remind the pieces of a carcass when no list was proposed.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** New line 107: when a drawing with dimensions was sent, the bot already proposed a list with buttons; never recompute it, tell the person to tap « ✅ صحيح » or « ✏️ بدّل ». Without a proposal (no dimensions, furniture photo): remind the pieces of a carcass as today. Line 181: add « une liste proposée à valider » to what may already have gone out.
- [ ] **Step 4: Run** `npm run test:node` and `npx tsc --noEmit -p .` — Expected: baseline only.
- [ ] **Step 5: Commit** `fix(whatsapp): l'assistant connaît la liste proposée d'un dessin`, push, open the PR against main.
