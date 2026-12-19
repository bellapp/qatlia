# WhatsApp login link (PR A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A number with a WhatsApp account taps a button (under its plan, in the menu, or asks in its own words) and gets a one-time link that opens its QatliA account on the site and in the app, without Gmail or a password.

**Architecture:** The bot asks Supabase for a magic-link token (`auth.admin.generateLink`, no email sent) for the account linked to the number, and sends it as a WhatsApp « cta_url » button (the address never shows, no preview). The link opens `/auth/whatsapp`, a page with one button; the tap POSTs the token to `/auth/whatsapp/confirm`, which calls `verifyOtp({ type: 'email', token_hash })` and redirects to `/history`. Active only in account mode (migration 032, `accountsEnabled`).

**Tech Stack:** Next.js 14 App Router, Supabase JS (`@supabase/ssr` server client in `src/lib/supabase/server.ts`), WhatsApp Cloud API / YCloud via `src/lib/whatsapp/send.ts`, node:test.

**Spec:** `docs/superpowers/specs/2026-12-19-whatsapp-connexion-design.md` (§1, §2, §4; §3 linking is PR B).

## Global Constraints

- Production is live: PR only; full suite `npm run test:node` compared with main (main has 12 known CRLF failures); `npx tsc --noEmit -p .` clean except posthog-js / marked / read-excel-file missing from the local node_modules.
- Commands from the worktree `D:/01-Projects/21-qatlia/qatlia/.claude/worktrees/waconnexion`; files changed with Edit/Write only; `git diff --cached --stat` and line endings (LF) checked before each commit; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- The login token never appears in logs, in `whatsapp_messages.body`, in PostHog, or in a redirect target.
- Bot copy: darija in Arabic letters, « رصيد », never « دابا », « سكانيها », « توبتيميزي », « البوت », « PDF »; one action per message; never a credit cost.
- WhatsApp limits: reply-button title ≤ 20 characters; cta_url `display_text` ≤ 20 characters; 3 reply buttons at most.
- Outside account mode (`accounts === false`), nothing changes: no button, no keyword, no menu swap.

## Review Focus

1. A link preview or a phone's security scan opens `/auth/whatsapp?t=…` before the artisan: the token must still work (GET never verifies) — Task 3 test « opening the page verifies nothing ».
2. The token leaks: in the stored message body, a console line, PostHog, or the confirm redirect — Task 2 test « the stored body has no token », Task 3 tests « /auth/whatsapp is silent for PostHog » and « the confirm route redirects only to /history or the expired page ».
3. A fourth request within the hour (taps repeated): no new token, the short « just above » text — Task 2 test.
4. Supabase cannot make the link (admin API error, user without email): the person gets the short failure text, the webhook goes on — Task 2 test.
5. A tap on « 🔑 » from a number while account mode is off (032 removed, table error): handled as before, no link — Task 5 test.

---

### Task 1: copy and the link button message

**Files:**
- Modify: `src/lib/whatsapp/copy.ts` (new `LOGIN_COPY`, `LOGIN_BUTTON_ID`, `loginOfferButton`, `accountMenu`)
- Modify: `src/lib/whatsapp/send.ts` (new message shape and `sendLinkButton`)
- Test: `tests/whatsapp-login-copy.test.js` (new), `tests/whatsapp-send-link.test.js` (new; a fake `fetchImpl` recording the request body)

**Interfaces:**
- Produces:
  - `LOGIN_BUTTON_ID = 'login'`
  - `LOGIN_COPY: { offer: Record<Lang,string>; link: Record<Lang,string>; linkButton: Record<Lang,string>; tooMany: Record<Lang,string>; failed: Record<Lang,string> }`
  - `loginOfferButton(lang: Lang): MenuButton` → `{ id: 'login', title: '🔑 افتح الحساب ديالي' | '🔑 Ouvrir mon compte' }`
  - `accountMenu(buttons: readonly MenuButton[]): MenuButton[]` → the button with id `'1'` replaced by `{ id: 'login', title: '🔑 Compte · حسابي' }`, the others unchanged.
  - `sendLinkButton(config, to, body: string, link: { text: string; url: string }, fetchImpl?): Promise<string | null>` — interactive `cta_url` without header: `{ type: 'interactive', interactive: { type: 'cta_url', body: { text: body }, action: { name: 'cta_url', parameters: { display_text: link.text, url: link.url } } } }`, same for Meta and YCloud.

- [ ] **Step 1: Write the failing tests**

