const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadComponentModule, renderComponent } = require('./helpers/render-component');
const { loadTsModule } = require('./helpers/load-ts-module');

// Owner, 2026-12-04 (mockup tab « 2 · Menu ⋮ »): each piece row keeps only
// swap and grain (or handle); duplicate, colour and delete move into a « ⋮ »
// menu, which also offers « Voir sur le plan » when the piece is on the plan.

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MANAGER = 'src/components/PiecesManager.tsx';
const MENU = 'src/components/PieceRowMenu.tsx';
const MENU_SRC = read(MENU);

const PIECES = [
  { id: 'a', name: 'Côté', height: 60, width: 40, quantity: 2, color: '#112233' },
  { id: 'b', name: 'Fond', height: 80, width: 50, quantity: 1, color: '#445566' },
];

function renderManager(props = {}, locale = 'fr') {
  // The edge picker's useLayoutEffect warns on every server render; the markup is what is checked here.
  const error = console.error;
  console.error = (...args) => {
    if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) error(...args);
  };
  try {
    return renderComponent(
      MANAGER,
      'PiecesManager',
      { pieces: PIECES, onUpdatePieces: () => {}, defaultMaterial: 'mdf', displayUnit: 'cm', ...props },
      locale,
    );
  } finally {
    console.error = error;
  }
}

/** The markup of each piece row, in order. */
function rows(html) {
  const parts = html.split('data-testid="piece-row"').slice(1);
  return parts.map((part) => part.slice(0, part.indexOf('data-testid="pieces-inline-add"') >= 0 ? part.indexOf('data-testid="pieces-inline-add"') : undefined));
}

