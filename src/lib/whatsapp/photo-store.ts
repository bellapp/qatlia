/**
 * The photo reads of the WhatsApp bot (public.whatsapp_photo_reads, migration
 * 019): who may have a photo read, and the pieces a link opens.
 *
 * A number gets one successful read, forever. The reservation is a 'reading'
 * row, and the partial unique index on wa_id (status reading or ok) is what
 * makes two photos sent together start only one read. A failed read frees
 * the number, up to MAX_FAILED_READS_PER_DAY; every read, failed or not,
 * counts against the day's cap, since each one called the vision model.
 *
 * A missing table (migration 019 not applied) reads as 'unavailable': the bot
 * then answers as before, and the 016 "tables missing" path is not involved.
 */

import { randomInt } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadPiece, ReadSheet } from '@/lib/vision/read-cut-list';
import { removePlanPictures } from '@/lib/whatsapp/plan-picture-store';
import { removePlanPdfs } from '@/lib/whatsapp/plan-pdf-store';
import { edgeLengthM } from '@/lib/whatsapp/edge-length';
import { accountBalance, ensureWhatsappAccount, type WhatsappAccount } from '@/lib/whatsapp/account';

/** A link, and what it holds, last this long: long enough to sign up, short enough not to be passed around. */
export const PHOTO_READ_TTL_HOURS = 24;
export const STALE_READING_MS = 2 * 60 * 1000;
export const MAX_FAILED_READS_PER_DAY = 3;
/**
 * A drawing or a photo of the furniture, answered « type the pieces », is no
 * bad photo: it does not count in MAX_FAILED_READS_PER_DAY (mohammed,
 * 20/12/2026: three drawings at 15:20, his real sheet at 20:41 never read).
 * Each one still called the models twice: this many failures of any kind shut it.
 */
export const MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY = 8;
/** What a drawing or a photo of the furniture leaves in details.notAList (photo.ts). */
const ANSWERED_NOT_A_LIST = new Set(['drawing', 'furniture']);
/**
 * Account mode: how many photos of a number are read at the same time, and how
 * many of those sent together may show no sheet before the others are left
 * unread (photoTurn; 22/12/2026, several photos of a mirror).
 */
export const PHOTOS_AT_ONCE = 3;

const TABLE = 'whatsapp_photo_reads';
const DAY_MS = 24 * 60 * 60 * 1000;
const UNIQUE_VIOLATION = '23505';
/** No l, o, 0 or 1: a code read aloud or retyped cannot be misread. */
const CODE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 10;

export interface PhotoSummary {
  pieceCount: number;
  lineCount: number;
  sheetsUsed: number;
  wastePercent: number;
  /** The panel the summary was computed on: the one read on the sheet, or the default. */
  sheet: ReadSheet;
  unplaced: number;
  /** True when no panel was written and a larger standard one was taken so the pieces fit (fittingPanel). */
  fitted?: true;
  /** Area of the plan's reusable offcuts (each at least 15 × 15 cm), in m². Absent on reads before 27/11/2026. */
  reusableM2?: number;
  /** The list was measurements typed here, not a photo (src/lib/whatsapp/typed-list.ts). Absent before 08/12/2026. */
  typed?: true;
  /** The edge banding the sheet marks, in metres, quantities counted (edgeLengthM). Absent when none, and before 12/12/2026. */
  edgeMeters?: number;
  /** The plan waits for an answer (comma-question.ts) and is the first of an account just made: its send says so. */
  newAccount?: true;
}

export type Reservation =
  /** `account`: the read is made for this account (account mode), and charged to it once planned. */
  | { status: 'reserved'; id: string; account?: WhatsappAccount }
  /** Account mode: no credit left to pay for this sheet. */
  | { status: 'no_credits' }
  /** `typed`: the read was measurements typed here, never a sheet (PHOTO_COPY.already). */
  | { status: 'already'; code: string | null; typed?: true }
  | { status: 'busy' }
  /** Account mode: PHOTOS_AT_ONCE photos of this number are being read; this one waits for its turn (photo-queue.ts). */
  | { status: 'queued' }
  /** Account mode: the photos sent with this one showed no sheet, and were answered; it is not read. */
  | { status: 'no_sheet_in_burst' }
  | { status: 'too_many_failures' }
  | { status: 'daily_cap' }
  | { status: 'unavailable' };

