# Google ↔ WhatsApp account linking (PR B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One person = one account: a bot account can add Google, a Google account can link one or more WhatsApp numbers (« ربط CODE » + ✅ in WhatsApp), and when the number already has a bot account the two are merged into the Google account (owner's option C).

**Architecture:** Migration 033 lets an account hold several numbers, adds one-time link codes and a `confirmed` flag on number links, and one SECURITY DEFINER function `whatsapp_link_number` that links or merges in a single transaction. The site creates codes (`/api/account/whatsapp`), the bot validates « ربط CODE », asks ✅ / ❌ with the masked email, and calls the function on ✅. `/account` shows the login methods (numbers, Google) with « Relier mon WhatsApp », « Ajouter Google » (`linkIdentity`) and « Retirer ».

**Tech Stack:** Next.js 14, Supabase (Postgres functions, `auth.linkIdentity`), WhatsApp via `src/lib/whatsapp/deliver.ts`, node:test, PGlite for the SQL.

**Spec:** `docs/superpowers/specs/2026-12-19-whatsapp-connexion-design.md` §3 (and the owner's decisions recorded there: several numbers per account, option C, merged bot account kept and blocked, merge refused when B has its own Google).

## Global Constraints

- Production is live: PR only, full suite compared with main (12 CRLF failures), `tsc` clean except posthog-js / marked / read-excel-file. Migration 033 is applied by hand; before it is applied, the site hides the linking block and the bot ignores « ربط » (missing table → off), exactly as today.
- Files changed with Edit/Write; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; LF checked.
- Bot copy: darija in Arabic letters, « رصيد », never « دابا », « سكانيها », « توبتيميزي », « البوت », « PDF »; one action per message; never a credit cost. Reply-button titles ≤ 20 characters.
- Credits on a merge (option C, owner 19/12): G receives `LEAST(B.credits, bought(B))`, `bought(B) = GREATEST(0, SUM(amount) of B's credit_transactions WHERE (type = 'purchase' AND COALESCE(reason,'') <> 'refund') OR type = 'adjustment')`. The rest of B's balance (the gift) is lost; B ends at 0.
- A login link (PR A, `login-link.ts`) may now also open a Google account G **only through a confirmed link** (`whatsapp_accounts.confirmed = true`); the guard « email = this number's technical email » stays for unconfirmed rows (accounts found through a /w/ code).

## Review Focus

1. Someone sends « ربط CODE » from a number that is not theirs to link (a code seen on a screen): the ✅ must come from that number and the message must show which account (masked email) — Task 3 test « the code alone links nothing ».
2. A merge that fails halfway (a unique key in a one-row table, a missing table): nothing moved, nothing lost — Task 1 PGlite run « merge into an account that already has its one-row rows ».
3. B has its own Google login or a real email (an account opened on the site): refused, both untouched — Task 1 test.
4. An expired or used code, or ✅ tapped twice: no second merge, a short text — Tasks 1 and 3.
5. The last way to log in removed (a bot-only account removing its only number): refused — Task 4 test.

---

### Task 1: migration 033 — several numbers, link codes, link-or-merge

**Files:**
- Create: `supabase/migrations/033_whatsapp_link.sql`
- Test: `tests/whatsapp-link-sql.test.js` (static checks on the file, like `tests/whatsapp-accounts-sql.test.js`) and a PGlite run script in the session scratchpad (not committed), as for 032.

**Interfaces:**
- Produces:
  - `whatsapp_accounts`: constraint `whatsapp_accounts_user_id_key` dropped; column `confirmed BOOLEAN NOT NULL DEFAULT false`.
  - Table `whatsapp_link_codes(code TEXT PRIMARY KEY, user_id UUID NOT NULL → auth.users ON DELETE CASCADE, wa_id TEXT NULL, expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`; RLS on, no policy, REVOKE from PUBLIC/anon/authenticated, GRANT ALL to service_role.
  - `whatsapp_link_number(p_wa_id TEXT, p_code TEXT) RETURNS JSONB`, SECURITY DEFINER, `SET search_path = public, pg_temp`, EXECUTE for service_role only. Under `SELECT … FOR UPDATE` of the code row:
    - code missing, used, expired, or `wa_id` ≠ `p_wa_id` → `{ ok: false, error: 'CODE_INVALID' }`
    - G = code.user_id; B = `whatsapp_accounts.user_id` of `p_wa_id`
    - no B → insert `(p_wa_id, G, confirmed true)` → `{ ok: true, result: 'linked' }`
    - B = G → set confirmed → `{ ok: true, result: 'already' }`
    - B's email not like `'%@whatsapp.qatlia.ma'`, or B has an identity whose provider ≠ 'email' → `{ ok: false, error: 'OTHER_ACCOUNT' }`, nothing changed
    - else merge B into G: every row of `projects, credit_transactions, image_extractions, manual_payments (user_id), panel_presets, scan_groups, plan_lists, whatsapp_photo_reads, referral_rewards (user_id)` moves to G; `edge_band_prices` rows of B whose `edge_id` G lacks move, the others are deleted; one-row tables (`profiles`, `typed_list_allowances`, `ateliers`, `referral_codes`, `admin_client_notes`, `referrals` as referee) keep G's row (B's stays on B); `referrals.referrer_id` B → G; G.credits += `LEAST(B.credits, bought(B))` with a `credit_transactions` row `(type 'adjustment', reason 'whatsapp_merge', description 'Crédits repris du compte WhatsApp', key 'merge:' || B)` when > 0; B.credits = 0; all `whatsapp_accounts` of B → G with confirmed true; B: `raw_user_meta_data || {merged_into: G}`, `banned_until = 'infinity'`, its `auth.sessions` deleted → `{ ok: true, result: 'merged', projects: n, credits: moved }`
    - always: code `used_at = now()` on success.

