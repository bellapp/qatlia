/**
 * The browser an account is opened in, so the back office can show accounts
 * that share one (owner, 31/12/2026; migration 034). It changes no credit and
 * blocks nobody.
 *
 * The mark is a random id in a cookie, set by POST /api/device once an account
 * is open: a visitor who never signs in gets none. It says nothing about the
 * machine, and a private window or another browser is another device. The
 * privacy policy describes it (src/i18n/messages/legal).
 *
 * Pure module: no env, no I/O.
 */

export const DEVICE_COOKIE = 'qatlia-device';

/** 13 months, renewed at each visit; migration 034 deletes a row unseen for as long. */
export const DEVICE_COOKIE_MAX_AGE_S = 395 * 24 * 60 * 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The Set-Cookie value. HttpOnly: only the server reads it. */
export function deviceCookie(deviceId: string, secure: boolean): string {
  return `${DEVICE_COOKIE}=${deviceId}; Path=/; Max-Age=${DEVICE_COOKIE_MAX_AGE_S}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** The device id of a Cookie header, or null when absent or not one of ours. */
export function readDeviceCookie(header: string | null | undefined): string | null {
  for (const part of (header ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1 || part.slice(0, separator).trim() !== DEVICE_COOKIE) continue;
    const value = part.slice(separator + 1).trim().toLowerCase();
    return UUID.test(value) ? value : null;
  }
  return null;
}

/** Where the browser remembers the account it last reported, and the day. */
export const DEVICE_REPORT_KEY = 'qatlia-device-report';

/** One report a day per account is enough; a change of account is a new report. */
export function deviceReportStamp(userId: string, now: number): string {
  return `${userId}:${new Date(now).toISOString().slice(0, 10)}`;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Reports the open account to `send`, at most once a day for the same account,
 * one report at a time. An account that opens while another is being reported
 * is reported next: signing out and into a second account without reloading
 * the page is the very case to see. A failed report is tried again later.
 */
export function createDeviceReporter(send: () => Promise<boolean>, storage: () => StorageLike | null, now: () => number = Date.now) {
  let running: Promise<void> | null = null;
  let current: string | null = null;
  let sent: string | null = null;

  const known = (stamp: string): boolean => {
    if (sent === stamp) return true;
    try {
      return storage()?.getItem(DEVICE_REPORT_KEY) === stamp;
    } catch {
      return false;
    }
  };

  const run = async () => {
    let tried: string | null = null;
    while (current) {
      const stamp = deviceReportStamp(current, now());
      if (stamp === tried || known(stamp)) return;
      tried = stamp;
      let ok = false;
      try {
        ok = await send();
      } catch {
        // Offline: the next page tries again.
      }
      // The session may have changed while the request was out: which account
      // it reported is then unknown, so nothing is remembered and the loop
      // reports the one open now.
      if (!ok || !current || deviceReportStamp(current, now()) !== stamp) continue;
      sent = stamp;
      try {
        storage()?.setItem(DEVICE_REPORT_KEY, stamp);
      } catch {
        // Storage blocked: remembered for this page only.
      }
    }
  };

  return (userId: string | null): Promise<void> => {
    current = userId;
    if (!running) {
      running = run().finally(() => {
        running = null;
      });
    }
    return running;
  };
}