export interface PhotoDraft {
  pieces: ReadPiece[];
  sheet: ReadSheet;
}

interface DbError {
  code?: string;
  message?: string;
}

class PhotoTableMissing extends Error {}

const isMissingTable = (error: DbError) => error.code === 'PGRST205' || error.code === '42P01';

function check(error: DbError | null, action: string): void {
  if (!error) return;
  if (isMissingTable(error)) throw new PhotoTableMissing();
  throw new Error(`[whatsapp] photo store ${action} failed (${error.code ?? 'no code'}): ${error.message ?? 'unknown error'}`);
}

export function newPhotoCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

interface CurrentRow {
  id: string;
  status: 'reading' | 'ok';
  code: string | null;
  expires_at: string | null;
  created_at: string;
  summary?: { typed?: unknown } | null;
}

/**
 * Erases what expired reads still hold, so nothing outlives its 24 hours even
 * when its link is never opened again. Runs with each reservation; a failure
 * is logged and never blocks the photo at hand.
 */
async function purgeExpired(db: SupabaseClient, now: Date): Promise<void> {
  const { data, error } = await db
    .from(TABLE)
    .update({ pieces: null, sheet: null, summary: null })
    .lt('expires_at', now.toISOString())
    .not('pieces', 'is', null)
    .select('code');
  if (error && isMissingTable(error)) throw new PhotoTableMissing();
  if (error) console.error('[whatsapp] photo purge failed', error.code ?? 'no code');
  // Their stored plan pictures and PDFs go with them (plan-picture-store.ts, plan-pdf-store.ts).
  const codes = ((data ?? []) as Array<{ code: string | null }>).map((row) => row.code).filter((code): code is string => !!code);
  await removePlanPictures(db, codes);
  await removePlanPdfs(db, codes);
}

export interface ReserveOptions {
  /**
   * Pieces typed in a message: the drawings, furniture photos and other
   * images of the day do not count as failures (05/12/2026: a drawing is answered « type your
   * pieces here », the typed list must then go through).
   */
  typed?: boolean;
  /**
   * Account mode (migration 032, src/lib/whatsapp/account.ts): the number's
   * account is found or made, and its credits decide, not the free read.
   * `profileName`: the WhatsApp name, for an account made here.
   */
  account?: { profileName: string | null };
  /**
   * Account mode, a photo: since when the photos sent with it count
   * (photo.ts photoBurst). It then waits for its turn (photoTurn). Absent: the
   * photo is read whatever is running (a read again, a wait that ended).
   */
  burstSince?: Date;
}

/** `read`: now; `wait`: others first; `stop`: the photos sent with it showed no sheet. */
export type PhotoTurn = 'read' | 'wait' | 'stop';

interface TurnRow {
  id: string;
  status: string;
  created_at: string;
  summary: { failure?: unknown; details?: { notAList?: unknown; proposal?: unknown; sameSheet?: unknown; noCredits?: unknown } | null } | null;
}

/** A sheet, or a drawing whose pieces were proposed: the photos sent with it are worth reading. */
function showedASheet(row: TurnRow): boolean {
  if (row.status === 'ok') return true;
  const details = row.summary?.details;
  if (details?.proposal || details?.sameSheet || details?.noCredits) return true;
  return /^(too many pieces|nothing fits)/.test(String(row.summary?.failure ?? ''));
}

/**
 * Looked at, and no sheet on it. A read stopped on our side says nothing of the
 * photo; nor does « read unreadable » alone: a list badly taken (classifyImage).
 */
function showedNoSheet(row: TurnRow): boolean {
  if (row.status !== 'failed' || showedASheet(row)) return false;
  return typeof row.summary?.details?.notAList === 'string' || String(row.summary?.failure ?? '').startsWith('example sheet');
}