- [ ] **Step 1: Write the failing static test** `tests/whatsapp-link-sql.test.js`: the file exists; drops `whatsapp_accounts_user_id_key`; adds `confirmed`; creates `whatsapp_link_codes` with RLS and service_role grant; `whatsapp_link_number` is SECURITY DEFINER with `SET search_path`, revoked from PUBLIC/anon/authenticated; mentions each moved table name above; uses `FOR UPDATE`; returns the five results/errors by name.
- [ ] **Step 2: Run, expect FAIL** — `node --test tests/whatsapp-link-sql.test.js`.
- [ ] **Step 3: Write the migration.**
- [ ] **Step 4: Run, expect PASS**, then the PGlite run (stub `auth.users`, `auth.identities`, `auth.sessions`, the moved tables with their real keys, 032 applied first): linked / already / CODE_INVALID (expired, used, other wa_id) / OTHER_ACCOUNT (real email; google identity) / merged (projects moved, credits = LEAST(balance, bought) with a refund and an admin adjustment in B's history, B at 0 and banned, sessions gone, B's two numbers on G); a merge where G already has `ateliers`/`typed_list_allowances`/`referral_codes` rows succeeds; running the function twice with the same code returns CODE_INVALID the second time.
- [ ] **Step 5: Commit** — `feat(whatsapp): migration 033 — plusieurs numéros, codes de liaison, réunion des comptes`.

### Task 2: link codes and the bot's side of « ربط »

**Files:**
- Create: `src/lib/whatsapp/link-account.ts`
- Modify: `src/lib/whatsapp/copy.ts` (`LINK_COPY`, button ids `link_yes`, `link_no` in `MenuButton['id']`)
- Test: `tests/whatsapp-link-account.test.js`