`tests/whatsapp-login-copy.test.js`:
- `the login copy, word for word` — asserts exact strings:
  - `offer.ar = '📂 باش تشوف المشاريع ديالك وتطبع المخطط:'`, `offer.fr = '📂 Pour voir vos projets et imprimer le plan :'`
  - `link.ar = '🔑 هاد الرابط كيدخلك للحساب ديالك. ما تعطيه لحتى واحد.'`, `link.fr = '🔑 Ce lien vous connecte à votre compte. Ne le partagez avec personne.'`
  - `linkButton.ar = 'افتح الحساب'`, `linkButton.fr = 'Ouvrir mon compte'`
  - `tooMany.ar = 'صيفطت ليك الرابط قبل شوية، شوف الميساج اللي فوق 👆'`, `tooMany.fr = 'Je viens de vous envoyer le lien, juste au-dessus 👆'`
  - `failed.ar = 'ما قدرتش نوجد ليك الرابط فهاد الوقت 🙏 عاود من بعد شوية.'`, `failed.fr = 'Je n’ai pas pu préparer votre lien 🙏 Réessayez dans un moment.'`
- `button titles fit WhatsApp` — every `loginOfferButton(lang).title`, `accountMenu(MENU_BUTTONS)` title and `LOGIN_COPY.linkButton[lang]` has `[...s].length <= 20`.
- `no forbidden word` — none of the LOGIN_COPY strings matches `/دابا|سكاني|توبتيميزي|البوت|PDF/`.
- `accountMenu swaps Démo for the account` — `accountMenu(MENU_BUTTONS).map(b => b.id)` deep-equals `['login', '2', '3']`; `MENU_BUTTONS` itself unchanged.

`tests/whatsapp-send-link.test.js`: `a link button: cta_url without header, the address only in the button` — with a fake fetch, for the Meta and the YCloud config, `sendLinkButton(config, to, 'body', { text: 'Ouvrir mon compte', url: 'https://qatlia.ma/auth/whatsapp?t=abc' })` posts `interactive.type === 'cta_url'`, no `header`, `action.parameters` deep-equals `{ display_text: 'Ouvrir mon compte', url: 'https://qatlia.ma/auth/whatsapp?t=abc' }`, `body.text === 'body'`; returns the message id.

- [ ] **Step 2: Run, expect FAIL** — `node --test tests/whatsapp-login-copy.test.js tests/whatsapp-send-link.test.js` → fails (exports missing).
- [ ] **Step 3: Implement** the exports above in `copy.ts` and the `{ body, link }` message shape plus `sendLinkButton` in `send.ts`.
- [ ] **Step 4: Run, expect PASS** — same command.
- [ ] **Step 5: Commit** — `feat(whatsapp): textes et message-bouton du lien de connexion`.

### Task 2: making and sending the login link

**Files:**
- Create: `src/lib/whatsapp/login-link.ts`
- Modify: `tests/helpers/fake-supabase.js` (add `auth.admin.generateLink`: records `{ name: 'auth.generateLink', args }` in `rpcCalls`; returns `state.generatedLink ?? { properties: { hashed_token: 'hash-1' } }`, or `state.generateLinkError`)
- Test: `tests/whatsapp-login-link.test.js`

**Interfaces:**
- Consumes: Task 1 exports; `ensureWhatsappAccount(db, waId, profileName)` (`src/lib/whatsapp/account.ts`); `countBotMessages`, `recordOutbound`, `SEND_FAILED_KIND` (`src/lib/whatsapp/store.ts`); `sendLinkButton`.
- Produces:
  - `LOGIN_LINK_KIND = 'login_link'`, `LOGIN_LINKS_PER_HOUR = 3`
  - `isLoginRequest(text: string | null): boolean` — true for the button id `'login'` and, after trim, lowercase and dropping trailing punctuation/emoji, for exactly one of `دخول`, `الدخول`, `حسابي`, `login`, `connexion`, `se connecter`.
  - `loginUrl(tokenHash: string, lang: Lang): string` → `https://qatlia.ma/auth/whatsapp?t=<encodeURIComponent(hash)>&l=<ar|fr>`
  - `sendLoginLink(input: { db; config: WhatsAppConfig; waId: string; profileName: string | null; lang: Lang; now: Date }): Promise<'sent' | 'limited' | 'failed'>`