/**
 * PHOTOS_AT_ONCE photos at a time. While none sent together showed a sheet,
 * those being read and those that showed none share that number: the next ones
 * wait to know, and stop once that many showed none. `ownId`: the reading row
 * just inserted. Requests side by side all see a free turn before inserting,
 * so each checks its rank after (the oldest rows keep their turn).
 */
export async function photoTurn(db: SupabaseClient, waId: string, burstSince: Date, now: Date, ownId?: string): Promise<PhotoTurn> {
  const fresh = now.getTime() - STALE_READING_MS;
  const found = await db
    .from(TABLE)
    .select('id, status, created_at, summary')
    .eq('wa_id', waId)
    .gte('created_at', new Date(Math.min(fresh, burstSince.getTime())).toISOString());
  check(found.error, 'photo turn');
  const rows = (found.data ?? []) as TurnRow[];
  const together = rows.filter((row) => Date.parse(row.created_at) >= burstSince.getTime());
  const sheet = together.some(showedASheet);
  const without = together.filter(showedNoSheet).length;
  if (!sheet && without >= PHOTOS_AT_ONCE) return 'stop';

  const turns = sheet ? PHOTOS_AT_ONCE : PHOTOS_AT_ONCE - without;
  const running = rows
    .filter((row) => row.status === 'reading' && Date.parse(row.created_at) > fresh)
    .sort((a, b) => (a.created_at === b.created_at ? (a.id < b.id ? -1 : 1) : a.created_at < b.created_at ? -1 : 1));
  const rank = ownId === undefined ? running.length : running.findIndex((row) => row.id === ownId);
  return rank < turns ? 'read' : 'wait';
}

/** The typed lists an earlier credit left (migration 031); 0 when unknown. */
async function typedListsLeft(db: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await db.from('typed_list_allowances').select('lists_left').eq('user_id', userId).maybeSingle();
  if (error) return 0;
  const left = (data as { lists_left?: unknown } | null)?.lists_left;
  return typeof left === 'number' ? left : 0;
}

/** The failed reads of the day, with when and why each one failed. */
const FAILURE_COLUMNS = 'id, created_at, notAList:summary->details->>notAList';

/**
 * The photo read shut for the day: 3 sheets unreadable (or other images), or
 * MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY failures of any kind. A typed list
 * calls no model and is never stopped here (the callers skip it).
 * `burstSince`: the failures of the photos sent with this one are photoTurn's
 * to judge (a sheet among 3 other images: the rest is read); they count here
 * in the second limit only.
 */
function tooManyFailures(rows: unknown, burstSince?: Date): boolean {
  const failures = Array.isArray(rows) ? (rows as { notAList?: unknown; created_at?: unknown }[]) : [];
  const sentTogether = (at: unknown) => burstSince !== undefined && typeof at === 'string' && Date.parse(at) >= burstSince.getTime();
  const bad = failures.filter(
    (row) => !sentTogether(row.created_at) && !(typeof row.notAList === 'string' && ANSWERED_NOT_A_LIST.has(row.notAList)),
  );
  return bad.length >= MAX_FAILED_READS_PER_DAY || failures.length >= MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY;
}

/**
 * Account mode: as many reads as the credits pay for, side by side (032 drops
 * the « one read per number » index). The caps of the day stay; a sheet sent
 * again (`details.sameSheet`, plan-answer.ts) is no failure. The account is
 * made only once the caps let the read through.
 */
