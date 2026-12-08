import { roundCurrency } from '@/lib/costing';

// Half panel: a workshop can end a cutting plan with half a panel instead of a
// whole one. Pure geometry, price and count; the packer imports this module,
// never the other way round.

export const HALF_CUTS = ['horizontal', 'vertical'] as const;
export type HalfCut = (typeof HALF_CUTS)[number];

export function isHalfCut(value: unknown): value is HalfCut {
  return typeof value === 'string' && (HALF_CUTS as readonly string[]).includes(value);
}

function roundSize(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Size of the half panel, in the panel's own typed orientation.
 * The panel is read standing up (the long side is the height, whatever way it
 * was typed). 'vertical' halves the width and keeps the long side;
 * 'horizontal' halves the height. The blade is taken off before halving.
 *
 * A handle (J) panel is not turned: its profiles run along the typed height,
 * so 'horizontal' halves the typed height and 'vertical' the typed width,
 * whichever side is the longer.
 */
export function halfPanelSize(
  sheet: { width: number; height: number; kerf?: number; hasHandleProfile?: boolean },
  cut: HalfCut,
): { width: number; height: number } {
  const kerf = sheet.kerf ?? 0;
  if (sheet.hasHandleProfile) {
    return cut === 'vertical'
      ? { width: roundSize((sheet.width - kerf) / 2), height: roundSize(sheet.height) }
      : { width: roundSize(sheet.width), height: roundSize((sheet.height - kerf) / 2) };
  }
  const lyingDown = sheet.width > sheet.height;
  const standingHeight = lyingDown ? sheet.width : sheet.height;
  const standingWidth = lyingDown ? sheet.height : sheet.width;

  const halved =
    cut === 'vertical'
      ? { width: roundSize((standingWidth - kerf) / 2), height: roundSize(standingHeight) }
      : { width: roundSize(standingWidth), height: roundSize((standingHeight - kerf) / 2) };

  return lyingDown ? { width: halved.height, height: halved.width } : halved;
}

export function halfPanelPrice(fullPanelPrice: number): number {
  return roundCurrency(fullPanelPrice / 2);
}

/** Whole panels plus the half: the half takes the place of the last sheet. */
export function panelCount(sheetsUsed: number, hasHalf: boolean): { whole: number; half: boolean } {
  const half = hasHalf && sheetsUsed >= 1;
  return { whole: half ? sheetsUsed - 1 : sheetsUsed, half };
}
