import type { DraftWriteResult } from '@/lib/atelier-draft';

/**
 * « A new version is available » (owner, 28/12/2026). The app left open on a
 * phone keeps the version it was opened with; a banner offers the new one. The
 * page is reloaded by the person's click only, and never at the cost of the job
 * on screen (src/components/AppUpdateBanner.tsx).
 */

/** The commit this page was built from; empty on a local build, where nothing is offered. */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? '';

export function isNewVersion(current: string, live: string | null): boolean {
  return current !== '' && !!live && live !== current;
}

/** The pages of the app. Not the shop window, nor a payment or a sign-in, which a reload would undo. */
const UPDATE_PAGES = ['/atelier', '/history', '/panels', '/account'];

export function isUpdatePage(pathname: string): boolean {
  return UPDATE_PAGES.some((root) => pathname === root || pathname.startsWith(`${root}/`));
}

type FetchLike = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>;

/** The version in production, or null when it cannot be known. Never throws. */
export async function fetchLiveVersion(fetchImpl: FetchLike): Promise<string | null> {
  try {
    const res = await fetchImpl('/api/version', { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const version = (body as { version?: unknown } | null)?.version;
    return typeof version === 'string' && version !== '' ? version : null;
  } catch {
    return null;
  }
}

/** The job a reload would lose, said by the page that shows it (the atelier). */
export interface WorkOnScreen {
  /** A photo being read, a plan being computed, a save on its way… */
  isBusy: () => boolean;
  save: () => DraftWriteResult;
}

let workOnScreen: WorkOnScreen | null = null;

/** Returns what takes the job away again, when its page closes. */
export function setWorkOnScreen(work: WorkOnScreen): () => void {
  workOnScreen = work;
  return () => {
    if (workOnScreen === work) workOnScreen = null;
  };
}

export const hasWorkOnScreen = (): boolean => workOnScreen !== null;

export const updateWaits = (): boolean => workOnScreen?.isBusy() ?? false;

export type UpdateOutcome = 'reloading' | 'waiting' | 'offline' | 'not-kept';

/**
 * Keeps the job, then reloads. The page stays as it is without a connection (the
 * reload would show the offline screen) and when the job cannot be kept whole:
 * a plan left out would have to be computed again.
 */
export async function applyUpdate({ fetchImpl, reload }: { fetchImpl: FetchLike; reload: () => void }): Promise<UpdateOutcome> {
  if (updateWaits()) return 'waiting';
  if ((await fetchLiveVersion(fetchImpl)) === null) return 'offline';
  // Something may have started meanwhile.
  if (updateWaits()) return 'waiting';
  if (workOnScreen && workOnScreen.save() !== 'full') return 'not-kept';
  reload();
  return 'reloading';
}
