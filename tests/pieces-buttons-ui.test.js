const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Owner's four requests on the pieces table, 2026-12-03: a « J » on the handle
// button, a rotation icon on the swap buttons, action buttons that stay where
// they are when the row is hovered, and a narrower quantity column.

const source = fs.readFileSync(path.resolve('src/components/PiecesManager.tsx'), 'utf8');
// 2026-12-04: duplicate, colour and delete moved into the « ⋮ » menu of the row.
const menuSource = fs.readFileSync(path.resolve('src/components/PieceRowMenu.tsx'), 'utf8');

/** The actions track of a piece row, from its comment to the end of its « ⋮ » menu tag. */
function actionsTrack() {
  const start = source.indexOf('Three buttons in the 64px actions track');
  const end = source.indexOf('/>', source.indexOf('<PieceRowMenu', start)) + 2;
  assert.ok(start > 0 && end > start, 'the actions track is in the file');
  return source.slice(start, end);
}

/** The « ⋮ » button of the row, from its tag to its icon. */
function menuButton() {
  const start = menuSource.indexOf('data-testid="piece-menu-btn"');
  const end = menuSource.indexOf('<EllipsisVertical', start);
  assert.ok(start > 0 && end > start, 'the « ⋮ » button is in PieceRowMenu');
  return menuSource.slice(start, end);
}

/** The desktop template of one breakpoint and one unit, as its list of tracks. */
function desktopTracks(breakpoint, unit = 'cm') {
  const block = source.match(/const PIECES_GRID_DESKTOP: Record<DisplayUnit, string> = \{([^}]*)\};/);
  assert.ok(block, 'PIECES_GRID_DESKTOP is keyed by the display unit');
  const entry = block[1].match(new RegExp(`\\b${unit}: '([^']+)'`));
  assert.ok(entry, `PIECES_GRID_DESKTOP has an entry for ${unit}`);
  const match = entry[1].match(new RegExp(`(?:^|\\s)${breakpoint}:grid-cols-\\[([^\\]]+)\\]`));
  assert.ok(match, `a template for ${breakpoint} in ${unit}`);
  return match[1].split('_');
}

