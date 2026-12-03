const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Owner's four requests on the pieces table, 2026-12-03: a « J » on the handle
// button, a rotation icon on the swap buttons, action buttons that stay where
// they are when the row is hovered, and a narrower quantity column.

const source = fs.readFileSync(path.resolve('src/components/PiecesManager.tsx'), 'utf8');

/** The actions track of a piece row, from its comment to the delete button. */
function actionsTrack() {
  const start = source.indexOf('Five buttons in the 98px actions track');
  const end = source.indexOf('<Trash2', start);
  assert.ok(start > 0 && end > start, 'the actions track is in the file');
  return source.slice(start, end);
}

/** The desktop template of one breakpoint, as its list of tracks. */
function desktopTracks(breakpoint) {
  const entry = source.match(/const PIECES_GRID_DESKTOP =\s*'([^']+)'/);
  assert.ok(entry, 'PIECES_GRID_DESKTOP is a plain string constant');
  const match = entry[1].match(new RegExp(`(?:^|\\s)${breakpoint}:grid-cols-\\[([^\\]]+)\\]`));
  assert.ok(match, `a template for ${breakpoint}`);
  return match[1].split('_');
}

test('the handle button shows a bold J, struck through and dimmed without a handle', () => {
  const start = source.indexOf('data-testid="piece-handle"');
  const end = source.indexOf('handleCycleGrain(', start);
  assert.ok(start > 0 && end > start);
  const button = source.slice(start, end);

  assert.match(button, /<span[^>]*font-black[^>]*>\s*J\s*<\/span>/, 'a bold J is the face of the button');
  assert.match(button, /=== 'handle' \? '' : 'line-through opacity-70'/, 'the J is struck through and dimmed in the two no-handle states');
  assert.match(button, /=== 'fixed' && \(\s*<Lock\b/, 'a lock marks the fixed direction');
  assert.match(button, /=== 'free' && \(\s*<RotateCw\b/, 'a turn arrow marks the piece that may be turned');
  // Same box, colours, title and label as before.
  assert.match(button, /w-\[18px\] h-\[18px\] sm:w-5 sm:h-5/);
  assert.match(button, /'bg-amber-600 text-white'/);
  assert.match(button, /pieces\.row\.handleTitle\./);
  assert.match(button, /pieces\.row\.handleAria/);
  // The old icons are gone from this button.
  assert.doesNotMatch(button, /GripVertical|MoveVertical|Waves/);
  assert.doesNotMatch(source, /GripVertical/);
});

test('both swap buttons use the rotation icon, not the left-right arrows', () => {
  assert.match(source, /import \{[^}]*\bRotateCw\b[^}]*\} from 'lucide-react'/);
  assert.doesNotMatch(source, /ArrowLeftRight/);

  const row = source.match(/onClick=\{\(\) => handleSwapDimensions\([^]*?<\/button>/);
  assert.ok(row, 'the row swap button');
  assert.match(row[0], /<RotateCw\b/);
  assert.match(row[0], /pieces\.row\.swapTitle/);
  assert.match(row[0], /pieces\.row\.swapAria/);

  const toolbar = source.match(/onClick=\{handleSwapAll\}[^]*?<\/button>/);
  assert.ok(toolbar, 'the « Tout permuter » button');
  assert.match(toolbar[0], /<RotateCw\b/);
  assert.match(toolbar[0], /pieces\.swapAllTitle/);
  assert.match(toolbar[0], /pieces\.swapAllAria/);
});

test('no button of the actions track changes width on hover or selection', () => {
  const track = actionsTrack();

  // The pattern that pushed the other buttons: a width of 0 growing on hover.
  assert.doesNotMatch(track, /(?:^|\s)(?:[\w-]+:)*w-0\b/, 'no width of 0 in the track');
  assert.doesNotMatch(track, /hover:(?:[\w-]+:)*(?:w|min-w|max-w|px|mx|ms|me|gap)-/, 'no width or spacing change on hover');
  assert.doesNotMatch(track, /\bsm:shrink\b|\bsm:overflow-hidden\b/);
  assert.doesNotMatch(track, /transition-all/, 'only the opacity and the colours are animated');
  // The gap between buttons is the same hovered or not.
  assert.match(track, /min-w-0 overflow-visible flex items-center justify-end gap-0\.5`/);
  assert.doesNotMatch(track, /group-hover:gap|sm:gap/);

  // Duplicate and delete reveal with opacity only, and stay reachable by keyboard.
  const duplicate = track.slice(track.indexOf('data-testid="piece-duplicate"'), track.indexOf('<Copy'));
  const remove = track.slice(track.indexOf('handleRemove('));
  for (const [name, button] of [['duplicate', duplicate], ['delete', remove]]) {
    assert.match(button, /sm:opacity-0|sm:group-hover:opacity-100/, `${name} fades in on sm+`);
    assert.match(button, /group-hover:opacity-100/, `${name} shows on hover`);
    assert.match(button, /focus-visible:opacity-100/, `${name} is visible when it has the focus`);
    assert.match(button, /group-focus-within:opacity-100/, `${name} shows when the row has the focus`);
    assert.doesNotMatch(button, /\bhidden\b|invisible|pointer-events-none/, `${name} stays focusable`);
  }
  assert.match(duplicate, /w-\[18px\] h-\[18px\] sm:w-5 sm:h-5/);
  // On a phone both are visible already.
  assert.doesNotMatch(duplicate.replace(/\bsm:[^\s"]+/g, ''), /opacity-0/);
  assert.match(remove, /\bopacity-100 sm:opacity-0\b/);
});

test('the actions track holds its five buttons at every width, so nothing wraps or overflows', () => {
  // Box widths of the five buttons: swap, grain/handle, duplicate, colour, delete.
  const boxes = {
    base: [18, 18, 18, 18, 18],
    sm: [20, 20, 20, 24, 22],
    lg: [18, 18, 18, 18, 18],
    xl: [20, 20, 20, 24, 22],
  };
  const GAP = 2;
  for (const [breakpoint, sizes] of Object.entries(boxes)) {
    const need = sizes.reduce((sum, size) => sum + size, 0) + 4 * GAP;
    const tracks = breakpoint === 'base'
      ? null
      : desktopTracks(breakpoint);
    const actions = tracks ? parseInt(tracks[5], 10) : 98;
    assert.ok(actions >= need, `${breakpoint}: ${actions}px track for ${need}px of buttons`);
  }

  // The phone track is still the 98px one.
  assert.match(source, /_18px_98px\]/);
  // Every box of the track carries the size it is counted with here.
  const track = actionsTrack();
  // Swap, handle, grain (the other branch), duplicate, colour and delete.
  assert.equal((track.match(/lg:w-\[18px\] lg:h-\[18px\]/g) || []).length, 6, 'the boxes go back to 18px at lg');
  assert.equal((track.match(/xl:w-5 xl:h-5/g) || []).length, 4, 'swap, handle, grain and duplicate come back to 20px at xl');
  assert.match(track, /xl:w-6 xl:h-6/);
  assert.match(track, /xl:w-\[22px\] xl:h-\[22px\]/);
});

test('the desktop grid gives the quantity a fixed narrow track, shared by header, rows and direct entry', () => {
  for (const breakpoint of ['sm', 'lg', 'xl']) {
    const tracks = desktopTracks(breakpoint);
    assert.equal(tracks.length, 6, `${breakpoint}: number, name, dimensions, quantity, edges, actions`);
    const quantity = tracks[3];
    assert.match(quantity, /^\d+px$/, `${breakpoint}: the quantity track is fixed`);
    // Wide enough for the 28px input (three digits of 11px mono are about 20px), nothing more.
    assert.ok(parseInt(quantity, 10) >= 28 && parseInt(quantity, 10) <= 36, `${breakpoint}: quantity ${quantity}`);
    // The name and the dimensions take what is left.
    assert.match(tracks[1], /^minmax\(0,1fr\)$/);
    assert.match(tracks[2], /^minmax\(\d+px,1fr\)$/);
    assert.ok(parseInt(tracks[2].match(/\d+/)[0], 10) >= 82, 'the dimensions hold "2780.0 × 2080.0"');
  }
  // The quantity input fits the track.
  assert.match(source, /className="w-6 sm:w-7 h-6 text-center bg-brand-400/);

  // No 12-track desktop grid, no 3-track span: the cells are one track of the template.
  assert.doesNotMatch(source, /sm:grid-cols-12/);
  assert.doesNotMatch(source, /sm:col-span-/);
  assert.match(source, /const NAME_SPAN = 'col-span-2 min-\[360px\]:col-span-1';/);
  assert.match(source, /const WIDE_SPAN = 'col-span-4 min-\[360px\]:col-span-1';/);

  // One function builds the grid class of the header, every row and the direct-entry line.
  const fn = source.match(/function piecesGridClass\([^)]*\): string \{\s*return `([^`]*)`;/);
  assert.ok(fn, 'piecesGridClass builds the class');
  assert.match(fn[1], /\$\{PIECES_GRID_PHONE\[unit\]\}/);
  assert.match(fn[1], /\$\{PIECES_GRID_DESKTOP\}/);
  assert.equal((source.match(/piecesGridClass\(displayUnit\)/g) || []).length, 3, 'header, row and direct-entry line');
});

test('on sm, lg and xl the name keeps room next to the fixed tracks', () => {
  // Row widths between the paddings: the table sits in a 5/12 column from 1024px.
  const rows = { sm: 536, lg: 336, xl: 443 };
  const gaps = { sm: 6, lg: 4, xl: 6 };
  for (const [breakpoint, row] of Object.entries(rows)) {
    const tracks = desktopTracks(breakpoint);
    const fixed = tracks.filter((track) => /^\d+px$/.test(track)).reduce((sum, track) => sum + parseInt(track, 10), 0);
    const dimensions = parseInt(tracks[2].match(/\d+/)[0], 10);
    const name = row - fixed - 5 * gaps[breakpoint] - dimensions;
    assert.ok(name >= 40, `${breakpoint}: ${name}px left for the name`);
  }
});
