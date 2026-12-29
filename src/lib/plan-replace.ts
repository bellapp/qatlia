/**
 * Whether a run or a direction may take the place of the plan on screen, now
 * that a plan can hold work done by hand (« Modifier à la main »). Every way
 * to a new plan asks here. Pure module.
 */

/**
 * The plan key of an edited plan whose automatic one is to be calculated
 * again: no list gives it, so the notice above the plan shows, with its button.
 */
export const BACK_TO_AUTOMATIC_KEY = 'back-to-automatic';

/**
 * 'ask': the artisan says yes first; 'refuse': not now, nothing is said.
 * `fromPhoto`: the run starts on its own after a photo, nobody asked for it.
 */
export function replaceStep({ editing, edited, confirmed, fromPhoto }: {
  /** The mode is open. */
  editing: boolean;
  /** The plan on screen was changed by hand. */
  edited: boolean;
  /** The artisan said yes. */
  confirmed: boolean;
  fromPhoto: boolean;
}): 'go' | 'ask' | 'refuse' {
  if (editing) return 'refuse';
  if (!edited || confirmed) return 'go';
  return fromPhoto ? 'refuse' : 'ask';
}
