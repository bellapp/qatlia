/**
 * The pieces of the carcasses read on a furniture drawing (classifyImage,
 * src/lib/vision/read-cut-list.ts), by the owner's fixed rules (11/12/2026,
 * docs/superpowers/specs/2026-12-11-whatsapp-dessin-liste-design.md): an 18 mm
 * panel, sides full height, top and bottom between them, vertical dividers
 * between top and bottom, shelves 2 cm less deep, overlay doors 3 mm smaller,
 * no back panel. Edge banding on the front edge, all round the doors.
 * The list is always shown and confirmed before any plan.
 */

import type { DrawnCarcass, ReadPiece } from '@/lib/vision/read-cut-list';
import type { Lang } from '@/lib/whatsapp/copy';
import { edgesFromCounts } from '@/lib/pieces/edge-marks';

export type { DrawnCarcass };

const THICKNESS = 1.8;
const DOOR_GAP = 0.3;
const SHELF_SETBACK = 2;

type Part = 'sides' | 'topBottom' | 'dividers' | 'shelf' | 'door';

const NAMES: Record<Part, Record<Lang, string>> = {
  sides: { ar: 'الجناب', fr: 'côtés' },
  topBottom: { ar: 'الفوق والتحت', fr: 'dessus et dessous' },
  dividers: { ar: 'الفواصل', fr: 'séparations' },
  shelf: { ar: 'رف', fr: 'étagère' },
  door: { ar: 'باب', fr: 'porte' },
};

const round = (cm: number) => Math.round(cm * 10) / 10;

function carcassPieces(c: DrawnCarcass, lang: Lang): ReadPiece[] {
  const front = edgesFromCounts(1, 0);
  const inner = c.width - 2 * THICKNESS;
  const caseWidth = (inner - c.dividers * THICKNESS) / (c.dividers + 1);
  const piece = (part: Part, height: number, width: number, quantity: number, edges = front): ReadPiece => ({
    name: NAMES[part][lang],
    height: round(height),
    width: round(width),
    quantity,
    ...(edges ? { edges } : {}),
  });
  const pieces = [
    piece('sides', c.height, c.depth, 2),
    piece('topBottom', inner, c.depth, 2),
    piece('dividers', c.height - 2 * THICKNESS, c.depth, c.dividers),
    piece('shelf', caseWidth, c.depth - SHELF_SETBACK, c.shelves),
    piece('door', c.height - DOOR_GAP, c.doors > 0 ? c.width / c.doors - DOOR_GAP : 0, c.doors, edgesFromCounts(2, 2)),
  ];
  return pieces.filter((p) => p.quantity > 0);
}

/** WhatsApp caps the body of a message with reply buttons at 1024 characters. */
export const PROPOSAL_MAX_CHARS = 1000;

/** The carcasses whose rules give only pieces bigger than 0 (not too narrow for their dividers, not too shallow). */
export function usableCarcasses(carcasses: DrawnCarcass[]): DrawnCarcass[] {
  return carcasses.filter((c) => carcassPieces(c, 'fr').every((p) => p.height > 0 && p.width > 0));
}

/** The pieces of every usable carcass; the same piece in several carcasses is one line. */
export function piecesFromCarcasses(carcasses: DrawnCarcass[], lang: Lang): ReadPiece[] {
  const merged: ReadPiece[] = [];
  for (const p of usableCarcasses(carcasses).flatMap((c) => carcassPieces(c, lang))) {
    const same = merged.find(
      (m) => m.name === p.name && m.height === p.height && m.width === p.width && JSON.stringify(m.edges) === JSON.stringify(p.edges),
    );
    if (same) same.quantity += p.quantity;
    else merged.push({ ...p });
  }
  return merged;
}

const HEAD: Record<Lang, string> = {
  ar: 'شفت الرسم ديال الماوبل 👍 هادي القطع اللي حسبت (لوح 18 مم، بلا ظهر، السينتة قدام وفالأبواب كاملة):',
  fr: "J'ai bien vu le dessin du meuble 👍 Voici les pièces que j'ai calculées (panneau 18 mm, sans fond, chant devant et tout autour des portes) :",
};
const CARCASS: Record<Lang, string> = { ar: 'صندوق', fr: 'Caisson' };
const QUESTION: Record<Lang, string> = { ar: 'واش صحيح؟', fr: "C'est bon ?" };

/**
 * Sizes typed in a message instead of a drawing (typed-furniture.ts): no
 * drawing seen, no door counted, and the sizes named so the person sees which
 * number was taken for what.
 */
const TYPED_HEAD: Record<Lang, string> = {
  ar: 'هادي القطع ديال الماوبل اللي كتبتي 👍 (لوح 18 مم، بلا ظهر، السينتة قدام):',
  fr: "Voici les pièces du meuble que vous avez écrit 👍 (panneau 18 mm, sans fond, chant devant) :",
};
const typedBox = (c: DrawnCarcass, lang: Lang) =>
  lang === 'ar'
    ? `العلو ${c.height} × العرض ${c.width} × الغرق ${c.depth}`
    : `Hauteur ${c.height} × largeur ${c.width} × profondeur ${c.depth}`;
const TYPED_ONLY_BOX: Record<'hinged' | 'sliding', Record<Lang, string>> = {
  hinged: {
    ar: 'حسبت غير الصندوق: بلا رفوف، بلا فواصل، بلا بيبان.',
    fr: 'Seulement le caisson : sans étagères, sans séparations, sans portes.',
  },
  sliding: {
    ar: 'حسبت غير الصندوق: بلا رفوف وبلا فواصل. البيبان الكوليس ما حسبتهمش.',
    fr: 'Seulement le caisson : sans étagères ni séparations. Les portes coulissantes ne sont pas comptées.',
  },
};

/** The list sent with the « ✅ / ✏️ » buttons. `typed`: sizes typed in a message, not a drawing. */
export function proposalText(
  carcasses: DrawnCarcass[],
  pieces: ReadPiece[],
  lang: Lang,
  options: { typed?: boolean; sliding?: boolean } = {},
): string {
  const lines = pieces.map((p) => `${p.height}x${p.width}x${p.quantity} (${p.name})`);
  if (options.typed) {
    const note = TYPED_ONLY_BOX[options.sliding ? 'sliding' : 'hinged'][lang];
    return [TYPED_HEAD[lang], ...carcasses.map((c) => typedBox(c, lang)), ...lines, note, QUESTION[lang]].join('\n');
  }
  const boxes = carcasses.map((c, i) => `${CARCASS[lang]} ${i + 1} — ${c.height}x${c.width}x${c.depth}`);
  return [HEAD[lang], ...boxes, ...lines, QUESTION[lang]].join('\n');
}