async function reserveForAccount(
  db: SupabaseClient,
  waId: string,
  now: Date,
  dailyCap: number,
  options: ReserveOptions & { account: { profileName: string | null } },
): Promise<Reservation> {
  await purgeExpired(db, now);
  // A read that never finished (the function was stopped) is a failure.
  const stale = await db
    .from(TABLE)
    .update({ status: 'failed' })
    .eq('wa_id', waId)
    .eq('status', 'reading')
    .lt('created_at', new Date(now.getTime() - STALE_READING_MS).toISOString());
  check(stale.error, 'stale reads');

  // First of all: photos left unread because those sent with them showed no
  // sheet get no other answer (« type your measurements ») than theirs.
  const burstSince = options.typed ? undefined : options.burstSince;
  if (burstSince) {
    const turn = await photoTurn(db, waId, burstSince, now);
    if (turn === 'stop') return { status: 'no_sheet_in_burst' };
    if (turn === 'wait') return { status: 'queued' };
  }

  const since = new Date(now.getTime() - DAY_MS).toISOString();
  if (!options.typed) {
    const failures = await db
      .from(TABLE)
      .select(FAILURE_COLUMNS)
      .eq('wa_id', waId)
      .eq('status', 'failed')
      .gte('created_at', since)
      .is('summary->details->>sameSheet', null)
      // Refused at the charge (an album at balance 1, plan-answer.ts): no failure,
      // else the number stays shut a day after recharging.
      .is('summary->details->>noCredits', null)
      .limit(MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY);
    check(failures.error, 'failures');
    if (tooManyFailures(failures.data, burstSince)) return { status: 'too_many_failures' };
  }

  const today = await db.from(TABLE).select('id').gte('created_at', since).limit(dailyCap);
  check(today.error, 'daily count');
  if ((today.data ?? []).length >= dailyCap) return { status: 'daily_cap' };

  let account: WhatsappAccount;
  try {
    account = await ensureWhatsappAccount(db, waId, options.account.profileName);
    const balance = await accountBalance(db, account.userId);
    if (balance < 1 && !(options.typed && (await typedListsLeft(db, account.userId)) > 0)) return { status: 'no_credits' };
  } catch (error) {
    console.error('[whatsapp] account unavailable', error instanceof Error ? error.message : 'unknown error');
    return { status: 'unavailable' };
  }

  const inserted = await db.from(TABLE).insert({ wa_id: waId, status: 'reading', user_id: account.userId }).select('id').single();
  check(inserted.error, 'reserve');
  const id = (inserted.data as { id?: unknown } | null)?.id;
  if (typeof id !== 'string') throw new Error('[whatsapp] photo store reserve returned no id');

  if (burstSince) {
    const turn = await photoTurn(db, waId, burstSince, now, id);
    if (turn !== 'read') {
      // Deleted, never failed: a photo not read counts in no limit of the day.
      const given = await db.from(TABLE).delete().eq('id', id).eq('status', 'reading');
      if (!given.error) return { status: turn === 'stop' ? 'no_sheet_in_burst' : 'queued' };
      console.error('[whatsapp] photo turn not given back, the photo is read', given.error.code ?? 'no code');
    }
  }
  return { status: 'reserved', id, account };
}

async function reserve(db: SupabaseClient, waId: string, now: Date, dailyCap: number, options: ReserveOptions): Promise<Reservation> {
  await purgeExpired(db, now);
  const current = await db
    .from(TABLE)
    .select('id, status, code, expires_at, created_at, summary')
    .eq('wa_id', waId)
    .in('status', ['reading', 'ok']);
  check(current.error, 'current read');
  for (const row of (current.data ?? []) as CurrentRow[]) {
    if (row.status === 'ok') {
      const valid = row.code && row.expires_at && Date.parse(row.expires_at) > now.getTime();
      const already: Reservation = { status: 'already', code: valid ? row.code : null };
      return row.summary?.typed === true ? { ...already, typed: true } : already;
    }
    if (now.getTime() - Date.parse(row.created_at) < STALE_READING_MS) return { status: 'busy' };
    // A read that never finished (the function was stopped): it frees the number.
    const stale = await db.from(TABLE).update({ status: 'failed' }).eq('id', row.id);
    check(stale.error, 'stale read');
  }

  const since = new Date(now.getTime() - DAY_MS).toISOString();
  if (!options.typed) {
    const failures = await db
      .from(TABLE)
      .select(FAILURE_COLUMNS)
      .eq('wa_id', waId)
      .eq('status', 'failed')
      .gte('created_at', since)
      .limit(MAX_FAILED_READS_WITH_DRAWINGS_PER_DAY);
    check(failures.error, 'failures');
    if (tooManyFailures(failures.data)) return { status: 'too_many_failures' };
  }

  const today = await db.from(TABLE).select('id').gte('created_at', since).limit(dailyCap);
  check(today.error, 'daily count');
  if ((today.data ?? []).length >= dailyCap) return { status: 'daily_cap' };

  const inserted = await db.from(TABLE).insert({ wa_id: waId, status: 'reading' }).select('id').single();
  if (inserted.error?.code === UNIQUE_VIOLATION) return { status: 'busy' };
  check(inserted.error, 'reserve');
  const id = (inserted.data as { id?: unknown } | null)?.id;
  if (typeof id !== 'string') throw new Error('[whatsapp] photo store reserve returned no id');
  return { status: 'reserved', id };
}

