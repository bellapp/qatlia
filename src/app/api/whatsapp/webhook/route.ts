/**
 * WhatsApp Cloud API webhook.
 *
 * GET answers Meta's verification handshake. POST receives message events:
 * the signature is checked on the raw body, then each event is handled on its
 * own (inbound message -> fixed reply or assistant, echo -> human takes over).
 *
 * Once the signature is valid this route always answers 200, whatever goes
 * wrong: Meta retries on any other status and would flood the endpoint.
 * Nothing sensitive (token, secret, body, message text, phone numbers) is logged.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { checkOpenRouterBalance } from '@/lib/alerts/owner-alert';
import { getSupabaseAdminConfig } from '@/lib/billing/config';
import { getWhatsAppConfig, lateCheckMs, type WhatsAppConfig } from '@/lib/whatsapp/config';
import { verifySignature } from '@/lib/whatsapp/signature';
import { parseWebhook, type EchoEvent, type InboundEvent } from '@/lib/whatsapp/payload';
import {
  COPY,
  PRICING_TRY,
  carriesAdvisorLink,
  inBothLangs,
  isBilingualGreeting,
  LOGIN_BUTTON_ID,
  accountMenu,
  COMMA_COPY,
  isPdfRequest,
  panelNoted,
  pdfTapReadId,
  type Lang,
  type MenuButton,
} from '@/lib/whatsapp/copy';
import { isLoginRequest, sendLoginLink } from '@/lib/whatsapp/login-link';
import { commaHold, commaRemind, handleCommaAnswer, handleCommaVoice } from '@/lib/whatsapp/comma-question';
import { sendPlanPdf } from '@/lib/whatsapp/plan-pdf';
import { answerLinkConfirmation, askLinkConfirmation, parseLinkRequest } from '@/lib/whatsapp/link-account';
import {
  HANDOFF_HOURS,
  bilingualMenuFor,
  decide,
  detectLang,
  isPricingQuestion,
  isSignupQuestion,
  languageKnown,
  looksLikeMeasurements,
  menuChoice,
  panelSizeAlone,
  resolveLang,
  typedBeyondPrefill,
  type Decision,
} from '@/lib/whatsapp/router';
import { withSiteReferral } from '@/lib/whatsapp/site-contact';
import { assistantBudgetMs, hearVoice } from '@/lib/whatsapp/voice';
import { waitForPhotoRead } from '@/lib/whatsapp/read-wait';
import { acknowledgesOnly, isBareGreeting } from '@/lib/whatsapp/acknowledgement';
import { botJustSpoke, menuTapRepeated } from '@/lib/whatsapp/repeats';
import { HISTORY_MESSAGES, askAssistant, type HistoryItem, type PhotoReadNote } from '@/lib/whatsapp/assistant';
import { followUpRead } from '@/lib/whatsapp/follow-up';
import { accountBalance, accountsEnabled, linkedAccount } from '@/lib/whatsapp/account';
import { claimUrgent, refusedPhoto, saysUrgent, urgentRead } from '@/lib/whatsapp/urgent';
import { handleTypedList } from '@/lib/whatsapp/typed-list';
import { drawingReply, handleDrawingAnswer } from '@/lib/whatsapp/drawing-answer';
import { furnitureSize, handleTypedFurniture } from '@/lib/whatsapp/typed-furniture';
import { handlePanelChange, panelSizeInMessage } from '@/lib/whatsapp/panel-change';
import { mightBePanel } from '@/lib/whatsapp/panel-size';
import { panelAsker } from '@/lib/whatsapp/panel-model';
import { latestPhotoRead, latestReadId, photoReadRunning } from '@/lib/whatsapp/photo-store';
import { photoLink } from '@/lib/whatsapp/photo-summary';
import { PHOTO_COPY } from '@/lib/whatsapp/copy';
import { handlePhoto, type PhotoBurst } from '@/lib/whatsapp/photo';
import { startPhotoRetry } from '@/lib/whatsapp/photo-retry';
import { ACK_NUDGE_KIND, ADVISOR_LINK_KIND, deliver, deliverPicture, describeError } from '@/lib/whatsapp/deliver';
import { planOfferFor } from '@/lib/whatsapp/app-offer';
import { deliverExample } from '@/lib/whatsapp/deliver-example';
import {
  WhatsAppTablesMissingError,
  claimGreeting,
  claimInbound,
  countAssistantReplies,
  countBotMessages,
  countInboundMessages,
  inboundAfter,
  recentHistory,
  recordOutbound,
  releaseGreeting,
  setInboundBody,
  updateContact,
  upsertContact,
  PANEL_NOTED_KIND,
} from '@/lib/whatsapp/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** One fixed "send us a photo in the app" hint per contact in this window, however many photos they send. */
const IMAGE_HINT_COOLDOWN_MINUTES = 10;

/**
 * The advisor's number (redirect mode, ADVISOR_LINK_KIND) goes at most once
 * per ADVISOR_LINK_WINDOW_HOURS: the assistant gave it seven times in 13
 * minutes to « بسم الله » (23/11/2026). An explicit ask (button 3) always gets it.
 */
const ADVISOR_LINK_WINDOW_HOURS = 24;