**Interfaces:**
- Produces:
  - `LINK_CODE_TTL_MS = 15 * 60 * 1000`; `LINK_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'` (no 0/O/1/I/L); codes are 6 characters.
  - `newLinkCode(random?: () => number): string`
  - `createLinkCode(db, userId: string, now: Date): Promise<string>` — inserts a row (retries on a duplicate key, 3 tries).
  - `parseLinkRequest(text: string | null): string | null` — `ربط ABC234`, `ربط abc234`, `link ABC234`, `lier ABC234`, extra spaces → the code uppercased; anything else null.
  - `maskEmail(email: string): string` — `bellout@gmail.com` → `b•••@gmail.com`; a technical bot email `212676181530@whatsapp.qatlia.ma` → the masked number `+212 6•• ••• 530`.
  - `askLinkConfirmation(input: { db; waId; code; lang; now; deliverChoice: (text, buttons) => Promise<boolean>; deliver }): Promise<'asked' | 'invalid'>` — code row valid (unused, not expired, `wa_id` null or this number): sets `wa_id = waId`, asks `LINK_COPY.confirm(lang, maskedEmail)` or, when the number has a bot account with projects, `LINK_COPY.confirmMerge(lang, maskedEmail, projectCount)`, with buttons `[{id:'link_yes', title: '✅ واخا'|'✅ Oui'}, {id:'link_no', title:'❌ لا'|'❌ Non'}]`; invalid → `LINK_COPY.invalid`.
  - `answerLinkConfirmation(input: { db; waId; yes: boolean; lang; now; deliver }): Promise<'linked' | 'merged' | 'already' | 'refused' | 'invalid' | 'cancelled'>` — finds this number's pending code (`wa_id = waId`, unused, not expired, newest); no → `'invalid'` + `LINK_COPY.invalid`; ❌ → clears `wa_id`, `LINK_COPY.cancelled`; ✅ → rpc `whatsapp_link_number` and the matching text (`linked`, `merged`, `already`, `otherAccount` with the advisor, `invalid`).
- Copy (exact):
  - `confirm.ar`: `🔗 غادي نربط هاد الرقم مع الحساب ${masked}. واخا؟` / `confirm.fr`: `🔗 Je relie ce numéro au compte ${masked}. D’accord ?`
  - `confirmMerge.ar`: `🔗 هاد الرقم عندو حساب فيه ${n} مشروع. غادي نجمعهم فالحساب ${masked}. واخا؟` / fr: `🔗 Ce numéro a déjà un compte avec ${n} projet(s). Je les réunis dans le compte ${masked}. D’accord ?`
  - `linked.ar`: `✅ تربط الرقم مع الحساب ديالك.` / fr: `✅ Ce numéro est relié à votre compte.`
  - `merged.ar`: `✅ تجمعو الحسابات. لقيتي المشاريع ديالك فالحساب ديالك.` / fr: `✅ Comptes réunis : vos projets sont dans votre compte.`
  - `already.ar`: `هاد الرقم مربوط ديجا مع هاد الحساب 👍` / fr: `Ce numéro est déjà relié à ce compte 👍`
  - `invalid.ar`: `هاد الكود ما بقاش صالح. طلب واحد جديد من الحساب ديالك فالموقع.` / fr: `Ce code n’est plus valable. Demandez-en un nouveau depuis votre compte sur le site.`
  - `cancelled.ar`: `واخا، ما ربطت والو.` / fr: `D’accord, rien n’a été relié.`
  - `otherAccount.ar`: `هاد الرقم مربوط بحساب آخر. كتب للمستشار ديالنا باش نعاونوك:\n👉 ${SUPPORT_URL}` / fr: `Ce numéro est relié à un autre compte. Écrivez à notre conseiller pour qu’il vous aide :\n👉 ${SUPPORT_URL}`

- [ ] **Step 1: Write the failing tests** (fake Supabase): codes use only the alphabet and are 6 long; `parseLinkRequest` table above; `maskEmail` cases; `createLinkCode` inserts `{ code, user_id, expires_at = now + 15 min }`; `askLinkConfirmation` sets `wa_id`, sends the two buttons with the masked email, and the merge wording when the number's account has projects; an expired / used / other-number code → `invalid` text, no buttons; `answerLinkConfirmation` ✅ → rpc args `{ p_wa_id, p_code }` and each rpc result mapped to its text; ❌ → `wa_id` cleared, nothing linked; no pending code → `invalid`. « the code alone links nothing »: `askLinkConfirmation` never calls the rpc.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(whatsapp): codes de liaison et confirmation ✅ dans WhatsApp`.

### Task 3: webhook and the login link of a linked number