Behaviour of `sendLoginLink`: count `login_link` bot messages of the last hour; `>= 3` → send `LOGIN_COPY.tooMany` as plain text (kind `'fixed'`), return `'limited'`. Else `ensureWhatsappAccount` (creates one with 20 رصيد if none), `db.auth.admin.getUserById(userId)` for the email, `db.auth.admin.generateLink({ type: 'magiclink', email })`, `sendLinkButton(config, waId, LOGIN_COPY.link[lang], { text: LOGIN_COPY.linkButton[lang], url: loginUrl(hash, lang) })`, then `recordOutbound({ kind: 'login_link', body: LOGIN_COPY.link[lang] })` — the body only, never the url. Any error or a missing email/hash → `LOGIN_COPY.failed` as plain text, return `'failed'`; a failed send is recorded as `send_failed` like `deliver`. Logs name the error, never the token or the email.

- [ ] **Step 1: Write the failing tests** (`tests/whatsapp-login-link.test.js`, stub `@/lib/whatsapp/send` to record calls, fake Supabase for the rest):
  - `isLoginRequest: the button and the short words, nothing longer` — true for `'login'`, `'دخول'`, `' الدخول '`, `'Connexion!'`, `'se connecter'`, `'حسابي 🔑'`; false for `null`, `'بغيت ندخل للتطبيق'`, `'connexion internet lente'`, `'1'`.
  - `a link for the account of this number, sent as a button` — linked account `u1` with email `212600000001@whatsapp.qatlia.ma`: returns `'sent'`; `generateLink` called with `{ type: 'magiclink', email: '212600000001@whatsapp.qatlia.ma' }`; one `sendLinkButton` call with body `LOGIN_COPY.link.ar`, button text `LOGIN_COPY.linkButton.ar`, url `https://qatlia.ma/auth/whatsapp?t=hash-1&l=ar`.
  - `the stored body has no token` — the `whatsapp_messages` insert has `kind: 'login_link'`, `body: LOGIN_COPY.link.ar`, and `JSON.stringify(insert)` does not contain `hash-1`; no `console.log`/`console.error` argument contains `hash-1` (mock both).
  - `a number without an account gets one first` — no `whatsapp_accounts` row: `auth.createUser` called (20 رصيد come from the profile default), then the link.
  - `a fourth link within the hour: no new token` — `countBotMessages` sees 3: returns `'limited'`, `generateLink` never called, plain text `LOGIN_COPY.tooMany.fr` sent.
  - `Supabase cannot make the link: the short failure text` — `state.generateLinkError = { message: 'boom' }`: returns `'failed'`, text `LOGIN_COPY.failed.ar` sent, no throw.
- [ ] **Step 2: Run, expect FAIL** — `node --test tests/whatsapp-login-link.test.js`.
- [ ] **Step 3: Implement** `src/lib/whatsapp/login-link.ts` and the fake's `generateLink`.
- [ ] **Step 4: Run, expect PASS**, plus `node --test tests/whatsapp-account.test.js` (fake helper change).
- [ ] **Step 5: Commit** — `feat(whatsapp): lien de connexion à usage unique envoyé par le bot`.

### Task 3: the site — `/auth/whatsapp`, confirm, login button, PostHog

**Files:**
- Create: `src/app/(site)/auth/whatsapp/page.tsx` (server component), `src/app/(site)/auth/whatsapp/confirm/route.ts`
- Modify: `src/lib/analytics.ts` (`SILENT_PREFIXES` gets `'/auth/whatsapp'`), `src/lib/whatsapp/site-contact.ts` (`whatsappLoginLink`), `src/app/(site)/auth/login/page.tsx`, `src/components/AuthModal.tsx`, `src/i18n/messages/{fr,en,ar,ar-ma}.ts` (`auth.whatsapp`)
- Test: `tests/whatsapp-login-page.test.js` (new), `tests/analytics.test.js` (add), `tests/whatsapp-site-contact.test.js` (add)

**Interfaces:**
- Consumes: `createClient` from `@/lib/supabase/server`; `BOT_WHATSAPP`.
- Produces:
  - `whatsappLoginLink(locale: 'fr' | 'en' | 'ar'): string` → `https://wa.me/212726263686?text=` + encoded `connexion` (fr), `login` (en), `دخول` (ar).
  - `POST /auth/whatsapp/confirm` (form fields `t`, `l`): `verifyOtp({ type: 'email', token_hash: t })`; success → 303 to `/history`; error or no `t` → 303 to `/auth/whatsapp?expired=1&l=<l>`. `GET` → 405 (never verifies).
  - Page `/auth/whatsapp?t=…&l=ar|fr[&expired=1]`: without `expired`, one big button in a `<form method="post" action="/auth/whatsapp/confirm">` with hidden `t`, `l`; labels ar « افتح الحساب ديالي », fr « Ouvrir mon compte », title ar « الحساب ديالك فـ QatliA », fr « Votre compte QatliA ». With `expired=1` or no `t`: ar « هاد الرابط سالا. طلب رابط جديد فواتساب. », fr « Ce lien a expiré. Demandez-en un nouveau sur WhatsApp. » and a link to `whatsappLoginLink`. `dir="rtl"` for ar. `export const dynamic = 'force-dynamic'`; `robots: { index: false }`.
  - i18n `auth.whatsapp`: fr « Se connecter avec WhatsApp », en « Continue with WhatsApp », ar « تسجيل الدخول عبر واتساب », ar-ma « دخل بواتساب ».