test('the handle button shows a bold J, plain in the three states, with a corner mark for the no-handle ones', () => {
  const start = source.indexOf('data-testid="piece-handle"');
  const end = source.indexOf('handleCycleGrain(', start);
  assert.ok(start > 0 && end > start);
  const button = source.slice(start, end);

  assert.match(button, /<span[^>]*font-black[^>]*>\s*J\s*<\/span>/, 'a bold J is the face of the button');
  // The J stays readable: never struck through nor dimmed, in any state.
  assert.doesNotMatch(button, /line-through/, 'the J is not struck through');
  const face = button.slice(button.indexOf('<span'), button.indexOf('</span>'));
  assert.doesNotMatch(face, /opacity|line-through/);
  // Without the handle it is nudged up and left, away from the corner mark.
  assert.match(face, /=== 'handle' \? '' : '-translate-x-px -translate-y-px'/, 'the J moves off the corner in the two no-handle states');
  assert.match(button, /=== 'fixed' && \(\s*<Lock\b[^>]*bottom-0 right-0 w-\[7px\] h-\[7px\]/, 'a small lock in the bottom-right corner marks the fixed direction');
  assert.match(button, /=== 'free' && \(\s*<RotateCw\b[^>]*bottom-0 right-0 w-\[7px\] h-\[7px\]/, 'a small turn arrow marks the piece that may be turned');
  // A J's hook is always on the left of the glyph, whatever the page
  // direction, so the mark is pinned physically (right-0), also in RTL:
  // end-0 / start-0 would put it on the hook in Arabic.
  const marks = button.match(/<(?:Lock|RotateCw)\b[^>]*>/g) || [];
  assert.equal(marks.length, 2, 'the lock and the turn arrow are the two corner marks');
  for (const mark of marks) {
    assert.match(mark, /\bright-0\b/, 'the corner mark is pinned to the physical right');
    assert.doesNotMatch(mark, /\b(?:end|start)-0\b/, 'the corner mark does not follow the page direction');
  }
  // Background and mark carry the meaning, so the J is the same size in all three states.
  assert.match(face, /text-\[11px\] sm:text-xs lg:text-\[11px\] xl:text-xs font-black/);
  assert.match(button, /'bg-studio-field text-slate-500/, 'a field background without the handle');
  // Same box, colours, title and label as before.
  assert.match(button, /w-\[18px\] h-\[18px\] sm:w-5 sm:h-5/);
  assert.match(button, /'bg-amber-600 text-white'/);
  assert.match(button, /pieces\.row\.handleTitle\./);
  assert.match(button, /pieces\.row\.handleAria/);
  // The old icons are gone from this button.
  assert.doesNotMatch(button, /GripVertical|MoveVertical|Waves/);
  assert.doesNotMatch(source, /GripVertical/);
});

// Owner, 2026-12-03 (second round): the circle arrow did not say « 90° ». Both
// swap buttons now show a quarter turn with its right-angle square, and the
// circle arrow is left to the J button's « may be turned » mark alone.
test('both swap buttons use the quarter-turn icon, not the circle arrow nor the left-right arrows', () => {
  assert.match(source, /import QuarterTurnIcon from '\.\/QuarterTurnIcon'/);
  assert.doesNotMatch(source, /ArrowLeftRight/);

  const row = source.match(/onClick=\{\(\) => handleSwapDimensions\([^]*?<\/button>/);
  assert.ok(row, 'the row swap button');
  assert.match(row[0], /<QuarterTurnIcon className="w-3\.5 h-3\.5" aria-hidden="true" \/>/);
  assert.doesNotMatch(row[0], /<RotateCw\b/);
  assert.match(row[0], /pieces\.row\.swapTitle/);
  assert.match(row[0], /pieces\.row\.swapAria/);

  const toolbar = source.match(/onClick=\{handleSwapAll\}[^]*?<\/button>/);
  assert.ok(toolbar, 'the « Tout permuter » button');
  assert.match(toolbar[0], /<QuarterTurnIcon className="w-3\.5 h-3\.5" aria-hidden="true" \/>/);
  assert.doesNotMatch(toolbar[0], /<RotateCw\b/);
  assert.match(toolbar[0], /pieces\.swapAllTitle/);
  assert.match(toolbar[0], /pieces\.swapAllAria/);
});

// Owner, 2026-12-04: the right angle still read as « rotation » on a phone;
// the owner picked the drawing of the piece itself turning (variant D), drawn
// with a solid lying piece so it stays clear at 14 px.
test('the quarter-turn icon draws a standing piece, an arrow and the same piece lying', () => {
  const icon = fs.readFileSync(path.resolve('src/components/QuarterTurnIcon.tsx'), 'utf8');
  // Drawn like the lucide icons next to it: 24 × 24, stroke in the text colour.
  assert.match(icon, /viewBox="0 0 24 24"/);
  assert.match(icon, /stroke="currentColor"/);
  assert.match(icon, /fill="none"/);
  // The caller's className and aria-hidden reach the svg.
  assert.match(icon, /\{\.\.\.props\}/);
  assert.match(icon, /<rect x="2" y="2" width="7" height="12" rx="1" \/>/, 'the standing piece');
  assert.match(icon, /<rect x="10" y="15" width="12" height="7" rx="1" \/>/, 'the same piece lying: its width and height swapped');
  assert.match(icon, /d="M12 3A9 9 0 0 1 21 12"/, 'a quarter-circle arrow from one to the other');
  assert.match(icon, /d="M18\.6 10L21 12\.6L23 9\.8"/, 'the arrowhead at the end of the turn');
  // Solid lines only: dashes turn into grey dots at 14 px.
  assert.doesNotMatch(icon, /dasharray/i);
  // The right angle of the previous drawing is gone.
  assert.doesNotMatch(icon, /M4 15H9V20/);
});

test('no button of the actions track changes width on hover or selection', () => {
  // The row's buttons and the « ⋮ » button, whose classes live in PieceRowMenu.
  for (const track of [actionsTrack(), menuButton()]) {
    // The pattern that pushed the other buttons: a width of 0 growing on hover.
    assert.doesNotMatch(track, /(?:^|\s)(?:[\w-]+:)*w-0\b/, 'no width of 0 in the track');
    assert.doesNotMatch(track, /hover:(?:[\w-]+:)*(?:w|min-w|max-w|px|mx|ms|me|gap)-/, 'no width or spacing change on hover');
    assert.doesNotMatch(track, /\bsm:shrink\b|\bsm:overflow-hidden\b/);
    assert.doesNotMatch(track, /transition-all/, 'only the colours are animated');
    assert.doesNotMatch(track, /group-hover:gap|sm:gap/);
  }
  // The gap between buttons is the same hovered or not.
  assert.match(actionsTrack(), /min-w-0 overflow-visible flex items-center justify-end gap-0\.5`/);

  // Nothing fades in any more: duplicate and delete are in the menu, the
  // three buttons of the row are always there, phone or not.
  const track = actionsTrack();
  assert.doesNotMatch(track, /opacity-0|group-hover:opacity|group-focus-within:opacity|\[@media\(hover:none\)\]/);
  const rowButtons = track.slice(0, track.indexOf('<PieceRowMenu'));
  assert.doesNotMatch(rowButtons, /data-testid="piece-duplicate"|handleRemove\(|handleDuplicate\(|<Copy|<Palette|<Trash2/);
  assert.doesNotMatch(source, /\bCopy,|\bPalette,/, 'PiecesManager no longer draws the duplicate and colour icons');
});

test('the actions track holds its three buttons at every width, so nothing wraps or overflows', () => {
  // Box widths of the three buttons: swap, grain/handle, « ⋮ » (4px apart from them).
  const boxes = {
    base: [18, 18, 20],
    sm: [20, 20, 24],
    lg: [18, 18, 20],
    xl: [20, 20, 24],
  };
  const GAP = 2;
  const MENU_MARGIN = 4;
  for (const [breakpoint, sizes] of Object.entries(boxes)) {
    const need = sizes.reduce((sum, size) => sum + size, 0) + 2 * GAP + MENU_MARGIN;
    const tracks = breakpoint === 'base'
      ? null
      : desktopTracks(breakpoint);
    const actions = tracks ? parseInt(tracks[5], 10) : 64;
    // Sized to the buttons: no room left that the name could use.
    assert.equal(actions, need, `${breakpoint}: ${actions}px track for ${need}px of buttons`);
  }

  // The phone track is the 64px one (98px with the five buttons).
  assert.match(source, /_18px_64px\]/);
  assert.doesNotMatch(source, /_98px\]|_114px\]/);
  // Every box of the track carries the size it is counted with here.
  const track = actionsTrack();
  // Swap, handle and grain (the other branch).
  assert.equal((track.match(/lg:w-\[18px\] lg:h-\[18px\]/g) || []).length, 3, 'the boxes go back to 18px at lg');
  assert.equal((track.match(/xl:w-5 xl:h-5/g) || []).length, 3, 'swap, handle and grain come back to 20px at xl');
  // « ⋮ »: 20px, 24px from sm, 20px at lg, 24px at xl, 4px from the button before it.
  const menu = menuButton();
  assert.match(menu, /\bms-1 w-5 h-5 sm:w-6 sm:h-6 lg:w-5 lg:h-5 xl:w-6 xl:h-6\b/);
  assert.match(track, /<PieceRowMenu\b/);
});

test('the desktop grid gives the quantity a fixed narrow track, shared by header, rows and direct entry', () => {
  for (const unit of ['cm', 'mm']) {
    for (const breakpoint of ['sm', 'lg', 'xl']) {
      const tracks = desktopTracks(breakpoint, unit);
      assert.equal(tracks.length, 6, `${unit} ${breakpoint}: number, name, dimensions, quantity, edges, actions`);
      const quantity = tracks[3];
      assert.match(quantity, /^\d+px$/, `${unit} ${breakpoint}: the quantity track is fixed`);
      // Wide enough for the 28px input (three digits of 11px mono are about 20px), nothing more.
      assert.ok(parseInt(quantity, 10) >= 28 && parseInt(quantity, 10) <= 36, `${unit} ${breakpoint}: quantity ${quantity}`);
      // The name takes the larger share of what is left, the dimensions never go under their floor.
      assert.match(tracks[1], /^minmax\(0,1\.5fr\)$/, `${unit} ${breakpoint}: the name is 1.5fr`);
      assert.match(tracks[2], /^minmax\(\d+px,1fr\)$/);
      // "230.0 × 120.0" is 70px and "2780.0 × 2080.0" is 82px in 10px mono (84px at sm and xl, larger type).
      const floor = parseInt(tracks[2].match(/\d+/)[0], 10);
      const needed = unit === 'cm' && breakpoint === 'lg' ? 72 : 84;
      assert.equal(floor, needed, `${unit} ${breakpoint}: dimensions floor`);
    }
  }
  // At lg the number and the quantity are the narrowest they can be.
  assert.equal(desktopTracks('lg')[0], '24px');
  assert.equal(desktopTracks('lg')[3], '28px');
  // The quantity input fits the track.
  assert.match(source, /className=\{`w-6 sm:w-7 h-6 text-center \$\{doubtful\('quantity'\) \? DOUBT_MARK : 'bg-brand-400/);

  // No 12-track desktop grid, no 3-track span: the cells are one track of the template.
  assert.doesNotMatch(source, /sm:grid-cols-12/);
  assert.doesNotMatch(source, /sm:col-span-/);
  assert.match(source, /const NAME_SPAN = 'col-span-2 min-\[360px\]:col-span-1';/);
  assert.match(source, /const WIDE_SPAN = 'col-span-4 min-\[360px\]:col-span-1';/);

  // One function builds the grid class of the header, every row and the direct-entry line.
  const fn = source.match(/function piecesGridClass\([^)]*\): string \{\s*return `([^`]*)`;/);
  assert.ok(fn, 'piecesGridClass builds the class');
  assert.match(fn[1], /\$\{PIECES_GRID_PHONE\[unit\]\}/);
  assert.match(fn[1], /\$\{PIECES_GRID_DESKTOP\[unit\]\}/);
  // The gap in the class is the one the widths below are computed with.
  assert.match(fn[1], /gap-1 sm:gap-1\.5 lg:gap-1 xl:gap-1\.5/);
  assert.equal((source.match(/piecesGridClass\(displayUnit\)/g) || []).length, 3, 'header, row and direct-entry line');
});

/** Width of the name track once the grid is laid out (1.5fr name, minmax(floor,1fr) dimensions). */
function nameWidth(breakpoint, unit, row, gap) {
  const tracks = desktopTracks(breakpoint, unit);
  const fixed = tracks.filter((track) => /^\d+px$/.test(track)).reduce((sum, track) => sum + parseInt(track, 10), 0);
  const floor = parseInt(tracks[2].match(/\d+/)[0], 10);
  const free = row - fixed - 5 * gap;
  const dimensions = Math.max(floor, free / 2.5);
  return free - dimensions;
}

test('on sm, lg and xl the name keeps room next to the fixed tracks', () => {
  // Row widths between the paddings. The atelier gives the table a 5/12 column from 1024px
  // (main max-w-[1500px] px-6, gap-6): column = (vw - 48 - 11 * 24) * 5 / 12 + 4 * 24, minus the
  // card padding and the row's px-3 (56px). Below 1024px the table is alone: vw - 48 - 56.
  const column = (vw) => Math.round(((Math.min(vw, 1500) - 48 - 11 * 24) * 5) / 12 + 4 * 24 - 56);
  const cases = [
    ['sm', 640, 640 - 48 - 56, 6],
    ['lg', 1024, column(1024), 4],
    ['lg', 1100, column(1100), 4],
    ['lg', 1279, column(1279), 4],
    ['xl', 1280, column(1280), 6],
    ['xl', 1500, column(1500), 6],
  ];
  // Matches the row widths first computed for this table (336px and 443px), give or take a pixel of rounding.
  assert.ok(Math.abs(column(1024) - 336) <= 1);
  assert.ok(Math.abs(column(1280) - 443) <= 1);
  for (const [breakpoint, vw, row, gap] of cases) {
    const name = nameWidth(breakpoint, 'cm', row, gap);
    assert.ok(name >= 58, `${breakpoint} at ${vw}px: ${name.toFixed(0)}px left for the name`);
    // Twelve equal tracks used to give the name three of them: it is not narrower than that from 1100px up.
    if (vw >= 1100) {
      const old = (3 * (row - 11 * (breakpoint === 'sm' ? 6 : gap))) / 12 + 2 * gap;
      assert.ok(name >= old, `${breakpoint} at ${vw}px: name ${name.toFixed(0)}px, was ${old.toFixed(0)}px`);
    }
  }
  // In millimetres the 84px floor costs the name a few pixels at 1024px, never below 50px.
  assert.ok(nameWidth('lg', 'mm', 336, 4) >= 50);
});