**Files:**
- Modify: `src/app/api/whatsapp/webhook/route.ts`, `src/lib/whatsapp/login-link.ts`, `src/lib/whatsapp/account.ts`
- Test: `tests/whatsapp-webhook-route.test.js`, `tests/whatsapp-login-link.test.js`, `tests/whatsapp-account.test.js`

**Interfaces:**
- Consumes: Task 2 exports.
- Produces: `linkedAccountRow(db, waId): Promise<{ userId: string; confirmed: boolean } | null>` in `account.ts` (`confirmed` false when the column is missing). `sendLoginLink` makes a link when the email is this number's technical email **or** the row is confirmed.

Webhook, account mode only, right after the login check: a text with `parseLinkRequest` → `askLinkConfirmation` (deliverChoice with kind `'link_confirm'`); a tap `link_yes` / `link_no` → `answerLinkConfirmation`. Both return early (no assistant). During a human handoff they still run (they are explicit acts). Add `'link_confirm'` to `DeliverKind`.

- [ ] **Step 1: Write the failing tests**: webhook — « ربط ABC234 » → `askLinkConfirmation` called with the code, no assistant; tap `link_yes` → `answerLinkConfirmation({ yes: true })`; accounts off → neither (old path). login-link — a confirmed row to a Gmail account gets a link (`generateLink` with that email); an unconfirmed one still gets `siteAccount`. account — `linkedAccountRow` returns `confirmed`, and `false` when the select of `confirmed` fails with 42703.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** (stub `@/lib/whatsapp/link-account` in the webhook test).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `feat(whatsapp): « ربط CODE » et ✅ dans le webhook ; lien de connexion d'un numéro relié`.

### Task 4: the site — `/account` « Connexion » block and its API

**Files:**
- Create: `src/app/api/account/whatsapp/route.ts` (GET list, POST new code, DELETE a number), `src/lib/account-logins.ts` (pure rules)
- Modify: `src/app/(site)/account/page.tsx`, `src/i18n/messages/{fr,en,ar}.ts` (`accountPage.logins.*`)
- Test: `tests/account-logins.test.js`, `tests/account-whatsapp-route.test.js`

**Interfaces:**
- Produces:
  - `canRemoveNumber(input: { numbers: number; hasGoogle: boolean; hasRealEmail: boolean }): boolean` — false only when it is the last number and there is neither Google nor a real email.
  - `isBotEmail(email: string | null): boolean` (`@whatsapp.qatlia.ma`).
  - `GET /api/account/whatsapp` → `{ enabled: boolean, numbers: [{ waId, masked }] }` (enabled false when migration 033 is missing); `POST` → `{ code, href: wa.me/<BOT_WHATSAPP>?text=ربط <code> }`; `DELETE { waId }` → removes the row of this user only, 409 `LAST_LOGIN` when `canRemoveNumber` is false. 401 without a session.
  - `/account`: a « Connexion » section — the numbers (masked) with « Retirer »; « Relier mon WhatsApp » (POST then open `href`); « Ajouter Google » when `user.identities` has no `google` (`supabase.auth.linkIdentity({ provider: 'google', options: { redirectTo: origin + '/auth/callback?redirect=/account' } })`; error `identity_already_exists` → the text « Ce compte Google a déjà un compte QatliA. Connectez-vous avec Google, puis reliez votre WhatsApp depuis votre compte. »); a bot email is shown as « WhatsApp » + masked number instead of the technical address. Hidden when `enabled` is false.

- [ ] **Step 1: Write the failing tests**: `canRemoveNumber` table; route — 401 without user; GET lists only this user's rows, masked; POST inserts a code for this user and returns the wa.me href with `ربط`; DELETE of another user's number → 404, of the last bot-only login → 409, otherwise deletes; GET with 42P01 on `whatsapp_link_codes`/`confirmed` → `{ enabled: false }`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**, with the i18n keys in fr/en/ar (ar-ma falls back).
- [ ] **Step 4: Run, expect PASS**, then `npm run test:node` vs main and `npx tsc --noEmit -p .`.
- [ ] **Step 5: Commit** — `feat(account): relier WhatsApp et Google depuis le compte`.