/** Reserves this number's photo read, or says why not. Throws only on an unexpected database error. */
export async function reservePhotoRead(
  db: SupabaseClient,
  waId: string,
  now: Date,
  dailyCap: number,
  options: ReserveOptions = {},
): Promise<Reservation> {
  if (dailyCap <= 0) return { status: 'daily_cap' };
  try {
    if (options.account) return await reserveForAccount(db, waId, now, dailyCap, { ...options, account: options.account });
    return await reserve(db, waId, now, dailyCap, options);
  } catch (error) {
    if (error instanceof PhotoTableMissing) return { status: 'unavailable' };
    throw error;
  }
}

export async function completePhotoRead(
  db: SupabaseClient,
  id: string,
  result: { code: string; pieces: ReadPiece[]; sheet: ReadSheet | null; summary: PhotoSummary; now: Date },
): Promise<void> {
  const { error } = await db
    .from(TABLE)
    .update({
      status: 'ok',
      code: result.code,
      pieces: result.pieces,
      sheet: result.sheet,
      summary: result.summary,
      expires_at: new Date(result.now.getTime() + PHOTO_READ_TTL_HOURS * 60 * 60 * 1000).toISOString(),
    })
    .eq('id', id);
  check(error, 'complete');
}

/** `failure`: why, and after how long (the platform logs are kept only for minutes). Nothing about the sheet. */
/**
 * Marks a read failed, which frees the number. `details` (the read's
 * diagnosis, the attempt, the WhatsApp media id) stays with the row so the
 * owner can tell why the sheet was not read: the platform logs last minutes.
 */
export async function failPhotoRead(
  db: SupabaseClient,
  id: string,
  failure?: { reason: string; ms: number; details?: Record<string, unknown> },
): Promise<void> {
  const summary = failure
    ? { failure: failure.reason, ms: failure.ms, ...(failure.details ? { details: failure.details } : {}) }
    : null;
  const { error } = await db
    .from(TABLE)
    .update({ status: 'failed', ...(summary ? { summary } : {}) })
    .eq('id', id);
  check(error, 'fail');
}

interface DraftRow {
  id: string;
  pieces: ReadPiece[] | null;
  summary: { sheet?: ReadSheet } | null;
  expires_at: string | null;
  opened_at: string | null;
}

/**
 * The pieces and the panel a link opens; 'expired' once its 24 hours are over
 * (its content is then purged); null for an unknown code or a missing table.
 * `markOpened: false` (a link preview fetch) leaves `opened_at` as it is.
 */
