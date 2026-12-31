import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingMigration } from './db';

/**
 * The other accounts opened on the same devices as some clients (migration
 * 034). A hint, not a proof: a workshop's computer may serve several people.
 * Server-only.
 */

export interface SharedDeviceAccount {
  id: string;
  email: string | null;
  fullName: string | null;
  signedUpAt: string | null;
  /** When that account was last open on a device of the client. */
  seenAt: string | null;
}

export type SharedDevicesResult =
  | { status: 'ok'; byUser: Map<string, SharedDeviceAccount[]> }
  | { status: 'unavailable' }
  | { status: 'error' };

const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export async function getSharedDevices(db: SupabaseClient, userIds: string[]): Promise<SharedDevicesResult> {
  const byUser = new Map<string, SharedDeviceAccount[]>();
  if (userIds.length === 0) return { status: 'ok', byUser };
  try {
    const { data, error } = await db.rpc('admin_shared_devices', { p_user_ids: userIds });
    if (error) {
      if (isMissingMigration(error)) return { status: 'unavailable' };
      console.error('admin_shared_devices failed:', error.message);
      return { status: 'error' };
    }
    for (const row of (Array.isArray(data) ? data : []) as Record<string, unknown>[]) {
      const userId = str(row.user_id);
      const id = str(row.other_id);
      if (!userId || !id) continue;
      const account = {
        id,
        email: str(row.other_email),
        fullName: str(row.other_name),
        signedUpAt: str(row.other_signed_up_at),
        seenAt: str(row.other_seen_at),
      };
      byUser.set(userId, [...(byUser.get(userId) ?? []), account]);
    }
    return { status: 'ok', byUser };
  } catch (error) {
    console.error('admin_shared_devices failed:', error instanceof Error ? error.message : 'unknown');
    return { status: 'error' };
  }
}

/** « Même appareil que x@gmail.com », « … et 2 autres »; null when no other account shares one. */
export function sharedDeviceLabel(accounts: readonly SharedDeviceAccount[] | undefined): string | null {
  if (!accounts || accounts.length === 0) return null;
  const [first] = accounts;
  const others = accounts.length - 1;
  const name = first.email ?? first.fullName ?? first.id;
  return `Même appareil que ${name}${others > 0 ? ` et ${others} autre${others > 1 ? 's' : ''}` : ''}`;
}