const ok = () => new Response('ok', { status: 200 });

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Whether a message the contact sent gets an answer of its own: a typed text
 * (not the ad's pre-filled one), a photo, a voice note. Reactions, stickers
 * and the pre-filled text get none, so they never take an answer over.
 */
function answersItself(row: { kind: string; body: string | null }): boolean {
  if (row.kind === 'image' || row.kind === 'audio') return true;
  if (row.kind !== 'text' || !row.body) return false;
  return typedBeyondPrefill(row.body) !== '';
}

/**
 * A newer message from the contact will be answered, with this one in its
 * history: this one stays unanswered (two near-identical answers to
 * « هدا دابا ديبيتاج » + « ياك », 22/11/2026). A failing check answers anyway.
 */
async function overtaken(db: SupabaseClient, waId: string, wamid: string): Promise<boolean> {
  try {
    return (await inboundAfter(db, waId, wamid)).some(answersItself);
  } catch (error) {
    console.error('[whatsapp] newer message check failed', describeError(error));
    return false;
  }
}

/** At most this many of the person's messages, sent just before this one, are read with it. */
const TYPED_MESSAGES_MAX = 6;

/**
 * This message after the ones the person sent just before it, with no answer
 * in between: a carpenter gives his doors one message at a time (21/11/2026).
 */
function typedMeasurements(history: HistoryItem[], message: string): string {
  const before: string[] = [];
  for (let i = history.length - 1; i >= 0 && before.length < TYPED_MESSAGES_MAX - 1; i--) {
    const item = history[i];
    if (item.direction !== 'user') break;
    if (item.body !== '📷 photo') before.unshift(item.body);
  }
  return withPanel(history, [...before, message].join('\n'));
}

const panelLine = (panel: { height: number; width: number }) => `panneau ${panel.height}x${panel.width}`;

/**
 * A panel size typed alone is named as the panel, so the read never takes it
 * for a piece; one typed alone in an earlier message, answered since, goes
 * first (ismailamhih96, 05/12/2026: « 120x244 », then « 75x58 manom 6 » got
 * a plan on the default 278×208 panel).
 */
function withPanel(history: HistoryItem[], typed: string): string {
  const lines = typed.split('\n').map((line) => {
    const panel = panelSizeAlone(line);
    return panel ? panelLine(panel) : line;
  });
  // A question is never turned into measurements by an earlier panel size.
  if (lines.some((line) => line.startsWith('panneau ')) || !looksLikeMeasurements(typed)) return lines.join('\n');
  for (let i = history.length - 1; i >= 0; i--) {
    const item = history[i];
    const panel = item.direction === 'user' ? panelSizeAlone(item.body) : null;
    if (panel) return [panelLine(panel), ...lines].join('\n');
  }
  return lines.join('\n');
}

/** Redirect mode: whether the advisor's number already went to this contact lately. Unknown counts as no. */
async function advisorLinkSentLately(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  try {
    const since = new Date(now.getTime() - ADVISOR_LINK_WINDOW_HOURS * HOUR_MS);
    if ((await countBotMessages(db, waId, ADVISOR_LINK_KIND, since)) > 0) return true;
    // The « recharge » text of an empty account gives the advisor's number too (no-credits.ts).
    return (await countBotMessages(db, waId, 'no_credits', since)) > 0;
  } catch (error) {
    console.error('[whatsapp] advisor link lookup failed', describeError(error));
    return false;
  }
}

/**
 * A tap on Démo or Tarifs from a contact whose language nothing says (the
 * ad's French text follows the phone: alihfhug1468, 28/11/2026, got the
 * prices in darija only): the answer comes in both languages, like the
 * greeting. A Moroccan contact who only sent the ad's text was greeted in
 * darija only, and keeps darija (bilingualMenuFor). Only these taps read the
 * history; a failing read keeps one language.
 */
async function menuInBothLangs(db: SupabaseClient, waId: string, event: InboundEvent, lang: Lang): Promise<boolean> {
  const choice = menuChoice(event.text);
  if (choice !== 1 && choice !== 2) return false;
  try {
    return bilingualMenuFor(await recentHistory(db, waId, HISTORY_MESSAGES, event.wamid), waId, lang);
  } catch (error) {
    console.error('[whatsapp] language lookup failed', describeError(error));
    return false;
  }
}

function handoffDeadline(now: Date): Date {
  return new Date(now.getTime() + HANDOFF_HOURS * HOUR_MS);
}

/** A message the business sent from the phone itself: log it, and in coexistence mode let the human lead. */
async function handleEcho(db: SupabaseClient, config: WhatsAppConfig, event: EchoEvent): Promise<void> {
  const now = new Date();
  // whatsapp_messages.wa_id references the contact, so the row must exist first.
  await upsertContact(db, { waId: event.waId, profileName: null, referral: null });
  const recorded = await recordOutbound(db, {
    waId: event.waId,
    wamid: event.wamid,
    direction: 'human',
    kind: 'echo',
    body: event.text,
  });
  // A redelivered echo, or the echo of a message the bot sent itself (its wamid is already stored),
  // is not a human taking over.
  if (recorded && config.handoffMode === 'coexistence') {
    await updateContact(db, event.waId, { handoffUntil: handoffDeadline(now) });
  }
}

/** Sends the doubtful sizes to choose from (comma-question.ts): buttons, or a list above three. */
const sizeChoice =
  (db: SupabaseClient, config: WhatsAppConfig, waId: string, lang: Lang) =>
  (text: string, buttons: readonly MenuButton[], kind: 'comma_question' | 'comma_edit'): Promise<boolean> =>
    deliver(db, config, waId, text, kind, buttons, COMMA_COPY.listButton[lang]);

/**
 * A photo: read as a cut list when the reading can (src/lib/whatsapp/photo.ts),
 * otherwise today's hint pointing to the atelier, once per cooldown window.
 * Either way the contact counts as greeted: a menu right after would bury the
 * answer.
 */
async function handlePhotoMessage(
  db: SupabaseClient,
  config: WhatsAppConfig,
  event: InboundEvent,
  contact: { greetedAt: Date | null },
  lang: Lang,
  now: Date,
  origin: string | null,
  requestStartedAt: number,
  accounts: boolean,
): Promise<void> {
  const { waId } = event;
  const mediaId = event.mediaId;
  const outcome = await handlePhoto({
    db,
    config,
    event,
    accounts,
    offerLogin: planOfferFor(db, config, waId, lang),
    lang,
    now,
    // What the messages before this one, in the same delivery, took of the request's 60 s.
    spentMs: Math.max(0, Date.now() - requestStartedAt),
    deliver: (text, kind) => deliver(db, config, waId, text, kind),
    deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
    deliverExample: (caption) => deliverExample(db, config, waId, caption, 'photo_failed'),
    // A panel typed since the photo that the rule misses (panel-model.ts).
    askPanel: panelAsker(config),
    // The piece list of a drawing, with « ✅ / ✏️ » (src/lib/whatsapp/drawing-answer.ts).
    deliverChoice: (text, buttons) => deliver(db, config, waId, text, 'drawing_proposal', buttons),
    // A read stopped on our side starts again with its own 60 s (src/lib/whatsapp/photo-retry.ts).
    ...(origin && mediaId
      ? {
          // `followUp`: a photo sent after the plan, and the slot of the plan it took (follow-up.ts).
          // `urgent`: one more sheet for someone in a hurry, and the try it took (urgent.ts).
          scheduleRetry: (followUp?: number, urgent?: boolean) =>
            startPhotoRetry(origin, config.appSecret, {
              waId,
              wamid: event.wamid,
              mediaId,
              lang,
              at: Date.now(),
              photoAt: now.getTime(),
              ...(followUp !== undefined ? (urgent ? { urgent: followUp } : { followUp }) : {}),
            }),
          // Its turn has not come (many photos at once): it waits in a request of its own (photo-queue.ts).
          scheduleQueue: (together: PhotoBurst) =>
            startPhotoRetry(origin, config.appSecret, {
              waId,
              wamid: event.wamid,
              mediaId,
              lang,
              at: Date.now(),
              photoAt: now.getTime(),
              together: { first: together.first, since: together.since.getTime() },
            }),
          // « 195 or 19,5? » before the plan, which goes without an answer after a wait of its own (comma-question.ts).
          hold: commaHold({
            db,
            waId,
            lang,
            ask: (text, buttons) => deliver(db, config, waId, text, 'comma_question', buttons),
            startWait: (plan) =>
              startPhotoRetry(origin, config.appSecret, { waId, wamid: event.wamid, mediaId, lang, at: Date.now(), held: plan }),
          }),
          // The same photo again while that plan waits: said, and asked again.
          remind: commaRemind({ db, waId, lang, askChoice: sizeChoice(db, config, waId, lang) }),
        }
      : {}),
  });
  if (outcome === 'silent') return;
  if (outcome === 'hint') {
    const since = new Date(now.getTime() - IMAGE_HINT_COOLDOWN_MINUTES * 60 * 1000);
    if ((await countBotMessages(db, waId, 'image_hint', since)) > 0) return;
    if (!(await deliver(db, config, waId, COPY.imageHint[lang], 'image_hint'))) return;
  }
  if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
}

/** One « this message did not reach me » per contact in this window (handleUnsupported). */
const UNSUPPORTED_REPLY_WINDOW_MINUTES = 60;

/** Photos sent this long before an album count as its own (they can be stored before the marker). */
const ALBUM_COMPANION_MS = 30_000;

/**
 * Several photos sent at once: Meta delivers an unsupported « album » marker,
 * then usually each photo on its own (ismail, 01/12/2026 00:10), and each
 * photo gets its answer. When none came after the wait (« الحمد لله »,
 * 01/12/2026 22:09: hours of silence), the sheets are asked for one by one.
 * A failing lookup counts as no photo: one short reply rather than silence.
 */
async function handleAlbum(
  db: SupabaseClient,
  config: WhatsAppConfig,
  waId: string,
  contact: { greetedAt: Date | null },
  lang: Lang,
  now: Date,
  /** A photo of the same contact later in this delivery: handled after this one, so not stored yet. */
  photoInBatch: boolean,
): Promise<void> {
  if (photoInBatch) return;
  if (config.albumWaitMs > 0) await sleep(config.albumWaitMs);
  try {
    const since = new Date(now.getTime() - ALBUM_COMPANION_MS);
    if ((await countInboundMessages(db, waId, 'image', since)) > 0) return;
  } catch (error) {
    console.error('[whatsapp] album photos lookup failed', describeError(error));
  }
  if (!(await deliver(db, config, waId, COPY.albumMissing[lang], 'album_missing'))) return;
  if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
}

/**
 * A message WhatsApp did not deliver, not an album (Youness Bouzbaira,
 * 14/12/2026 12:14: « Message type unknown », no answer at all). It often
 * comes with photos (✌️✌️✌️✌️, 13/12/2026 11:16: the marker and two photos,
 * all in the same second): after the album's wait, it gets its own reply only
 * when no photo came around it and nothing came after it. A failing lookup
 * counts as nothing: one short reply rather than silence. Several in a row
 * (UNSUPPORTED_REPLY_WINDOW_MINUTES) get one reply.
 */
async function handleUnsupported(
  db: SupabaseClient,
  config: WhatsAppConfig,
  event: InboundEvent,
  contact: { greetedAt: Date | null },
  lang: Lang,
  now: Date,
  /** A later message of this delivery, from the same contact: it is answered, this one is not. */
  laterInBatch: boolean,
): Promise<void> {
  const { waId } = event;
  if (laterInBatch) return;
  if (config.albumWaitMs > 0) await sleep(config.albumWaitMs);
  try {
    const since = new Date(now.getTime() - ALBUM_COMPANION_MS);
    if ((await countInboundMessages(db, waId, 'image', since)) > 0) return;
    if ((await inboundAfter(db, waId, event.wamid)).length > 0) return;
    // Once per window: several such messages in a row get one reply.
    const lately = new Date(now.getTime() - UNSUPPORTED_REPLY_WINDOW_MINUTES * 60 * 1000);
    if ((await countBotMessages(db, waId, 'unsupported_reply', lately)) > 0) return;
  } catch (error) {
    console.error('[whatsapp] unsupported message companions lookup failed', describeError(error));
  }
  if (!(await deliver(db, config, waId, COPY.unsupported[lang], 'unsupported_reply'))) return;
  if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
}

/**
 * `overtakenInBatch`: a later message of this delivery, from the same contact, gets its own answer.
 * `origin`: this deployment's address, where a photo read stopped on our side starts again.
 * `photoInBatch`: a later message of this delivery, from the same contact, is a photo.
 * `laterInBatch`: any later message of this delivery comes from the same contact.
 */
async function handleInbound(
  db: SupabaseClient,
  config: WhatsAppConfig,
  inboundEvent: InboundEvent,
  overtakenInBatch = false,
  origin: string | null = null,
  photoInBatch = false,
  laterInBatch = false,
  /** When this request began, in ms: its 60 s are shared by every message of the delivery. */
  requestStartedAt = Date.now(),
): Promise<void> {
  // Written through the site's WhatsApp button: stored and answered like a contact from the ad.
  const event = withSiteReferral(inboundEvent);
  const now = new Date();
  const { waId } = event;

  let contact = await upsertContact(db, { waId, profileName: event.profileName, referral: event.referral });
  const claimed = await claimInbound(db, { wamid: event.wamid, waId, kind: event.kind, body: event.text });
  if (!claimed) return; // Meta redelivered a message that was already handled.

  // A pre-filled ad message follows the phone's language, not the person's: see resolveLang.
  const lang = resolveLang(event, contact);
  if (lang !== contact.lang) {
    await updateContact(db, waId, { lang });
    contact = { ...contact, lang };
  }

  // In coexistence the bot shares the support line with the owner: by default it only answers
  // people who came from the ad, so existing customers keep getting the owner only.
  if (config.handoffMode === 'coexistence' && config.scope === 'ads' && !contact.fromAd) return;

  if (!config.enabled) return;

  // Account mode (migration 032, spec 2026-12-19-whatsapp-comptes): every sheet
  // is read on the number's account. Cached a minute (account.ts).
  const accounts = await accountsEnabled(db);

  // « ✅ صحيح » / « ✏️ بدّل » under the piece list of a drawing (drawing-answer.ts).
  const drawing = event.kind === 'text' ? drawingReply(event.text) : null;
  if (drawing) {
    const answered = await handleDrawingAnswer({
      db,
      config,
      waId,
      reply: drawing,
      lang,
      now,
      deliver: (text, kind) => deliver(db, config, waId, text, kind),
      deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
      accounts,
      offerLogin: planOfferFor(db, config, waId, lang),
    });
    if (answered === 'handled') {
      if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
      return;
    }
  }

  // A tap on « 📄 » under a plan (`pdf:<readId>`, spec 2026-12-20-whatsapp-pdf):
  // that read's plan to print, at once, even while the advisor talks (a button
  // is never a word of the talk), no assistant.
  const pdfReadId = accounts && event.kind === 'text' ? pdfTapReadId(event.text) : null;
  if (pdfReadId) {
    await sendPlanPdf({ db, config, waId, readId: pdfReadId, lang, now });
    if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
    return;
  }

  // « 195 or 19,5? », asked before the plan (comma-question.ts): a tap, or the
  // right size typed. The plan waits for it, even while the advisor talks.
  if (accounts && event.kind === 'text') {
    const answered = await handleCommaAnswer({
      db,
      waId,
      lang,
      text: event.text,
      now,
      deliver: (text, kind) => deliver(db, config, waId, text, kind),
      deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
      offerLogin: planOfferFor(db, config, waId, lang),
      askChoice: sizeChoice(db, config, waId, lang),
    });
    if (answered === 'handled') return;
  }

  // A tap on « 🔑 » (under a plan, in the menu) or « دخول » alone: the login
  // link at once (spec 2026-12-19-whatsapp-connexion), no wait, no assistant.
  // While the advisor talks with the person, a typed « حسابي » belongs to that
  // talk; the « 🔑 » button (its id as the text) still asks for the link.
  const tappedLogin = event.text?.trim() === LOGIN_BUTTON_ID;
  const withHuman = contact.handoffUntil !== null && contact.handoffUntil.getTime() > now.getTime();
  if (accounts && event.kind === 'text' && isLoginRequest(event.text) && (tappedLogin || !withHuman)) {
    await sendLoginLink({ db, config, waId, profileName: event.profileName ?? null, lang, now });
    if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
    return;
  }

  // « ربط CODE » from a site account's page, then ✅ / ❌ (spec 2026-12-19-
  // whatsapp-connexion §3): explicit acts, answered even while the advisor talks.
  if (accounts && event.kind === 'text') {
    const linkCode = parseLinkRequest(event.text);
    if (linkCode) {
      const asked = await askLinkConfirmation({
        db,
        waId,
        code: linkCode,
        lang,
        now,
        deliver: (text, kind) => deliver(db, config, waId, text, kind),
        deliverChoice: (text, buttons) => deliver(db, config, waId, text, 'link_confirm', buttons),
      });
      // Before migration 033: the usual answer.
      if (asked !== 'unavailable') {
        if (contact.greetedAt === null) await updateContact(db, waId, { greetedAt: now });
        return;
      }
    }
    const tapped = event.text?.trim();
    if (tapped === 'link_yes' || tapped === 'link_no') {
      await answerLinkConfirmation({ db, waId, yes: tapped === 'link_yes', lang, now, deliver: (text, kind) => deliver(db, config, waId, text, kind) });
      return;
    }
  }

  const assistantRepliesLast24h = await countAssistantReplies(db, waId, new Date(now.getTime() - DAY_MS));
  const bilingualMenu = await menuInBothLangs(db, waId, event, lang);
  const decideFor = (state: typeof contact): Decision =>
    decide({
      event,
      contact: state,
      now,
      assistantRepliesLast24h,
      handoffMode: config.handoffMode,
      // Without a key nothing can be heard: the old "write to me" reply.
      voiceEnabled: config.voiceEnabled && config.openrouterKey !== null,
      bilingualMenu,
    });
  let decision = decideFor(contact);

  // Meta delivers a burst concurrently: only the delivery that wins the conditional write greets.
  let greetingClaimed = false;
  if (decision.action === 'send' && decision.greeting === true) {
    if (await claimGreeting(db, waId, now)) {
      greetingClaimed = true;
    } else {
      decision = decideFor({ ...contact, greetedAt: now });
    }
  }

  if (decision.action === 'silent') return;

  if (decision.action === 'photo') {
    await handlePhotoMessage(db, config, event, contact, lang, now, origin, requestStartedAt, accounts);
    return;
  }

  if (decision.action === 'album') {
    await handleAlbum(db, config, waId, contact, lang, now, photoInBatch);
    return;
  }

  if (decision.action === 'unsupported') {
    await handleUnsupported(db, config, event, contact, lang, now, laterInBatch);
    return;
  }

  // What the assistant answers: a typed text, after a short wait for a message sent right after it.
  const assistantInput = {
    waId,
    wamid: event.wamid,
    message: event.text ?? '',
    lang,
    now,
    settleMs: config.replySettleMs,
    overtakenInBatch,
    origin,
    accounts,
  };

  // A menu button tapped twice in a row: the first tap answers (MENU_REPEAT_MS).
  if (decision.action === 'send' && menuChoice(event.text) !== null && (await menuTapRepeated(db, event, now))) return;

  // Démo tapped while this number's photo is being read: its plan is on the
  // way, the photo explanation would ask for it again (Mohsine, 28/11/2026).
  if (decision.action === 'send' && menuChoice(event.text) === 1 && (await readRunningNow(db, waId, now))) {
    await deliver(db, config, waId, COPY.planComing[lang], 'fixed');
    return;
  }

  if (decision.action === 'send') {
    // The advisor's number given unasked goes at most once per window (ahmadbao299, 11/12/2026).
    const linkless =
      decision.advisorLink && decision.withoutLink !== undefined && (await advisorLinkSentLately(db, waId, now))
        ? decision.withoutLink
        : null;
    const kind = decision.advisorLink && linkless === null ? ADVISOR_LINK_KIND : 'fixed';
    const freeTry = decision.freeTry && (await canHaveFreeRead(db, config, waId, now, accounts)) ? `\n${decision.freeTry}` : '';
    const text = `${linkless ?? decision.text}${freeTry}`;
    // A message with buttons that cannot be sent falls back to its plain-text version, so the contact still gets an answer.
    const sent = decision.menu
      ? (await deliver(db, config, waId, text, kind, await menuButtonsFor(db, waId, decision.menu.buttons, accounts))) ||
        (await deliver(db, config, waId, decision.menu.fallbackText, kind))
      : await deliver(db, config, waId, text, kind);
    if (!sent) {
      if (greetingClaimed) await releaseGreeting(db, waId, now);
      return;
    }
    const patch: { greetedAt?: Date; handoffUntil?: Date } = {};
    if (decision.markGreeted && !greetingClaimed) patch.greetedAt = now;
    if (decision.handoff) patch.handoffUntil = handoffDeadline(now);
    if (Object.keys(patch).length > 0) await updateContact(db, waId, patch);
    if (decision.exampleCaption) await deliverExample(db, config, waId, decision.exampleCaption);
    // A first contact asking something: the greeting, then the answer.
    if (decision.thenAssistant) await answerWithAssistant(db, config, assistantInput);
    return;
  }

  if (decision.action === 'voice') {
    // Said in answer to « write the right size » (comma-question.ts): asked again in writing, not heard.
    if (accounts && (await handleCommaVoice({ db, waId, lang, deliver: (text, kind) => deliver(db, config, waId, text, kind) })) === 'handled') return;
    await handleVoiceMessage(db, config, event, contact.lang, now, overtakenInBatch, origin, accounts);
    return;
  }

  // decision.action === 'assistant'
  await answerWithAssistant(db, config, assistantInput);
}

/**
 * A voice note: heard (src/lib/whatsapp/voice.ts), its transcript is stored as
 * the text of the inbound message and answered exactly like a typed one, in
 * the language it was said in. Not heard: the "write it" reply, with the same
 * hand-off to the advisor as any media the bot cannot read.
 */
async function handleVoiceMessage(
  db: SupabaseClient,
  config: WhatsAppConfig,
  event: InboundEvent,
  storedLang: Lang,
  now: Date,
  overtakenInBatch: boolean,
  origin: string | null,
  accounts: boolean,
): Promise<void> {
  const { waId } = event;
  const heard = await hearVoice({
    config,
    event,
    now,
    countVoices: (since) => countInboundMessages(db, waId, 'audio', since),
  });

  if (heard.status === 'unheard') {
    const redirect = config.handoffMode === 'redirect';
    // The advisor's number at most once per window, like every answer that gives it unasked.
    const withLink = redirect && !(await advisorLinkSentLately(db, waId, now));
    const text = withLink ? `${COPY.voiceUnclear[storedLang]}\n\n${COPY.redirect[storedLang]}` : COPY.voiceUnclear[storedLang];
    if (!(await deliver(db, config, waId, text, withLink ? ADVISOR_LINK_KIND : 'fixed'))) return;
    if (!redirect) await updateContact(db, waId, { handoffUntil: handoffDeadline(now) });
    return;
  }

  // Both writes help later answers; neither may cost this one.
  try {
    await setInboundBody(db, event.wamid, heard.text);
  } catch (error) {
    console.error('[whatsapp] voice: could not store the transcript', describeError(error));
  }
  const lang = detectLang(heard.text, storedLang);
  if (lang !== storedLang) {
    try {
      await updateContact(db, waId, { lang });
    } catch (error) {
      console.error('[whatsapp] voice: could not store the language', describeError(error));
    }
  }
  // « They are right », said under the question about the sizes (comma-question.ts):
  // the plan waits for it. A size said is asked again in writing.
  if (accounts) {
    const answered = await handleCommaAnswer({
      db,
      waId,
      lang,
      text: heard.text,
      spoken: true,
      now,
      deliver: (text, kind) => deliver(db, config, waId, text, kind),
      deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
      offerLogin: planOfferFor(db, config, waId, lang),
      askChoice: sizeChoice(db, config, waId, lang),
    });
    if (answered === 'handled') return;
  }
  await answerWithAssistant(db, config, {
    waId,
    wamid: event.wamid,
    message: heard.text,
    lang,
    now,
    // Hearing took its time already: no extra wait, only the check for a newer message.
    settleMs: 0,
    overtakenInBatch,
    origin,
    // Whatever hearing took comes off the typed read's and the assistant's time (60 s route budget).
    budgeted: true,
    accounts,
  });
}

/**
 * The sheet this number sent that the bot read, for the assistant (anas,
 * 21/11/2026: it asked again for a sheet it had read). A failing lookup only
 * leaves the note out. While the plan still takes a correction or its rest
 * (follow-up.ts), the note says so: the assistant has them sent here.
 */
async function photoReadFor(
  db: SupabaseClient,
  waId: string,
  now: Date,
  photoDailyCap: number,
  accounts = false,
): Promise<PhotoReadNote | null> {
  try {
    const read = await latestPhotoRead(db, waId, now);
    if (!read) return null;
    const note: PhotoReadNote = { pieceCount: read.pieceCount, link: read.code ? photoLink(read.code) : null };
    if (read.edgeMeters !== undefined) note.edgeMeters = read.edgeMeters;
    // Account mode: every sheet is read on the account, no plan slot nor hurry.
    if (accounts) return note;
    // followUpRead never throws; it is asked only while the plan's link is
    // valid and the reading is on (the bot would not read what the assistant asks for).
    if (read.code && photoDailyCap > 0 && (await followUpRead(db, waId, now))) note.followUp = true;
    // In a hurry, the client waiting: one more sheet is read here (urgent.ts). It never throws.
    else if (photoDailyCap > 0 && (await urgentRead(db, waId, now))) note.urgent = true;
    return note;
  } catch (error) {
    console.error('[whatsapp] latest photo read lookup failed', describeError(error));
    return null;
  }
}

/**
 * The menu of a number that has an account offers it in place of the demo
 * (copy.ts accountMenu). Off, no account, or a failing lookup: the usual menu.
 */
async function menuButtonsFor(
  db: SupabaseClient,
  waId: string,
  buttons: readonly MenuButton[],
  accounts: boolean,
): Promise<readonly MenuButton[]> {
  if (!accounts) return buttons;
  try {
    return (await linkedAccount(db, waId)) ? accountMenu(buttons) : buttons;
  } catch (error) {
    console.error('[whatsapp] account lookup for the menu failed', describeError(error));
    return buttons;
  }
}

/**
 * Account mode: the number's balance for the assistant (accountNote), and
 * whether it has an account yet. A failing lookup leaves both unknown.
 */
async function accountFor(db: SupabaseClient, waId: string): Promise<{ balance: number | null; linked: boolean | null }> {
  try {
    const userId = await linkedAccount(db, waId);
    if (!userId) return { balance: null, linked: false };
    return { balance: await accountBalance(db, userId), linked: true };
  } catch (error) {
    console.error('[whatsapp] account lookup failed', describeError(error));
    return { balance: null, linked: null };
  }
}

/**
 * Whether a photo of this number would be read now: the reading is on, and no
 * sheet of it was read or is being read. Unknown counts as no: the offer is
 * left out rather than made and refused.
 */
async function canHaveFreeRead(
  db: SupabaseClient,
  config: WhatsAppConfig,
  waId: string,
  now: Date,
  accounts = false,
): Promise<boolean> {
  if (config.photoDailyCap <= 0) return false;
  try {
    // Account mode: a number with no account yet, whose first sheet opens it
    // with the free رصيد (an account at zero is never offered a free try).
    if (accounts) return (await linkedAccount(db, waId)) === null;
    return (await latestPhotoRead(db, waId, now)) === null && !(await photoReadRunning(db, waId, now));
  } catch (error) {
    console.error('[whatsapp] free read lookup failed', describeError(error));
    return false;
  }
}

/**
 * A bare « ok » after the greeting from a contact who never sent a photo and
 * never got a plan (Abd Rafik « Ok », 🥰🥰 « Oki », Abou adam « شكرا »,
 * 11-12/12/2026: then nothing, and no answer): one reminder, ever, for this
 * number. Any failing lookup counts as no: silence, as before.
 */
async function ackNudgeDue(db: SupabaseClient, waId: string, history: HistoryItem[], now: Date): Promise<boolean> {
  if (history.some((item) => item.direction === 'user' && item.body === '📷 photo')) return false;
  const ever = new Date(0);
  try {
    if ((await countBotMessages(db, waId, ACK_NUDGE_KIND, ever)) > 0) return false;
    if ((await countInboundMessages(db, waId, 'image', ever)) > 0) return false;
    if ((await countInboundMessages(db, waId, 'album', ever)) > 0) return false;
    // A plan already made, from a photo or typed measures, at any time.
    return (await latestPhotoRead(db, waId, now)) === null;
  } catch (error) {
    console.error('[whatsapp] reminder lookup failed', describeError(error));
    return false;
  }
}

/**
 * The greeting went in both languages and nothing the contact wrote since says
 * theirs: a fixed answer comes in both too, theirs first (like menuInBothLangs).
 */
function greetedInBothLangs(history: HistoryItem[], message: string): boolean {
  return (
    history.some((item) => item.direction === 'bot' && isBilingualGreeting(item.body)) &&
    !languageKnown([...history, { direction: 'user', body: message }])
  );
}

/** How long before a text a photo counts as sent with it (PHOTO_JUST_SENT_NOTE). */
const PHOTO_COMPANION_MS = 30_000;

/** False when the lookup fails: the text is then answered as before. */
async function photoSentJustBefore(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  try {
    return (await countInboundMessages(db, waId, 'image', new Date(now.getTime() - PHOTO_COMPANION_MS))) > 0;
  } catch (error) {
    console.error('[whatsapp] recent photo lookup failed', describeError(error));
    return false;
  }
}

/** False when the lookup fails: Démo then gets its usual answer. */
async function readRunningNow(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  try {
    return await photoReadRunning(db, waId, now);
  } catch (error) {
    console.error('[whatsapp] running read lookup failed', describeError(error));
    return false;
  }
}

/**
 * « It is urgent », « my client is with me », said after a photo was sent to
 * the atelier (عصام أمير, 17/12/2026, by voice, 35 s after it): that photo is
 * read, in a request of its own, and never asked for again. False when there
 * is none, or the exception was used: the message is answered as before.
 */
async function readRefusedPhoto(
  db: SupabaseClient,
  config: WhatsAppConfig,
  input: { waId: string; wamid: string; message: string; lang: Lang; now: Date; origin: string | null },
): Promise<boolean> {
  const { waId, lang, now, origin } = input;
  if (!origin || config.photoDailyCap <= 0 || !saysUrgent(input.message)) return false;
  const mediaId = await refusedPhoto(db, waId, now);
  if (!mediaId || !(await urgentRead(db, waId, now, input.message))) return false;
  const urgent = await claimUrgent(db, waId);
  if (urgent === 0) return false;
  await deliver(db, config, waId, PHOTO_COPY.reading[lang], 'photo_reading');
  const started = await startPhotoRetry(origin, config.appSecret, { waId, wamid: input.wamid, mediaId, lang, at: Date.now(), urgent });
  // « Je lis » went out: never silence.
  if (!started) await deliver(db, config, waId, PHOTO_COPY.ourFault[lang], 'photo_failed');
  return true;
}

/**
 * The plan to print of the last sheet this number sent, asked in words
 * (plan-pdf.ts). False when no sheet was read, or when the lookup fails: the
 * message is then answered as before.
 */
async function sendLatestPlanPdf(db: SupabaseClient, config: WhatsAppConfig, waId: string, lang: Lang, now: Date): Promise<boolean> {
  let readId: string | null;
  try {
    readId = await latestReadId(db, waId);
  } catch (error) {
    console.error('[whatsapp] plan pdf: latest read lookup failed', describeError(error));
    return false;
  }
  if (!readId) return false;
  await sendPlanPdf({ db, config, waId, readId, lang, now });
  return true;
}

/** The assistant's answer to a free-text question (typed, or a transcribed voice note). */
async function answerWithAssistant(
  db: SupabaseClient,
  config: WhatsAppConfig,
  input: {
    waId: string;
    wamid: string;
    message: string;
    lang: Lang;
    now: Date;
    /** Wait this long first, so a message sent right after this one takes the answer over. */
    settleMs: number;
    /** A later message of the same delivery takes the answer over. */
    overtakenInBatch: boolean;
    /** This deployment's address, where a refused photo is read (readRefusedPhoto). */
    origin: string | null;
    /**
     * A voice note: the typed read and the assistant only get what is left of
     * the route's time (assistantBudgetMs), measured right before each; with
     * too little left, the typed read is skipped and the fallback goes out.
     * Omitted: their own deadlines.
     */
    budgeted?: boolean;
    /** Account mode (migration 032): every sheet is read on the number's account. */
    accounts?: boolean;
  },
): Promise<void> {
  const { waId, lang, now } = input;
  const accounts = input.accounts === true;
  if (input.overtakenInBatch) return;
  if (input.settleMs > 0) await sleep(input.settleMs);
  if (await overtaken(db, waId, input.wamid)) return;

  // « دخول » said in a voice note: the login link (spec 2026-12-19-whatsapp-connexion).
  if (accounts && isLoginRequest(input.message)) {
    await sendLoginLink({ db, config, waId, profileName: null, lang, now });
    return;
  }

  // A photo of this number being read: wait for it, so the assistant knows the
  // sheet was read (photoReadFor below) instead of asking for it again.
  const readWait = await waitForPhotoRead(db, waId, now);
  if (readWait !== 'none' && (await overtaken(db, waId, input.wamid))) return;

  // « Pdf », « ورقة المخطط » typed or said instead of tapping 📄 (الرزاق,
  // 21/12/2026): the plan of the last sheet. After the wait: never an older
  // plan while a photo is still being read.
  if (accounts && readWait !== 'running' && isPdfRequest(input.message) && (await sendLatestPlanPdf(db, config, waId, lang, now))) return;

  const history = await recentHistory(db, waId, HISTORY_MESSAGES, input.wamid);

  // A bare « Ok » or « 👍 » that answers no question: nothing to say back
  // (hassanbaaniz8, 07/12/2026: « 👍 » after his plan got a reply with 2 links),
  // except the one reminder to a contact who never sent a photo (ackNudgeDue).
  if (acknowledgesOnly(history, input.message)) {
    if (readWait === 'none' && config.photoDailyCap > 0 && (await ackNudgeDue(db, waId, history, now))) {
      const text = greetedInBothLangs(history, input.message) ? inBothLangs(COPY.ackNudge, lang) : COPY.ackNudge[lang];
      await deliver(db, config, waId, text, ACK_NUDGE_KIND);
    }
    return;
  }

  // « Slm » right after the bot wrote (the greeting, most often): nothing to add (GREETED_REPLY_MS).
  if (isBareGreeting(input.message) && (await botJustSpoke(db, waId, now))) return;

  // A panel size typed while a photo is read: its plan takes it (photo.ts),
  // the prospect is told so (عمر, 08/12/2026: his panel went unanswered, the
  // plan came on 278 × 208). One the rule misses is asked of the model
  // (askorelhsn, 13/12/2026: « 210 280 » got no answer).
  const askModel = panelAsker(config);
  if (readWait === 'running') {
    const panel =
      panelSizeInMessage(input.message) ??
      (askModel && mightBePanel(input.message) ? await askModel(input.message) : null);
    if (panel) {
      // Its own kind: the photo's plan reads the panel back from it (photo.ts typedPanel).
      await deliver(db, config, waId, panelNoted(lang, panel), PANEL_NOTED_KIND);
      return;
    }
  }

  // A panel size typed after the plan: the same pieces planned on it (A,
  // 07/12/2026: « Paneau 130/280 », then « بدليه نتا »). Not while a photo is
  // still being read: its plan would change under it.
  if (readWait !== 'running') {
    const changed = await handlePanelChange({
      db,
      waId,
      text: input.message,
      lang,
      now,
      deliver: (text, kind) => deliver(db, config, waId, text, kind),
      deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
      askModel,
    });
    if (changed === 'handled' || changed === 'silent') return;
    // The photo just read was planned on this panel: its card shows it.
    if (changed === 'unchanged' && readWait === 'done') return;
  }

  // Not with measures in the message: they are the urgent list (typed-list.ts).
  // Never with an account: no photo is refused there.
  if (!accounts && readWait !== 'running' && !looksLikeMeasurements(input.message) && (await readRefusedPhoto(db, config, input))) return;

  // The overall sizes of one piece of furniture, typed (or said) instead of a
  // drawing: its pieces proposed with « ✅ / ✏️ », as for a drawing (Salah,
  // Lahrizi, 11/12/2026: « حساب البياسات خدمتك نتا » from the assistant).
  // Not while a photo is read: it holds the number's read.
  const furniture = readWait !== 'running' ? furnitureSize(input.message) : null;
  if (furniture) {
    const outcome = await handleTypedFurniture({
      db,
      config,
      waId,
      size: furniture,
      lang,
      now,
      deliverChoice: (text, buttons) => deliver(db, config, waId, text, 'drawing_proposal', buttons),
      accounts,
    });
    if (outcome !== 'fallback') return;
  }

  // Measurements typed (or said) instead of a photo: read like a sheet, the
  // plan card goes out. Nothing read: the assistant answers as before. After
  // a wait, the time left is counted as for a voice note.
  const budgeted = input.budgeted || readWait !== 'none';
  const timeLeft = (): number | null | undefined =>
    budgeted ? assistantBudgetMs(Date.now() - now.getTime()) : undefined;

  const typed = typedMeasurements(history, input.message);
  // A photo still being read holds the number's read: the typed read would only stay silent.
  const readTimeoutMs = readWait !== 'running' && looksLikeMeasurements(typed) ? timeLeft() : null;
  if (readTimeoutMs !== null) {
    const outcome = await handleTypedList({
      db,
      config,
      waId,
      text: typed,
      lang,
      now,
      deliver: (text, kind) => deliver(db, config, waId, text, kind),
      deliverImage: (link, _caption, kind, card) => deliverPicture(db, config, waId, link, kind, now, card),
      ...(readTimeoutMs !== undefined ? { readTimeoutMs } : {}),
      accounts,
      offerLogin: planOfferFor(db, config, waId, lang),
    });
    if (outcome !== 'fallback') return;
  }

  const redirect = config.handoffMode === 'redirect';
  const linkSent = redirect && (await advisorLinkSentLately(db, waId, now));
  const photoRead = await photoReadFor(db, waId, now, config.photoDailyCap, accounts);
  const account = accounts ? await accountFor(db, waId) : null;
  // A photo sent just before is still being read, or its read ended without a
  // plan (read again, or the pieces to type): its own answer is on the way (N,
  // 28/11/2026: « اوا » was promised the plan « in the next message », five
  // seconds after the read had failed). Only a real question gets an answer.
  const photoPending = readWait === 'running' || (readWait === 'done' && photoRead === null);
  // A photo sent just before already got its own answer: a text that only goes
  // with it stays unanswered (ismail, 28/11/2026: « ديبيتي. ليا » 3 s after his photo).
  const photoJustSent = !photoPending && (await photoSentJustBefore(db, waId, now));
  // Account mode: only a number with no account yet (its first sheet opens it with the free رصيد).
  const freeTry =
    !photoPending &&
    !photoJustSent &&
    (account ? account.linked === false && config.photoDailyCap > 0 : await canHaveFreeRead(db, config, waId, now));
  const timeoutMs = timeLeft();
  const answer =
    config.openrouterKey && timeoutMs !== null
      ? await askAssistant({
          history,
          message: input.message,
          model: config.model,
          apiKey: config.openrouterKey,
          handoffMode: config.handoffMode,
          photoRead,
          advisorLinkSent: linkSent,
          photoReading: photoPending,
          photoJustSent,
          allowSilence: photoPending || photoJustSent,
          freeTry,
          ...(account ? { account: { balance: account.balance } } : {}),
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
        })
      : null;

  // A message that came in while the assistant was writing answers both.
  if (answer && (await overtaken(db, waId, input.wamid))) return;
  // One that reaches us a moment late too (Said, 05/12/2026: two answers, the
  // first 3 s after his second message). Not for a voice note or after a
  // read wait: their time is counted (budgeted).
  if (answer && !budgeted && input.settleMs > 0) await sleep(lateCheckMs(input.settleMs));
  if (answer && !budgeted && (await overtaken(db, waId, input.wamid))) return;

  // Asked in other words to print the plan: the document itself. A photo still
  // being read brings its own plan and its 📄. No plan found: the account has it.
  if (answer?.print && accounts) {
    if (readWait === 'running' || (await sendLatestPlanPdf(db, config, waId, lang, now))) return;
    await sendLoginLink({ db, config, waId, profileName: null, lang, now });
    return;
  }

  // Asked in other words to open the account (« بغيت نشوف المشاريع ديالي »):
  // the link itself, which says it all (spec 2026-12-19-whatsapp-connexion).
  if (answer?.login && accounts) {
    await sendLoginLink({ db, config, waId, profileName: null, lang, now });
    return;
  }

  if (!answer) {
    // A price question still gets the prices (BADR LEKHAL, 28/11/2026: « Salam prix », the advisor's fallback only).
    if (isPricingQuestion(input.message)) {
      const tryLine = freeTry ? `\n${PRICING_TRY[lang]}` : '';
      await deliver(db, config, waId, `${COPY.pricing[lang]}${tryLine}`, 'fixed');
      return;
    }
    // A sign-up question still gets the way to sign up (Imad, 14/12/2026: « كفاش ندير حساب فابور »).
    if (isSignupQuestion(input.message)) {
      await deliver(db, config, waId, COPY.signup[lang], 'fixed');
      return;
    }
    const withLink = redirect && !linkSent;
    const text = withLink ? `${COPY.fallback[lang]}\n\n${COPY.redirect[lang]}` : COPY.fallback[lang];
    if (!(await deliver(db, config, waId, text, withLink ? ADVISOR_LINK_KIND : 'fixed'))) return;
    if (!redirect) await updateContact(db, waId, { handoffUntil: handoffDeadline(now) });
    return;
  }

  // Nothing to answer while the photo's own answer is on the way (allowSilence).
  if (answer.reply === '') return;
  // A reply that gives the advisor's number is that number's message: logged as such, never followed by it.
  const replyGivesLink = redirect && carriesAdvisorLink(answer.reply);
  if (!(await deliver(db, config, waId, answer.reply, replyGivesLink ? ADVISOR_LINK_KIND : 'assistant'))) return;
  if (!answer.handoff) return;
  if (redirect) {
    if (!linkSent && !replyGivesLink) await deliver(db, config, waId, COPY.redirect[lang], ADVISOR_LINK_KIND);
  } else {
    await updateContact(db, waId, { handoffUntil: handoffDeadline(now) });
  }
}

export async function GET(request: Request): Promise<Response> {
  const config = getWhatsAppConfig();
  if (!config) {
    console.error('[whatsapp] configuration absente');
    return new Response('Not found', { status: 404 });
  }

  const params = new URL(request.url).searchParams;
  const challenge = params.get('hub.challenge');
  if (params.get('hub.mode') === 'subscribe' && params.get('hub.verify_token') === config.verifyToken && challenge !== null) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(request: Request): Promise<Response> {
  const requestStartedAt = Date.now();
  const rawBody = await request.text();

  const config = getWhatsAppConfig();
  if (!config) {
    console.error('[whatsapp] configuration absente');
    return ok();
  }

  if (!verifySignature(rawBody, request.headers.get('x-hub-signature-256'), config.appSecret)) {
    return new Response('Invalid signature', { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return ok();
  }

  const events = parseWebhook(body, config.phoneNumberId);
  if (events.length === 0) return ok();
  const origin = new URL(request.url).origin;

  const adminConfig = getSupabaseAdminConfig(process.env);
  if (!adminConfig) {
    console.error('[whatsapp] supabase admin non configuré');
    return ok();
  }
  const db = createClient(adminConfig.url, adminConfig.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    try {
      if (event.type === 'echo') {
        await handleEcho(db, config, event);
        continue;
      }
      // Handled one after the other, a later message of this delivery is not
      // stored yet when this one checks for newer messages: look ahead here.
      const laterOfSameContact = events
        .slice(index + 1)
        .filter((later): later is InboundEvent => later.type === 'inbound' && later.waId === event.waId);
      const overtakenInBatch = laterOfSameContact.some((later) => answersItself({ kind: later.kind, body: later.text }));
      const photoInBatch = laterOfSameContact.some((later) => later.kind === 'image');
      await handleInbound(db, config, event, overtakenInBatch, origin, photoInBatch, laterOfSameContact.length > 0, requestStartedAt);
    } catch (error) {
      if (error instanceof WhatsAppTablesMissingError) {
        console.error('[whatsapp] migration 016 non appliquée');
        break;
      }
      console.error('[whatsapp] event failed', describeError(error));
    }
  }

  // At most once an hour, after the messages are answered: the owner is told
  // before the OpenRouter key runs out (09/12/2026, spent without warning).
  await checkOpenRouterBalance({ db });

  return ok();
}
