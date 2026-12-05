# WhatsApp dessins de meuble — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Count the drawings / furniture photos sent on WhatsApp (and how many of those numbers later got a plan) on /admin/whatsapp, and answer them with a checklist of a carcass's pieces.

**Architecture:** One Supabase query over `whatsapp_photo_reads` for the last 30 days (status `failed` or `ok`, `notAList` pulled out of the JSON summary), summed in memory by a pure function. The bot's reply is a copy change in `PHOTO_COPY.notAList`.

**Tech Stack:** Next.js server component, Supabase JS, node:test with `tests/helpers/load-ts-module` and `tests/helpers/fake-supabase` (filters recorded, not applied).

**Spec:** docs/superpowers/specs/2026-12-05-whatsapp-dessins-design.md

## Global Constraints

- Window: the 30 last days. « Ont ensuite eu un plan » = a row with status `ok` for the same `wa_id`, created after that number's first drawing/furniture failure in the window.
- Display: « Dessins : N · Photos de meuble : N · Ont ensuite eu un plan : X sur Y numéros ».
- Never select the pieces or the sheet (only `wa_id, status, created_at` and `notAList`).
- Copy: the exact ar/fr texts of the spec; furniture: « هادي تصويرة ديال الماوبل » / « C'est une photo du meuble ». Never « sur une feuille », never « سكان ».
- A query error never breaks the page: the block shows an error notice, the failed-reads list still renders.

## Review Focus

- A number with two drawings counts twice in « Dessins » but once in « numéros » (pinned in Task 1).
- An `ok` row *before* the drawing does not count as « ensuite » (pinned in Task 1).
- A number hidden behind a username (`MA.…` wa_id) is counted like any other (pinned in Task 1: wa_id used as-is).
- Rows with no `notAList` (other failures) are ignored (pinned in Task 1).
- The typed example `72x56x2` is still recognised as measurements by the router (pinned in Task 2).

---

### Task 1: Count on /admin/whatsapp

**Files:**
- Modify: `src/lib/admin/whatsapp-reads.ts`
- Modify: `src/app/(site)/admin/(secure)/whatsapp/page.tsx`
- Test: `tests/admin-whatsapp-failed-reads.test.js`

**Interfaces:**
- Produces: `DESIGN_WINDOW_DAYS = 30`; `interface DesignPhotoStats { drawings: number; furniture: number; numbers: number; laterPlan: number }`; `summarizeDesignPhotos(rows: { wa_id: string | null; status: string; created_at: string; notAList: string | null }[]): DesignPhotoStats`; `getDesignPhotoStats(db: SupabaseClient, now?: Date): Promise<{ status: 'ok'; stats: DesignPhotoStats } | { status: 'error' }>`.

- [ ] **Step 1: Write the failing tests**

`summarizeDesignPhotos`: rows A drawing 10:00, A drawing 11:00, A ok 12:00, B furniture 10:00, B ok 09:00 (before), C failed with notAList null, D ok alone → `{ drawings: 2, furniture: 1, numbers: 2, laterPlan: 1 }`.
`getDesignPhotoStats`: table `whatsapp_photo_reads`, `in('status', ['failed','ok'])`, `gte('created_at', now − 30 days ISO)`, the select string contains `notAList:summary->details->>notAList` and never `pieces|sheet`; table error → `{ status: 'error' }`.

- [ ] **Step 2: Run** `node --test tests/admin-whatsapp-failed-reads.test.js` — Expected: FAIL (`summarizeDesignPhotos is not a function`).
- [ ] **Step 3: Implement** both functions in `whatsapp-reads.ts`; add the block at the top of the page (one line of numbers, `Notice tone="error"` on error).
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat(admin): compter les dessins et photos de meuble reçus sur WhatsApp`.

### Task 2: Checklist reply

**Files:**
- Modify: `src/lib/whatsapp/copy.ts` (`PHOTO_COPY.notAList`)
- Test: `tests/whatsapp-photo.test.js` (test « the not-a-list texts … »)

- [ ] **Step 1: Update the test**: example `72x56x2` instead of `60x40x2`; both langs mention the sides, top/bottom, shelves (ar `الجناب`, `الفوق والتحت`, `الرفوف`; fr `côtés`, `dessus`, `étagères`); fr matches `c'est vous`, ar matches `عندك نتا`; neither matches `feuille|ورقة|سكان`; `looksLikeMeasurements('72x56x2')` (src/lib/whatsapp/router.ts) is true, so the example typed back goes to the typed-list read.
- [ ] **Step 2: Run** `node --test tests/whatsapp-photo.test.js` — Expected: FAIL on the copy assertions.
- [ ] **Step 3: Replace** the four texts with the spec's exact copy.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `copy(whatsapp): dessin du meuble → checklist des pièces d'un caisson`.

### Finish

`npm run test:node` (compare with the 10 CRLF failures of main), `npx tsc --noEmit`, `git diff --stat` for line endings, push, PR.