- [ ] **Step 1: Write the failing tests**
  - `tests/whatsapp-login-page.test.js` (stub `@/lib/supabase/server` with a client whose `auth.verifyOtp` records calls and returns `state.verifyError`):
    - `opening the page verifies nothing` — rendering the page module's default export with `{ searchParams: { t: 'hash-1', l: 'ar' } }` never calls `verifyOtp`; the rendered tree contains a form posting to `/auth/whatsapp/confirm` with hidden `t = 'hash-1'`.
    - `the tap logs in and lands on the projects` — `POST` with form `t=hash-1&l=fr` → `verifyOtp` called with `{ type: 'email', token_hash: 'hash-1' }`, status 303, `location` ends with `/history`.
    - `a used or expired link: the expired page, never another address` — `state.verifyError = { message: 'expired' }` → 303 to `/auth/whatsapp?expired=1&l=fr`; a form with `next=https://evil.example` changes nothing.
    - `GET on confirm never verifies` — status 405, no `verifyOtp` call.
  - `tests/analytics.test.js`: `/auth/whatsapp is silent for PostHog` — `eventAllowed('$pageview', '/auth/whatsapp')` and `eventAllowed('$pageview', '/auth/whatsapp/')` are `false`; `eventAllowed('$pageview', '/auth/login')` stays `true`.
  - site-contact test: `whatsappLoginLink per language` — exact URLs for fr / en / ar.
