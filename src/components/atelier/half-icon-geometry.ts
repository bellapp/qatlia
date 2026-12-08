import type { HalfCut } from '@/lib/cutting/half-panel';

/** Height of the direction icons, in px. A plain panel's width follows its proportion. */
export const ICON_HEIGHT = 28;
/** Width of a profile band in the J icon, in px. */
const BAND_WIDTH = 3;

interface IconRect { x: number; y: number; width: number; height: number }

export interface HalfIconGeometry {
  width: number;
  height: number;
  inset: number;
  /** The half that is kept, filled. */
  kept: IconRect;
  saw: { x1: number; y1: number; x2: number; y2: number };
  /** J handle panel only: the profile bands, on the kept half. Empty for a plain panel. */
  bands: IconRect[];
}

/**
 * Geometry of a direction icon (px, drawn as is, never mirrored in a right-to-left page).
 *
 * A plain panel stands up (long side as height), whichever way it was typed.
 * A J handle panel is drawn as typed (it is never turned: its profiles run along
 * the typed height), its long side being `ICON_HEIGHT`. Its profile bands sit at
 * the left and right edges; the saw crosses them for 'horizontal' and runs
 * parallel to them for 'vertical', where only the kept (left) half is drawn, so
 * the right band is not.
 */
export function halfIconGeometry(
  sheet: { width: number; height: number; hasHandleProfile?: boolean },
  cut: HalfCut,
): HalfIconGeometry {
  const inset = 1;
  let width: number;
  let height: number;
  if (sheet.hasHandleProfile) {
    const longSide = Math.max(sheet.width, sheet.height);
    const scale = longSide > 0 ? ICON_HEIGHT / longSide : 1;
    width = Math.max(10, Math.round(sheet.width * scale));
    height = Math.max(10, Math.round(sheet.height * scale));
  } else {
    const standingWidth = Math.min(sheet.width, sheet.height);
    const standingHeight = Math.max(sheet.width, sheet.height);
    const ratio = standingHeight > 0 ? standingWidth / standingHeight : 1;
    width = Math.max(10, Math.round(ICON_HEIGHT * ratio));
    height = ICON_HEIGHT;
  }
  const innerWidth = width - 2 * inset;
  const innerHeight = height - 2 * inset;
  const kept: IconRect = cut === 'vertical'
    ? { x: inset, y: inset, width: innerWidth / 2, height: innerHeight }
    : { x: inset, y: inset, width: innerWidth, height: innerHeight / 2 };
  const saw = cut === 'vertical'
    ? { x1: width / 2, y1: inset, x2: width / 2, y2: height - inset }
    : { x1: inset, y1: height / 2, x2: width - inset, y2: height / 2 };

  const bands: IconRect[] = [];
  if (sheet.hasHandleProfile) {
    const band = Math.min(BAND_WIDTH, innerWidth / 4);
    bands.push({ x: inset, y: kept.y, width: band, height: kept.height });
    // The right profile is on the half that is not kept when the cut is vertical.
    if (cut === 'horizontal') {
      bands.push({ x: width - inset - band, y: kept.y, width: band, height: kept.height });
    }
  }
  return { width, height, inset, kept, saw, bands };
}