export async function openPhotoDraft(
  db: SupabaseClient,
  code: string,
  now: Date,
  options: { markOpened?: boolean } = {},
): Promise<PhotoDraft | 'expired' | null> {
  const markOpened = options.markOpened ?? true;
  try {
    const found = await db.from(TABLE).select('id, pieces, summary, expires_at, opened_at').eq('code', code).maybeSingle();
    check(found.error, 'open');
    const row = found.data as DraftRow | null;
    if (!row) return null;

    const sheet = row.summary?.sheet;
    const expired = !row.expires_at || Date.parse(row.expires_at) <= now.getTime();
    if (expired || !Array.isArray(row.pieces) || !sheet) {
      if (row.pieces !== null) {
        const purge = await db.from(TABLE).update({ pieces: null, sheet: null, summary: null }).eq('id', row.id);
        check(purge.error, 'purge');
      }
      return 'expired';
    }

    if (markOpened && row.opened_at === null) {
      const opened = await db.from(TABLE).update({ opened_at: now.toISOString() }).eq('id', row.id).is('opened_at', null);
      check(opened.error, 'opened');
    }
    return { pieces: row.pieces, sheet };
  } catch (error) {
    if (error instanceof PhotoTableMissing) return null;
    throw error;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The read a 📄 button names (src/lib/whatsapp/plan-pdf.ts), only if it is
 * this number's: its current code (a plan made again on another panel has a
 * new one) and what its plan needs. 'expired' once its 24 hours are over or
 * its pieces purged; null when there is no such read for this number. Read
 * only: the purge stays openPhotoDraft's and purgeExpired's.
 */
export async function readForPdf(
  db: SupabaseClient,
  waId: string,
  readId: string,
  now: Date,
): Promise<{ code: string; draft: PhotoDraft } | 'expired' | null> {
  if (!UUID.test(readId)) return null;
  try {
    const found = await db
      .from(TABLE)
      .select('id, code, pieces, summary, expires_at')
      .eq('id', readId)
      .eq('wa_id', waId)
      .eq('status', 'ok')
      .maybeSingle();
    check(found.error, 'pdf read');
    const row = found.data as { code: string | null; pieces: ReadPiece[] | null; summary: { sheet?: ReadSheet } | null; expires_at: string | null } | null;
    if (!row) return null;
    const sheet = row.summary?.sheet;
    const expired = !row.expires_at || Date.parse(row.expires_at) <= now.getTime();
    if (expired || !row.code || !Array.isArray(row.pieces) || !sheet) return 'expired';
    return { code: row.code, draft: { pieces: row.pieces, sheet } };
  } catch (error) {
    if (error instanceof PhotoTableMissing) return null;
    throw error;
  }
}

/** The edge banding of a read's pieces (src/lib/whatsapp/edge-length.ts), where the reads are. */
export { edgeLengthM };

/**
 * The last sheet this number sent that the bot read: its piece count, and its
 * code while the link is valid (null once expired). For the assistant, which
 * asked again for a sheet it had read (anas, 21/11/2026). Null when none was read.
 */
export async function latestPhotoRead(
  db: SupabaseClient,
  waId: string,
  now: Date,
): Promise<{ pieceCount: number; code: string | null; edgeMeters?: number } | null> {
  const found = await db
    .from(TABLE)
    .select('code, expires_at, summary, pieces')
    .eq('wa_id', waId)
    .eq('status', 'ok')
    .order('created_at', { ascending: false })
    .limit(1);
  check(found.error, 'latest read');
  const row = ((found.data ?? []) as Array<{
    code: string | null;
    expires_at: string | null;
    summary: { pieceCount?: unknown } | null;
    pieces?: ReadPiece[] | null;
  }>)[0];
  if (!row) return null;
  const valid = row.code && row.expires_at && Date.parse(row.expires_at) > now.getTime();
  const pieceCount = typeof row.summary?.pieceCount === 'number' ? row.summary.pieceCount : 0;
  // Pieces purged (or never stored): the length is unknown, never 0.
  const edgeMeters = Array.isArray(row.pieces) ? edgeLengthM(row.pieces) : undefined;
  return { pieceCount, code: valid ? row.code : null, ...(edgeMeters !== undefined ? { edgeMeters } : {}) };
}

/**
 * The id of the last sheet this number sent that the bot read, for « Pdf »
 * typed instead of tapped (plan-pdf.ts sendPlanPdf, which says so when the
 * plan has expired). Null when none was read.
 */
export async function latestReadId(db: SupabaseClient, waId: string): Promise<string | null> {
  const found = await db
    .from(TABLE)
    .select('id')
    .eq('wa_id', waId)
    .eq('status', 'ok')
    .order('created_at', { ascending: false })
    .limit(1);
  check(found.error, 'latest read id');
  return ((found.data ?? []) as Array<{ id: string }>)[0]?.id ?? null;
}

/** How long a piece list proposed from a drawing waits for its « ✅ ». */
const PROPOSAL_HOURS = 24;

/**
 * The piece list proposed from a drawing (src/lib/whatsapp/photo.ts keeps it in
 * the failed read's details) and when: only the number's newest failed read of
 * the last 24 hours counts, so a later failed photo replaces it.
 */
export async function latestDrawingProposal(
  db: SupabaseClient,
  waId: string,
  now: Date,
): Promise<{ pieces: ReadPiece[]; at: Date } | null> {
  const found = await db
    .from(TABLE)
    .select('created_at, summary')
    .eq('wa_id', waId)
    .eq('status', 'failed')
    // A sheet sent again (account mode, plan-answer.ts) is not the person's last word.
    .is('summary->details->>sameSheet', null)
    // Nor a read refused for credit: the list waiting for its « ✅ » stays.
    .is('summary->details->>noCredits', null)
    .gte('created_at', new Date(now.getTime() - PROPOSAL_HOURS * 60 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1);
  check(found.error, 'latest proposal');
  const row = ((found.data ?? []) as Array<{ created_at: string; summary: { details?: { proposal?: unknown } } | null }>)[0];
  const proposal = row?.summary?.details?.proposal;
  if (!row || !Array.isArray(proposal) || proposal.length === 0) return null;
  return { pieces: proposal as ReadPiece[], at: new Date(row.created_at) };
}

/** A read whose plan can be made again on another panel: its pieces, and the panel of its current plan. */
export interface PlannedRead {
  id: string;
  code: string;
  pieces: ReadPiece[];
  panel: ReadSheet;
  /** The panel the plan was given (written on the sheet, or typed); null when a standard one was taken. */
  stated: ReadSheet | null;
  /** The list was measurements typed here, not a photo. */
  typed: boolean;
  /** When the read began: a list sent soon after is merged into it (src/lib/whatsapp/follow-up.ts). */
  createdAt: Date;
  /** The plan's summary, to send the same plan again (account mode: the same sheet sent again). */
  summary: PhotoSummary;
}

/** A positive size on both sides, as the reads store it; null for anything else. */
function storedPanel(value: unknown): ReadSheet | null {
  if (!value || typeof value !== 'object') return null;
  const { height, width } = value as { height?: unknown; width?: unknown };
  return typeof height === 'number' && typeof width === 'number' && height > 0 && width > 0 ? { height, width } : null;
}

const PLANNED_COLUMNS = 'id, code, expires_at, created_at, pieces, sheet, summary';

interface PlannedRow {
  id: string;
  code: string | null;
  expires_at: string | null;
  created_at?: string | null;
  pieces: ReadPiece[] | null;
  sheet?: unknown;
  summary: { sheet?: ReadSheet; typed?: unknown } | null;
}

/** Null when there is no read, it expired, or its pieces were purged. */
function toPlannedRead(row: PlannedRow | null | undefined, now: Date): PlannedRead | null {
  if (!row || !row.code || !row.expires_at || Date.parse(row.expires_at) <= now.getTime()) return null;
  const panel = row.summary?.sheet;
  if (!Array.isArray(row.pieces) || !panel) return null;
  // A read with no known start counts as old: nothing is merged into it.
  const createdAt = new Date(row.created_at ? Date.parse(row.created_at) : 0);
  return {
    id: row.id,
    code: row.code,
    pieces: row.pieces,
    panel,
    stated: storedPanel(row.sheet),
    typed: row.summary?.typed === true,
    createdAt,
    summary: row.summary as PhotoSummary,
  };
}

/** This number's read with this id (a button names it, comma-question.ts), as plannedPhotoRead gives the last one. */
export async function plannedReadById(db: SupabaseClient, waId: string, readId: string, now: Date): Promise<PlannedRead | null> {
  if (!UUID.test(readId)) return null;
  const found = await db.from(TABLE).select(PLANNED_COLUMNS).eq('id', readId).eq('wa_id', waId).eq('status', 'ok').maybeSingle();
  check(found.error, 'planned read by id');
  return toPlannedRead(found.data as PlannedRow | null, now);
}

/**
 * The number's read while its link is valid, with what a new plan needs; null
 * when there is none, it expired, or its pieces were purged. For a panel size
 * typed after the plan (src/lib/whatsapp/panel-change.ts), and for a list sent
 * soon after it (src/lib/whatsapp/follow-up.ts).
 */
export async function plannedPhotoRead(db: SupabaseClient, waId: string, now: Date): Promise<PlannedRead | null> {
  const found = await db
    .from(TABLE)
    .select(PLANNED_COLUMNS)
    .eq('wa_id', waId)
    .eq('status', 'ok')
    .order('created_at', { ascending: false })
    .limit(1);
  check(found.error, 'planned read');
  return toPlannedRead(((found.data ?? []) as PlannedRow[])[0], now);
}

/**
 * The same read planned again: on another panel, or with a list sent soon
 * after its plan (`pieces`, src/lib/whatsapp/follow-up.ts). A new code (the
 * old link and its stored picture would show the old plan from caches), the
 * panel and the summary; its expiry stays. Only while the read still has
 * `previousCode`: false when it changed meanwhile, and nothing is touched.
 */
export async function replanPhotoRead(
  db: SupabaseClient,
  id: string,
  change: { previousCode: string; code: string; sheet: ReadSheet | null; summary: PhotoSummary; pieces?: ReadPiece[] },
): Promise<boolean> {
  const { data, error } = await db
    .from(TABLE)
    .update({ code: change.code, sheet: change.sheet, summary: change.summary, ...(change.pieces ? { pieces: change.pieces } : {}) })
    .eq('id', id)
    .eq('code', change.previousCode)
    .select('id');
  check(error, 'replan');
  if ((data ?? []).length === 0) return false;
  await removePlanPictures(db, [change.previousCode]);
  await removePlanPdfs(db, [change.previousCode]);
  return true;
}

/** The number's read, whatever its age: its code once set, even expired (src/lib/whatsapp/urgent.ts). */
export interface ServedRead {
  id: string;
  code: string | null;
}

export async function servedRead(db: SupabaseClient, waId: string): Promise<ServedRead | null> {
  const found = await db.from(TABLE).select('id, code').eq('wa_id', waId).eq('status', 'ok').limit(1);
  check(found.error, 'served read');
  return ((found.data ?? []) as ServedRead[])[0] ?? null;
}

/**
 * Another sheet in the place of the number's read (src/lib/whatsapp/urgent.ts):
 * a new code with 24 hours of its own, as if read `now`. The old link stops
 * working and its picture is removed. False when the number has no such read.
 */
export async function replacePhotoRead(
  db: SupabaseClient,
  id: string,
  change: { previousCode: string | null; code: string; sheet: ReadSheet | null; summary: PhotoSummary; pieces: ReadPiece[]; now: Date },
): Promise<boolean> {
  const { data, error } = await db
    .from(TABLE)
    .update({
      code: change.code,
      pieces: change.pieces,
      sheet: change.sheet,
      summary: change.summary,
      created_at: change.now.toISOString(),
      expires_at: new Date(change.now.getTime() + PHOTO_READ_TTL_HOURS * 60 * 60 * 1000).toISOString(),
      opened_at: null,
    })
    .eq('id', id)
    .eq('status', 'ok')
    .select('id');
  check(error, 'replace');
  if ((data ?? []).length === 0) return false;
  if (change.previousCode) {
    await removePlanPictures(db, [change.previousCode]);
    await removePlanPdfs(db, [change.previousCode]);
  }
  return true;
}

/**
 * Whether a read of this number started less than STALE_READING_MS ago and
 * has not ended: a message sent meanwhile waits for it (src/lib/whatsapp/read-wait.ts).
 */
export async function photoReadRunning(db: SupabaseClient, waId: string, now: Date): Promise<boolean> {
  const found = await db
    .from(TABLE)
    .select('id')
    .eq('wa_id', waId)
    .eq('status', 'reading')
    .gt('created_at', new Date(now.getTime() - STALE_READING_MS).toISOString())
    .limit(1);
  check(found.error, 'running read');
  return (found.data ?? []).length > 0;
}
