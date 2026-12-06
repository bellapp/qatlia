/**
 * Reading a list of pieces by its column titles. With a title line, columns
 * can come in any order and carry more than the four basic ones: material,
 * edge banding per side, rotation, colour. Titles are recognised in French,
 * English and Arabic, whatever language the artisan uses QatliA in: a list
 * exported in French opens the same in Arabic.
 *
 * Pure module: no React, no env, no network.
 */

import { MATERIAL_TYPE_VALUES, type MaterialType } from '@/lib/cutting/binpacking';
import type { DisplayUnit } from '@/lib/units';

export type EdgeSide = 'top' | 'bottom' | 'left' | 'right';

export interface ColumnMap {
  name?: number;
  height: number;
  width: number;
  quantity?: number;
  material?: number;
  color?: number;
  rotatable?: number;
  edges: Partial<Record<EdgeSide, number>>;
  /** A unit written in the height or width title (« Hauteur (mm) », « height_cm »). */
  unit?: DisplayUnit;
}

/** Lower case, no accents or Arabic marks, hamza forms folded, separators as spaces. */
export function normalizeTitle(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ًͯ-ٰٟ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/[_\-./:()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const words = (list: string[]) => new Set(list.map(normalizeTitle));

const INDEX = words(['#', 'n', 'no', 'n°', 'num', 'numero', 'number', 'nr', 'الرقم', 'رقم']);
const NAME = words([
  'nom', 'reference', 'ref', 'piece', 'designation', 'libelle', 'name', 'part', 'label', 'description',
  'المرجع', 'الاسم', 'اسم', 'القطعة',
]);
const HEIGHT = words(['hauteur', 'longueur', 'long', 'h', 'height', 'length', 'الارتفاع', 'ارتفاع', 'الطول', 'طول']);
const WIDTH = words(['largeur', 'larg', 'w', 'width', 'العرض', 'عرض']);
const QUANTITY = words(['quantite', 'qte', 'qt', 'qty', 'quantity', 'nombre', 'nb', 'nbre', 'pcs', 'الكمية', 'كمية', 'العدد', 'عدد']);
const MATERIAL = words(['materiau', 'materiaux', 'matiere', 'material', 'المادة', 'مادة']);
const COLOR = words(['couleur', 'color', 'colour', 'اللون', 'لون']);
const ROTATABLE = words(['rotation', 'rotatable', 'rotate', 'pivot', 'tourner', 'دوران']);
const EDGE_WORDS = words(['chant', 'chants', 'edge', 'edging', 'bande', 'حافة', 'حاشية', 'سينتة']);
const SIDE_WORDS: Record<EdgeSide, Set<string>> = {
  top: words(['haut', 'top', 'superieur', 'أعلى', 'فوق']),
  bottom: words(['bas', 'bottom', 'inferieur', 'أسفل', 'تحت']),
  left: words(['gauche', 'left', 'يسار']),
  right: words(['droite', 'droit', 'right', 'يمين']),
};
const UNITS: Record<string, DisplayUnit> = { cm: 'cm', mm: 'mm', سم: 'cm', مم: 'mm' };

type Field = Exclude<keyof ColumnMap, 'edges' | 'unit'> | 'index';

const FIELDS: [Field, Set<string>][] = [
  ['index', INDEX],
  ['name', NAME],
  ['height', HEIGHT],
  ['width', WIDTH],
  ['quantity', QUANTITY],
  ['material', MATERIAL],
  ['color', COLOR],
  ['rotatable', ROTATABLE],
];

function edgeSide(title: string[]): EdgeSide | null {
  if (title.length !== 2 || !title.some((word) => EDGE_WORDS.has(word))) return null;
  const side = (Object.keys(SIDE_WORDS) as EdgeSide[]).find((s) => title.some((word) => SIDE_WORDS[s].has(word)));
  return side ?? null;
}

/**
 * The columns a title line names, or null when it is not a title line: a
 * line is one only when it names both the height and the width.
 */
export function readHeader(cells: string[]): ColumnMap | null {
  const found: Partial<Record<Field, number>> = {};
  const edges: Partial<Record<EdgeSide, number>> = {};
  let unit: DisplayUnit | undefined;

  cells.forEach((cell, index) => {
    const title = normalizeTitle(cell).split(' ').filter(Boolean);
    const cellUnit = title.map((word) => UNITS[word]).find(Boolean);
    const bare = title.filter((word) => !UNITS[word]);
    const key = bare.join(' ');
    const field = FIELDS.find(([, names]) => names.has(key))?.[0];
    if (field !== undefined) {
      if (found[field] === undefined) found[field] = index;
      if ((field === 'height' || field === 'width') && cellUnit) unit = cellUnit;
      return;
    }
    const side = edgeSide(bare);
    if (side && edges[side] === undefined) edges[side] = index;
  });

  if (found.height === undefined || found.width === undefined) return null;
  // The « # » column is recognised only so that it is not read as another field.
  const { height, width, ...rest } = found;
  delete rest.index;
  return { ...rest, height, width, edges, ...(unit ? { unit } : {}) };
}

const MARKED = words(['x', '1', 'oui', 'o', 'yes', 'y', 'true', 'vrai', 'v', '✓', '✔', 'نعم']);
const REFUSED = words(['0', 'non', 'no', 'n', 'false', 'faux', 'لا']);

/** An edge cell marks a banded side: « x », « 1 », « oui », « نعم »… An empty cell does not. */
export function isMarked(value: string | undefined): boolean {
  return value !== undefined && MARKED.has(normalizeTitle(value));
}

/** A rotation cell forbids rotation only when it says so: « 0 », « non », « لا »… */
export function forbidsRotation(value: string | undefined): boolean {
  return value !== undefined && REFUSED.has(normalizeTitle(value));
}

const MATERIAL_NAMES: [MaterialType, Set<string>][] = [
  ['mdf', words(['mdf', 'mdf / bois', 'bois', 'wood', 'mdf / wood', 'خشب'])],
  ['melamine', words(['melamine', 'mélaminé', 'ميلامين'])],
  ['chene', words(['chene', 'chêne', 'chene massif', 'oak', 'solid oak', 'بلوط', 'بلوط مصمت'])],
  ['contreplaques', words(['contreplaque', 'contreplaques', 'contreplaqué', 'plywood', 'خشب معاكس'])],
  ['stratifié', words(['stratifie', 'stratifié', 'laminate', 'ستراتيفي'])],
  ['medium', words(['medium', 'médium', 'medium mdf sup', 'medium premium mdf', 'ميديوم'])],
  ['aluminium', words(['aluminium', 'aluminum', 'ألومنيوم', 'الومنيوم'])],
  ['verre', words(['verre', 'glass', 'زجاج'])],
];

/** The material a cell names (its code, or its name in French, English or Arabic), or null. */
export function readMaterial(value: string | undefined): MaterialType | null {
  if (value === undefined || value.trim() === '') return null;
  const key = normalizeTitle(value);
  const byCode = MATERIAL_TYPE_VALUES.find((type) => normalizeTitle(type) === key);
  if (byCode) return byCode;
  return MATERIAL_NAMES.find(([, names]) => names.has(key))?.[0] ?? null;
}

/** A colour cell as the pieces list stores it: « #RRGGBB ». */
export function readColor(value: string | undefined): string | null {
  const color = value?.trim() ?? '';
  return /^#[0-9a-f]{6}$/i.test(color) ? color : null;
}
