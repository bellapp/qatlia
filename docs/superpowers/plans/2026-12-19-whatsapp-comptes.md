# Comptes WhatsApp (PR 1 : comptes, crédits, projets) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every number that sends a sheet gets a real QatliA account (20 رصيد), each plan the bot sends uses its credits, each sheet becomes a project in the account, and the balance is shown under every plan.

**Architecture:** Migration 032 adds `whatsapp_accounts (wa_id → user_id)`, `user_id`/`project_id` on the reads, drops the « one read per number » index, and two SQL functions (idempotent charge, existing-user lookup). The webhook turns « account mode » on only when that table exists (`accountsEnabled`), and passes `accounts: true` to the four read entry points. `reservePhotoRead` then ensures the account and checks the balance instead of the free-read rules; `planAndAnswer` charges, saves the project and adds the balance line. Without the migration nothing changes.

**Tech Stack:** Next.js route handlers, Supabase JS (service role), Postgres SQL, `node --test` with `loadTsModule` / `stubModule` / `createFakeSupabase`.

**Spec:** `docs/superpowers/specs/2026-12-19-whatsapp-comptes-design.md` (PR 2, the payment in the bot, is a separate plan after this one is merged).

## Global Constraints

- Production is live: the code must behave exactly as today while migration 032 is not applied (owner applies it by hand after the merge).
- One balance only: `profiles.credits`; every debit goes through `credit_transactions`.
- 1 photo read = 1 crédit, always. Typed lists (and a drawing's confirmed list): `cover_plan_list` (1 crédit for 5 lists).
- A crédit is taken only when a plan is sent; never twice for one read (`stripe_payment_id = 'whatsapp:' || read_id`).
- Same sheet as the number's latest valid read (same pieces, order ignored): its plan is sent again, no crédit, no new project.
- Panel re-plan: free, the read's project is updated.
- Words: « رصيد » (never « كريدي »), « الموقع » for the site, one action per message.
- Balance line: ar `💳 بقا ليك N رصيد.` / fr `💳 Il vous reste N crédits.`; on the first plan of a new account, before it: ar `🎁 درنا ليك حساب فيه 20 رصيد مجانا.` / fr `🎁 Votre compte QatliA est créé, avec 20 crédits offerts.`
- Zero balance (PR 1 only, PR 2 replaces it): ar `سالا الرصيد ديالك 🙏 باش تزيد الرصيد، كتب للمستشار ديالنا:\n👉 <SUPPORT_URL>` / fr `Votre solde est épuisé 🙏 Pour recharger vos crédits, écrivez à notre conseiller :\n👉 <SUPPORT_URL>`.
- Account mode drops: free read once per number (`already`), follow-up merge (2 h), urgent sheet, « others waiting ». Daily cap and failure cap stay.
- Tests: `npm run test:node`; compare failures with main by name (CRLF baseline ≈ 10).

## Review Focus

1. Two photos of the same number at once: both read and charged once each; the second never gets « already read ».
2. Webhook redelivered / read again (`photo-retry`): a read is charged once (charge key = read id).
3. A number already signed up on the site via `/w/<code>`: its existing account is reused, no second 20 رصيد.
4. An account deleted by the admin: the link row goes with it (cascade) and a new account is created at the next sheet.
5. A project created by the bot opens from the history page (options_json shape = the atelier's draft project + `sheet`).

Pinned by the advisor's review (19/12), each with its test in the owning task:
- `accountsEnabled` fails closed only on a missing table: once 032 is applied (index dropped) a transient error must never bring back the preview rules (Task 2).
- The charge comes before the plan is sent, on the still-`reading` row: an album of 5 photos at balance 1 gets 1 plan and 4 « solde épuisé » (Task 5).
- « Same sheet » is a failed read marked `details.sameSheet`, excluded from the failure cap and from `latestDrawingProposal` (Tasks 3, 5).
- A read again (`retry`) refused for credit says `noCredits`, never « type your pieces » (Task 6).
- The assistant's FAITS lines on « once per number », « the site only after a read » and « sign up for the PDF » have account-mode variants (Task 7).

---

### Task 1: Migration 032

**Files:**
- Create: `supabase/migrations/032_whatsapp_accounts.sql`
- Test: `tests/whatsapp-accounts-sql.test.js`

**Produces:** table `public.whatsapp_accounts(wa_id TEXT PK → whatsapp_contacts ON DELETE CASCADE, user_id UUID UNIQUE NOT NULL → auth.users ON DELETE CASCADE, created_at)`; columns `whatsapp_photo_reads.user_id UUID` (→ auth.users ON DELETE SET NULL) and `project_id UUID` (→ projects ON DELETE SET NULL); `DROP INDEX IF EXISTS whatsapp_photo_reads_one_per_number`; functions
- `whatsapp_charge_read(p_user_id UUID, p_read_id UUID) RETURNS JSONB`: under the profile lock; already charged → `{success:true, charged:0, balance}`; balance < 1 → `{success:false, error:'INSUFFICIENT_CREDITS', balance}`; else −1, ledger row (`type 'usage'`, `amount -1`, `description 'Fiche lue sur WhatsApp'`, `reason 'whatsapp'`, `stripe_payment_id 'whatsapp:'||read_id`) → `{success:true, charged:1, balance}`.
- `whatsapp_existing_user(p_wa_id TEXT) RETURNS UUID`: the user whose email is `<wa_id>@whatsapp.qatlia.ma`, else the newest user whose `raw_user_meta_data->>'whatsapp_code'` is a code of this number's reads.
- RLS on, no policy, client grants revoked, service_role only.

- [ ] Step 1: text test (`sql-inspect`): table, columns, index dropped, grants, both functions SECURITY DEFINER with `search_path`.
- [ ] Step 2: run it, FAIL (file missing).
- [ ] Step 3: write the migration.
- [ ] Step 4: run it, PASS; then execute on PGlite (scratchpad, stub auth.users/profiles/credit_transactions/projects/whatsapp_contacts/019) : charge twice → one debit; balance 0 → INSUFFICIENT; lookup by email and by code.
- [ ] Step 5: commit.

### Task 2: `src/lib/whatsapp/account.ts`

**Files:** Create `src/lib/whatsapp/account.ts`; Test `tests/whatsapp-account.test.js`.

**Produces:**
- `accountsEnabled(db): Promise<boolean>` — `whatsapp_accounts` readable; missing table / any error → false; cached 60 s per process (`resetAccountsCache()` for tests).
- `interface WhatsappAccount { userId: string; created: boolean }`
- `accountEmail(waId): string` → `${digits}@whatsapp.qatlia.ma`.
- `ensureWhatsappAccount(db, waId, profileName: string | null): Promise<WhatsappAccount>` — link row → existing user (`whatsapp_existing_user`) → `auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name, whatsapp_number, signup_source:'whatsapp', signup_medium:'bot_account', signup_country } })` (`signup_country` 'MA' for 212…, else null); a create refused because the email exists → the lookup again. Then `upsert` the link (`onConflict: 'wa_id', ignoreDuplicates`) and read it back: the row in the table wins. Throws on failure.
- `linkedAccount(db, waId): Promise<string | null>` (no creation) and `accountBalance(db, userId): Promise<number>`.

- [ ] Steps: tests (link found → no create; none → existing user reused, `created:false`; none → created with the metadata, `created:true`; create says exists → lookup; accountsEnabled false on 42P01), FAIL, implement, PASS, commit.

### Task 3: reservation in account mode

**Files:** Modify `src/lib/whatsapp/photo-store.ts`; Test `tests/whatsapp-photo-store.test.js`.

**Consumes:** `ensureWhatsappAccount`, `accountBalance`, `typed_list_allowances.lists_left`.
**Produces:** `ReserveOptions.account?: { profileName: string | null }`; `Reservation` gains `{ status: 'no_credits' }` and `reserved` gains `account?: WhatsappAccount`. With `account`: never `already`/`busy`; account error → `unavailable`; balance < 1 (typed: and `lists_left` = 0) → `no_credits`; failures and daily cap as before; insert carries `user_id`. `PlannedRead` gains `summary: PhotoSummary`.

- [ ] Steps: tests (served number reserved again; running read not busy; balance 0 → no_credits, no insert; typed with lists_left → reserved; insert has user_id; account error → unavailable), FAIL, implement, PASS, commit.

### Task 4: projects — `src/lib/whatsapp/project.ts`

**Produces:**
- `projectName(now: Date): string` → `WhatsApp dd/mm HH:MM` (Africa/Casablanca).
- `projectOptions(pieces, sheet, code): Record<string, unknown>` — `photoDraftToAtelierDraft(...).project` without `photoPreview`, plus `sheet`, `result` (`previewPlanFor`), `source:'whatsapp'`, `whatsappCode`.
- `createWhatsappProject(db, { userId, readId, pieces, sheet, code, now }): Promise<string | null>` — `projects` row (material 'mdf', sheet size, kerf 0.3, status 'optimized'), `pieces` rows, `project_id` on the read; any error → null, logged.
- `updateWhatsappProjectPanel(db, readId, { pieces, sheet, code }): Promise<void>` — the read's project gets the new panel and result; never throws.

- [ ] Steps: tests on the rows written and the name, FAIL, implement, PASS, commit.

### Task 5: `planAndAnswer` in account mode

**Files:** Modify `src/lib/whatsapp/plan-answer.ts`, `src/lib/whatsapp/copy.ts` (ACCOUNT_COPY); Test `tests/whatsapp-plan-account.test.js`.

**Consumes:** Tasks 2–4. **Produces:** input `account?: WhatsappAccount` and `waId?: string`. With account: same pieces as `plannedPhotoRead` → read failed `'same sheet'`, old plan sent with the balance line, no charge; else complete → charge (photo: `whatsapp_charge_read`; typed: `cover_plan_list` with `pieceKeys`) → balance → plan with lines → project (after the send). Big list (not planned): no charge, no project. Charge refused: plan still sent, logged. `ACCOUNT_COPY.balance(lang, n)`, `ACCOUNT_COPY.created[lang]`, `ACCOUNT_COPY.noCredits[lang]`, `withAccountLines(messages, lines)`.

- [ ] Steps: tests (charged once, balance line in text/caption/card, created line, same sheet → no rpc, typed → cover_plan_list, failure → no charge), FAIL, implement, PASS, commit.

### Task 6: entry points

**Files:** Modify `photo.ts`, `typed-list.ts`, `drawing-answer.ts`, `typed-furniture.ts`; Tests in their test files.

With `accounts: true` (input): reservation with `{ account: { profileName } }`; `no_credits` → `ACCOUNT_COPY.noCredits` sent, `'handled'`; the `latestPhotoRead` guards and the follow-up / urgent paths are skipped; `account` passed to `planAndAnswer`.

- [ ] Steps: one test per entry point (a served number gets a new plan; no_credits text), FAIL, implement, PASS, commit.

### Task 7: webhook, retry, panel change, assistant

**Files:** Modify `src/app/api/whatsapp/webhook/route.ts`, `src/app/api/whatsapp/photo-retry/route.ts`, `src/lib/whatsapp/panel-change.ts`, `src/lib/whatsapp/assistant.ts`; Tests `whatsapp-webhook-route`, `whatsapp-panel-change`, `whatsapp-assistant`.

- Webhook: `accounts = await accountsEnabled(db)` once per inbound; passed to the four entry points; `readRefusedPhoto` off; `photoReadFor` without followUp/urgent, with `account: { balance }` (`linkedAccount` + `accountBalance`, lookup errors leave it out).
- Retry route: the same flag.
- Panel change: after a re-plan, `updateWhatsappProjectPanel`.
- Assistant: `PhotoReadNote.account?: { balance }` and `accountNote` in place of « the bot will not plan another sheet here »: more sheets go here, the balance, at 0 → the advisor (handoff true); never announce a cost unasked.

- [ ] Steps: tests, FAIL, implement, PASS, full suite vs main, commit.