- [ ] **Step 2: Run, expect FAIL**.
- [ ] **Step 3: Implement** the page, the route, the analytics prefix, `whatsappLoginLink`, the i18n keys, and the WhatsApp button under « Continuer avec Google » on the login page and in `AuthModal` (an `<a href={whatsappLoginLink(locale)}>` styled like the Google button, green WhatsApp mark; shown in every browser, including Facebook/Instagram's own browser where Google is refused).
- [ ] **Step 4: Run, expect PASS** — `node --test tests/whatsapp-login-page.test.js tests/analytics.test.js` and the site-contact test file.
- [ ] **Step 5: Commit** — `feat(auth): page de connexion par lien WhatsApp et bouton « Se connecter avec WhatsApp »`.

### Task 4: the button under each plan

**Files:**
- Modify: `src/lib/whatsapp/plan-answer.ts`, `src/lib/whatsapp/photo.ts`, `src/lib/whatsapp/typed-list.ts`, `src/lib/whatsapp/drawing-answer.ts`
- Test: `tests/whatsapp-plan-account.test.js` (add), `tests/whatsapp-account-entry.test.js` (add)

**Interfaces:**
- Consumes: `LOGIN_COPY.offer`, `loginOfferButton` (Task 1).
- Produces: `planAndAnswer` input `offerLogin?: (text: string, buttons: readonly MenuButton[]) => Promise<boolean>`; `handlePhoto`, `handleTypedList`, `handleDrawingAnswer` inputs get the same optional `offerLogin` and pass it to `planAndAnswer`. The webhook (Task 5) supplies it as `deliver(db, config, waId, text, 'login_offer', buttons)`; add `'login_offer'` to `DeliverKind`.

- [ ] **Step 1: Write the failing tests**
  - plan-account: `an account's plan is followed by the button to open the account` — with `offerLogin` recorded: after the plan card, exactly one call `(LOGIN_COPY.offer.ar, [loginOfferButton('ar')])`.
  - plan-account: `the same sheet again gets the button too` — the same-sheet path also calls `offerLogin` once.
  - plan-account: `no button without an account, after a refused charge, or when offerLogin is absent` — three cases, zero calls, no throw.
  - plan-account: `a button that cannot go out changes nothing` — `offerLogin` rejects: outcome still `'handled'`.
  - account-entry: `the four entry points hand offerLogin to the plan` — photo, typed list, « ✅ » pass the same function through (`state.planCalls[i].offerLogin === fn`).
- [ ] **Step 2: Run, expect FAIL**.
- [ ] **Step 3: Implement** — `planAndAnswer` calls `offerLogin` after `sendPlan` (and after the same-sheet plan), only when `account` is set, in a try/catch.
- [ ] **Step 4: Run, expect PASS** — `node --test tests/whatsapp-plan-account.test.js tests/whatsapp-account-entry.test.js tests/whatsapp-plan*.test.js tests/whatsapp-photo*.test.js tests/whatsapp-typed*.test.js tests/whatsapp-drawing*.test.js`.
- [ ] **Step 5: Commit** — `feat(whatsapp): bouton « ouvrir mon compte » sous chaque plan d'un compte`.

### Task 5: webhook, menu and assistant

**Files:**
- Modify: `src/app/api/whatsapp/webhook/route.ts`, `src/app/api/whatsapp/photo-retry/route.ts`, `src/lib/whatsapp/assistant.ts`
- Test: `tests/whatsapp-webhook-route.test.js` (add; stub `@/lib/whatsapp/login-link`), `tests/whatsapp-photo-retry-route.test.js` (add), `tests/whatsapp-assistant.test.js` (add)

**Interfaces:**
- Consumes: `isLoginRequest`, `sendLoginLink` (Task 2); `accountMenu` (Task 1); `offerLogin` (Task 4); `linkedAccount` (`account.ts`).
- Produces: `AssistantReply` gets `login: boolean` (parsed from the model's JSON `"login": true`, false otherwise); `accountNote` lines updated.

Webhook behaviour, account mode only:
- In `handleInbound`, right after the « ✅ / ✏️ » check: a text event with `isLoginRequest(event.text)` → `sendLoginLink`, greetedAt set if null, return (no settle wait, no assistant).
- In `answerWithAssistant`, after the overtaken checks: `isLoginRequest(input.message)` (a voice note saying « دخول ») → `sendLoginLink`, return. An assistant answer with `login: true` → `sendLoginLink` instead of the reply text (the link message says it all); `handoff` ignored then.
- A decision with a `menu` for a number with a linked account → `accountMenu(decision.menu.buttons)`; the lookup error → the usual menu.
- `offerLogin: (text, buttons) => deliver(db, config, waId, text, 'login_offer', buttons)` passed to `handlePhoto`, `handleTypedList`, `handleDrawingAnswer` (webhook and photo-retry).

Assistant (account mode only, in `accountNote`):
- Add: « Si la personne demande à ouvrir son compte, l'application, ses projets, à se connecter ou à imprimer son plan : mets "login" à true et reply vide "" ; le bot lui envoie le lien. Ne lui fais rien taper. »
- Replace « ne donne pas le lien des crédits du site (son compte WhatsApp n'y est pas encore accessible) » by « ne donne pas le lien des crédits du site ».
- Output format in account mode: `{"reply": "...", "handoff": true|false, "login": true|false}`.
- Outside account mode the prompt is unchanged byte for byte (existing tests compare it).

- [ ] **Step 1: Write the failing tests**
  - webhook: `a tap on « 🔑 » sends the login link at once` — accounts on, text `'login'` → one `sendLoginLink` call `{ waId, lang }`, no assistant call, no settle.
  - webhook: `account mode off: « login » goes on as before` — accounts off → no `sendLoginLink`, the usual path (assistant) runs.
  - webhook: `a voice note saying « دخول » sends the link` — heard text `'دخول'` → `sendLoginLink`, no assistant.
  - webhook: `the assistant recognises the ask in other words` — assistant returns `{ reply: '', handoff: false, login: true }` → `sendLoginLink`, nothing else sent.
  - webhook: `the menu of a number with an account offers the account, not the demo` — linked account, a hello that gets the menu → sent button ids `['login', '2', '3']`; without account `['1', '2', '3']`; lookup error `['1', '2', '3']`.
  - webhook + retry route: `offerLogin goes to the photo flow` — `state.photoCalls[0].offerLogin` is a function; calling it delivers kind `'login_offer'` with the buttons.
  - assistant: `account mode: asked to open the account, the model says login` — the account note contains `"login" à true` and the output-format line with `"login"`; `askAssistant` parses `{"reply":"","handoff":false,"login":true}` (with `allowSilence` false) as `{ reply: '', handoff: false, login: true }`; without account the system prompt equals `buildSystemPrompt(mode)` as before.
- [ ] **Step 2: Run, expect FAIL**.
- [ ] **Step 3: Implement** as described. An empty reply with `login: true` is a valid answer.
- [ ] **Step 4: Run, expect PASS** — the three test files, then `npm run test:node` (compare failures with main) and `npx tsc --noEmit -p .`.
- [ ] **Step 5: Commit** — `feat(whatsapp): le webhook envoie le lien de connexion (bouton, menu, demande)`.