/** The opening tags of the buttons of a chunk of markup. */
const buttons = (html) => html.match(/<button\b[^>]*>/g) || [];
const attr = (tag, name) => {
  const value = (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
  return value === undefined ? value : value.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
};

/** The actions cell of a row: everything after the edge picker. */
function actionsOf(row) {
  const at = row.indexOf('data-testid="edge-picker-btn"');
  assert.ok(at > 0, 'the row has its edge picker');
  return row.slice(row.indexOf('</button>', at) + '</button>'.length);
}

test('a row keeps swap, grain (or handle) and « ⋮ », nothing else', () => {
  for (const handlePanel of [false, true]) {
    const html = renderManager({ handlePanel });
    const all = rows(html);
    assert.equal(all.length, 2);
    for (const [i, row] of all.entries()) {
      const actions = buttons(actionsOf(row));
      assert.equal(actions.length, 3, `row ${i + 1}: three buttons in the actions cell`);
      assert.match(attr(actions[0], 'aria-label'), /^Permuter hauteur et largeur de /);
      if (handlePanel) assert.equal(attr(actions[1], 'data-testid'), 'piece-handle');
      else assert.match(attr(actions[1], 'aria-label'), /^Changer le ramage de /);
      assert.equal(attr(actions[2], 'data-testid'), 'piece-menu-btn');
      // Duplicate, colour and delete are no longer row buttons.
      assert.doesNotMatch(row, /data-testid="piece-duplicate"|aria-label="Supprimer"|aria-label="Dupliquer/);
    }
  }
});

test('« ⋮ » is three vertical dots, round, without a background while closed', () => {
  const html = renderManager();
  const trigger = buttons(actionsOf(rows(html)[0]))[2];
  assert.equal(attr(trigger, 'aria-label'), "Plus d'actions pour la pièce Côté");
  assert.equal(attr(trigger, 'aria-haspopup'), 'menu');
  assert.equal(attr(trigger, 'aria-expanded'), 'false');
  const classes = attr(trigger, 'class').split(/\s+/);
  assert.ok(classes.includes('rounded-full'));
  assert.deepEqual(classes.filter((c) => /^(?:[\w-]+:)*bg-/.test(c) && !/^hover:/.test(c) && !/^dark:/.test(c)), [], 'no background when closed');
  assert.ok(classes.includes('hover:bg-studio-field'), 'a light round background on hover');
  assert.ok(classes.includes('text-slate-700') && classes.includes('dark:text-slate-200'), 'dark dots');
  assert.ok(classes.includes('ms-1'), 'a few pixels away from the two buttons before it');
  // At least the other buttons' 18px box at every width (20/24/20/24px).
  assert.match(attr(trigger, 'class'), /\bw-5 h-5 sm:w-6 sm:h-6 lg:w-5 lg:h-5 xl:w-6 xl:h-6\b/);
  // Lit while open only.
  assert.match(MENU_SRC, /shown \? 'bg-studio-field' : ''/);
  // The icon: lucide's vertical ellipsis.
  assert.match(MENU_SRC, /import \{[^}]*\bEllipsisVertical\b[^}]*\} from 'lucide-react'/);
  assert.match(MENU_SRC, /<EllipsisVertical className="w-4 h-4" aria-hidden="true" \/>/);
  // The piece colour stays in sight: a small dot in the button's corner.
  const dot = actionsOf(rows(html)[0]).match(/<span[^>]*data-testid="piece-menu-color-dot"[^>]*>/);
  assert.ok(dot, 'the colour dot');
  assert.match(dot[0], /background-color:#112233/);
});

test('the « ⋮ » follows the rows\' disabled state', () => {
  const html = renderManager({ disabled: true });
  for (const row of rows(html)) {
    const actions = buttons(actionsOf(row));
    for (const button of actions) assert.match(button, /\sdisabled=""/);
  }
});

test('the colour input stays in the row, out of sight, opened from the menu', () => {
  const row = rows(renderManager())[0];
  const input = row.match(/<input[^>]*type="color"[^>]*>/);
  assert.ok(input, 'the colour input is still in the row');
  assert.match(input[0], /class="sr-only"/);
  assert.match(input[0], /tabindex="-1"/);
  assert.match(input[0], /value="#112233"/);
  assert.match(input[0], /aria-label="Couleur Côté"/);
  const source = read(MANAGER);
  assert.match(source, /onPickColor=\{\(\) => openColorPicker\(colorInputId\)\}/);
  assert.match(source, /input\.showPicker\(\)/);
  assert.match(source, /input\.click\(\)/);
});

test('the menu lists « Voir sur le plan », « Dupliquer », « Couleur », a separator, then « Supprimer » in red', () => {
  const noop = () => {};
  const html = renderComponent(MENU, 'PieceMenuList', {
    color: '#abcdef', onLocate: noop, onDuplicate: noop, onPickColor: noop, onRemove: noop, onDone: noop,
  });
  const items = [...html.matchAll(/<(button|div)\b([^>]*)>/g)].map((m) => ({ tag: m[1], attrs: m[2] }));
  assert.deepEqual(items.map((item) => (item.attrs.match(/role="(\w+)"/) || [])[1]), ['menuitem', 'menuitem', 'menuitem', 'separator', 'menuitem']);
  assert.deepEqual(
    items.map((item) => (item.attrs.match(/data-testid="([^"]+)"/) || [])[1]),
    ['piece-menu-locate', 'piece-duplicate', 'piece-menu-color', undefined, 'piece-menu-delete'],
  );
  const text = html.replace(/<[^>]+>/g, '|').split('|').filter(Boolean);
  assert.deepEqual(text, ['Voir sur le plan', 'Dupliquer', 'Couleur', 'Supprimer']);
  // Each item is at least 40px tall, icon then label.
  for (const item of items.filter((i) => i.tag === 'button')) assert.match(item.attrs, /\bmin-h-10\b/);
  assert.match(html, /<button[^>]*data-testid="piece-menu-locate"[^>]*class="[^"]*\bbg-amber-500\/10\b[^"]*"[^>]*>\s*<svg[^>]*lucide-eye/);
  assert.match(html, /<button[^>]*data-testid="piece-menu-delete"[^>]*class="[^"]*\btext-rose-600\b[^"]*"[^>]*>\s*<svg[^>]*lucide-trash/);
  assert.match(html, /lucide-copy/);
  assert.match(html, /lucide-palette/);
  // « Couleur » shows the current colour.
  assert.match(html, /data-testid="piece-menu-color"[\s\S]*background-color:#abcdef/);

  // Without onLocate, the item is absent, not disabled.
  const without = renderComponent(MENU, 'PieceMenuList', { color: '#abcdef', onDuplicate: noop, onPickColor: noop, onRemove: noop, onDone: noop });
  assert.doesNotMatch(without, /piece-menu-locate|Voir sur le plan/);
  assert.equal((without.match(/role="menuitem"/g) || []).length, 3);
});

test('every item runs its action, then closes the menu', () => {
  const { PieceMenuList } = loadComponentModule(MENU);
  const calls = [];
  const element = PieceMenuList({
    color: '#000000',
    onLocate: () => calls.push('locate'),
    onDuplicate: () => calls.push('duplicate'),
    onPickColor: () => calls.push('color'),
    onRemove: () => calls.push('remove'),
    onDone: () => calls.push('done'),
  });
  const clickable = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(walk);
    if (node.props?.onClick) clickable.push(node.props.onClick);
    walk(node.props?.children);
  };
  walk(element);
  assert.equal(clickable.length, 4);
  clickable.forEach((click) => click());
  assert.deepEqual(calls, ['locate', 'done', 'duplicate', 'done', 'color', 'done', 'remove', 'done']);
});

test('the menu follows the edge picker popover: portal, fixed, flips up, closes outside and on Escape', () => {
  assert.match(MENU_SRC, /createPortal\(/);
  assert.match(MENU_SRC, /document\.body/);
  assert.match(MENU_SRC, /role="menu"/);
  assert.match(MENU_SRC, /className="fixed z-\[100\]/);
  assert.match(MENU_SRC, /const fitsBelow = window\.innerHeight - r\.bottom >= menuHeight/);
  assert.match(MENU_SRC, /window\.addEventListener\('resize', place\)/);
  assert.match(MENU_SRC, /window\.addEventListener\('scroll', place, true\)/);
  assert.match(MENU_SRC, /document\.addEventListener\('pointerdown', handlePointerDown\)/);
  assert.match(MENU_SRC, /event\.key === 'Escape'\) \{\s*onOpenChange\(false\);\s*triggerRef\.current\?\.focus\(\);/);
  // Aligned to the end side of ⋮, whatever the direction.
  assert.match(MENU_SRC, /const aligned = dir === 'rtl' \? r\.left : r\.right - MENU_WIDTH;/);
  assert.match(MENU_SRC, /dir=\{dir\}/);
  // Keyboard: the first item takes the focus, arrows and Tab move through the items.
  assert.match(MENU_SRC, /querySelector<HTMLElement>\('\[role="menuitem"\]'\)\?\.focus\(\)/);
  assert.match(MENU_SRC, /'ArrowDown'/);
  assert.match(MENU_SRC, /'ArrowUp'/);
  assert.match(MENU_SRC, /event\.key === 'Tab'/);
  // A disabled ⋮ never shows its menu.
  assert.match(MENU_SRC, /const shown = open && !disabled;/);
});

test('one menu at a time: the open row is held by PiecesManager', () => {
  const source = read(MANAGER);
  assert.match(source, /const \[menuOpenFor, setMenuOpenFor\] = useState<string \| null>\(null\);/);
  assert.match(source, /open=\{menuOpenFor !== null && menuOpenFor === \(piece\.id \|\| String\(index\)\)\}/);
  assert.match(source, /onOpenChange=\{\(open\) => setMenuOpenFor\(open \? piece\.id \|\| String\(index\) : null\)\}/);
  // The actions reuse the existing handlers.
  assert.match(source, /onDuplicate=\{\(\) => handleDuplicate\(piece\.id \|\| ''\)\}/);
  assert.match(source, /onRemove=\{\(\) => handleRemove\(piece\.id \|\| ''\)\}/);
});

test('« Voir sur le plan » needs both locate props; without them the rows are as before', () => {
  const source = read(MANAGER);
  assert.match(source, /const canLocate = !!onLocatePiece && !!piece\.id && !!locatablePieceIds\?\.has\(piece\.id\);/);
  assert.match(source, /onLocate=\{canLocate \? \(\) => onLocatePiece\?\.\(piece\.id \|\| ''\) : undefined\}/);
  for (const prop of ['locatablePieceIds?: ReadonlySet<string>;', 'locatedPieceId?: string | null;', 'onLocatePiece?: (id: string) => void;']) {
    assert.ok(source.includes(prop), prop);
  }
  // Without the props, no row is located.
  assert.doesNotMatch(renderManager(), /data-located/);
});

test('the located row is tinted amber and marked', () => {
  const html = renderManager({ locatablePieceIds: new Set(['a', 'b']), locatedPieceId: 'b', onLocatePiece: () => {} });
  const tags = [...html.matchAll(/<div([^>]*data-testid="piece-row"[^>]*)>/g)].map((m) => m[1]);
  assert.equal(tags.length, 2);
  assert.doesNotMatch(tags[0], /data-located/);
  assert.match(tags[1], /data-located="true"/);
  assert.match(tags[1], /data-piece-id="b"/);
  assert.match(tags[1], /\bbg-amber-400\/20\b/);
  assert.doesNotMatch(tags[0], /bg-amber-400\/20/);
  // Brought into view inside the list's own box, never by scrolling the page.
  const source = read(MANAGER);
  const effect = source.slice(source.indexOf('// A piece located from the plan'), source.indexOf('const [newHeight'));
  assert.match(effect, /list\.scrollBy\(/);
  assert.doesNotMatch(effect, /\.scrollIntoView\(/);
});

test('nothing in the « ⋮ » button changes width on hover', () => {
  const trigger = MENU_SRC.slice(MENU_SRC.indexOf('data-testid="piece-menu-btn"'), MENU_SRC.indexOf('<EllipsisVertical'));
  assert.doesNotMatch(trigger, /hover:(?:[\w-]+:)*(?:w|h|min-w|max-w|p|px|mx|ms|me|gap|scale)-/);
  assert.doesNotMatch(trigger, /transition-all/);
});

// --- texts ---------------------------------------------------------------

const catalogs = {
  fr: loadTsModule('src/i18n/messages/fr.ts').fr,
  en: loadTsModule('src/i18n/messages/en.ts').en,
  ar: loadTsModule('src/i18n/messages/ar.ts').ar,
};
const at = (catalog, keys) => keys.split('.').reduce((node, key) => (node == null ? node : node[key]), catalog);
const placeholdersOf = (value) => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const KEYS = [
  'pieces.row.menuAria',
  'pieces.row.menu.locate',
  'pieces.row.menu.duplicate',
  'pieces.row.menu.color',
  'pieces.row.menu.delete',
  'atelier.locate.barAria',
  'atelier.locate.title',
  'atelier.locate.copies.one',
  'atelier.locate.copies.many',
  'atelier.locate.onPanel',
  'atelier.locate.onPanels',
  'atelier.locate.prev',
  'atelier.locate.next',
  'atelier.locate.close',
  'atelier.locate.tabMark',
];

test('the new keys exist in fr, en and ar, with the same placeholders, translated, in Arabic script', () => {
  for (const key of KEYS) {
    const holders = {};
    for (const [locale, catalog] of Object.entries(catalogs)) {
      const value = at(catalog, key);
      assert.equal(typeof value, 'string', `${locale} ${key}`);
      assert.ok(value.trim().length > 0, `${locale} ${key} is empty`);
      holders[locale] = placeholdersOf(value);
    }
    assert.deepEqual(holders.en, holders.fr, key);
    assert.deepEqual(holders.ar, holders.fr, key);
    assert.notEqual(at(catalogs.en, key), at(catalogs.fr, key), `${key} is translated into English`);
    assert.match(at(catalogs.ar, key), /[؀-ۿ]/, `${key} is written in Arabic`);
    // Never a word about credits.
    for (const catalog of Object.values(catalogs)) assert.doesNotMatch(at(catalog, key), /crédit|credit|رصيد/i, key);
  }
  for (const catalog of Object.values(catalogs)) {
    assert.match(at(catalog, 'atelier.locate.copies.one'), /\{count\}/);
    assert.match(at(catalog, 'atelier.locate.copies.many'), /\{count\}/);
  }
  assert.equal(catalogs.fr.pieces.row.menuAria, "Plus d'actions pour la pièce {name}");
  assert.equal(catalogs.fr.pieces.row.menu.locate, 'Voir sur le plan');
  assert.equal(catalogs.ar.pieces.row.menu.locate, 'شوف فالخطة');
  // The Arabic menu reuses the words the row already used.
  assert.ok(catalogs.ar.pieces.row.duplicateTitle.includes(catalogs.ar.pieces.row.menu.duplicate));
  assert.equal(catalogs.ar.pieces.row.menu.delete, catalogs.ar.pieces.row.deleteAria);
  assert.equal(catalogs.ar.pieces.row.menu.color, catalogs.ar.pieces.quickAdd.colorLabel);
});
