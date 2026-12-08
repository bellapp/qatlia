// J plans with the « demi-panneau » box unticked, as fixed inputs to
// `optimizeCutting2D`. Their results before the J half panel existed are kept
// in optimizer-j-unticked-before.json (written by
// make-optimizer-j-unticked-before.js): an unticked box must change nothing.
//
// A handle piece gives its first measure (`height`) across the panel and its
// second (`width`) along the profile.

const OPTIONS = { considerMaterial: false, grainDirection: false };

function jSheet(height, width, kerf, margin) {
  return { height, width, kerf, margin, material: 'mdf', quantity: 1, hasHandleProfile: true, handleProfileWidth: 3 };
}

// 278 x 208 standing (208 wide), and typed lying down (208 high, 278 wide).
const standing = (kerf, margin) => jSheet(278, 208, kerf, margin);
const lying = (kerf, margin) => jSheet(208, 278, kerf, margin);

const doors = { id: 'door', name: 'Porte', height: 40, width: 70, quantity: 6, material: 'mdf' };
const drawers = { id: 'drawer', name: 'Tiroir', height: 20, width: 50, quantity: 4, material: 'mdf' };
const tall = { id: 'tall', name: 'Colonne', height: 45, width: 190, quantity: 2, material: 'mdf' };
const shelves = (quantity) => ({ id: 'shelf', name: 'Étagère', height: 60, width: 100, quantity, material: 'mdf', noHandle: true });
const sides = { id: 'side', name: 'Côté', height: 55, width: 80, quantity: 3, material: 'mdf', noHandle: true, edges: { top: true, bottom: false, left: true, right: false } };

const CASES = [
  { name: 'standing, kerf 0, margin 0, handle only', sheet: standing(0, 0), pieces: [doors, drawers], options: OPTIONS },
  { name: 'standing, kerf 0.3, margin 1, handle only', sheet: standing(0.3, 1), pieces: [doors, drawers, tall], options: OPTIONS },
  { name: 'lying, kerf 0, margin 0, handle only', sheet: lying(0, 0), pieces: [doors, drawers], options: OPTIONS },
  { name: 'lying, kerf 0.3, margin 1, handle only', sheet: lying(0.3, 1), pieces: [doors, drawers, { ...tall, width: 150 }], options: OPTIONS },
  { name: 'standing, kerf 0.3, margin 0, handle + a few no-handle', sheet: standing(0.3, 0), pieces: [doors, drawers, shelves(2)], options: OPTIONS },
  { name: 'standing, kerf 0.3, margin 1, handle + no-handle spilling onto extra sheets', sheet: standing(0.3, 1), pieces: [doors, tall, shelves(14), sides], options: OPTIONS },
  { name: 'lying, kerf 0, margin 1, handle + no-handle spilling onto extra sheets', sheet: lying(0, 1), pieces: [doors, drawers, shelves(12), sides], options: OPTIONS },
  { name: 'lying, kerf 0.3, margin 0, no-handle only', sheet: lying(0.3, 0), pieces: [shelves(8), sides], options: OPTIONS },
  {
    name: 'standing, kerf 0.3, margin 1, considerMaterial with a piece of another material',
    sheet: standing(0.3, 1),
    pieces: [doors, shelves(3), { id: 'glass', name: 'Verre', height: 30, width: 40, quantity: 2, material: 'verre' }],
    options: { considerMaterial: true, grainDirection: false },
  },
  {
    name: 'standing, kerf 0, margin 0, unplaced handle pieces (both sides, oversize)',
    sheet: standing(0, 0),
    pieces: [doors, { id: 'wide', name: 'Large', height: 208, width: 50, quantity: 1, material: 'mdf' }, { id: 'long', name: 'Long', height: 40, width: 290, quantity: 1, material: 'mdf' }],
    options: OPTIONS,
  },
  { name: 'lying, kerf 0.3, margin 1, single sheet only', sheet: lying(0.3, 1), pieces: [doors, drawers, tall, shelves(6)], options: { ...OPTIONS, singleSheetOnly: true } },
];

module.exports = { CASES };
