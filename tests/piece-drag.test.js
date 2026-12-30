const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');
const { loadComponentModule } = require('./helpers/render-component');

// Dragging a piece in « Modifier à la main »: the real hook, given the events a
// browser sends. One pixel is one centimetre, and the panel starts at 0, 0.
// What the browser does with them (scrolling, tapping) is tried on the page.

const { openSession, tapPiece, turnSelected, setSelectedAside, stateOf } = loadTsModule('src/lib/manual-session.ts');
const { openManualBoard } = loadTsModule('src/lib/cutting/manual-plan.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const PANEL = { id: 's', width: 208, height: 278, kerf: 0.3, margin: 0, material: 'mdf', pricePerSheet: 500 };
const piece = (id, height, width) => ({ id, name: id, height, width, quantity: 1, rotatable: true });
function two() {
  const pieces = [piece('a', 100, 50), piece('b', 60, 40)];
  const options = {};
  return openSession(openManualBoard(optimizeCutting2D(pieces, [PANEL], { kerfWidth: 3 }), { sheets: [PANEL], options, pieces }), 0);
}
const placed = (session, n) => stateOf(session).plan.placedPieces.find((p) => p.pieceNumber === n);
const middle = (p) => [p.x + p.width / 2, p.y + p.height / 2];

class FakeElement {
  constructor(parentElement = null, pieceNumber = null) { Object.assign(this, { parentElement, pieceNumber, clicks: [] }); }
  closest() { return this.pieceNumber === null ? null : { getAttribute: () => String(this.pieceNumber) }; }
  contains(other) { for (let at = other; at; at = at.parentElement) if (at === this) return true; return false; }
  dispatchEvent(event) { this.clicks.push(event); }
  getBoundingClientRect() { return { top: 0, bottom: PANEL.height }; }
  getScreenCTM() { return { inverse: () => null }; }
}

/** The hook at work on `session`, with what it did. */
function open(session, t) {
  const [viewport, bar] = [new FakeElement(), new FakeElement()];
  const svg = new FakeElement(new FakeElement(viewport));
  const layer = new FakeElement(svg);
  layer.ownerSVGElement = svg;
  const listeners = {};
  const globals = {
    Element: FakeElement,
    MouseEvent: class { constructor(type, init) { Object.assign(this, { type }, init); } },
    DOMPoint: class { constructor(x, y) { Object.assign(this, { x, y }); } matrixTransform() { return this; } },
    document: {
      addEventListener: (type, listener, options) => { listeners[type] = { listener, options }; },
      removeEventListener: (type) => { delete listeners[type]; },
      elementFromPoint: (x, y) => (x >= 0 && y >= 0 && x <= PANEL.width && y <= PANEL.height ? svg : bar),
    },
    window: { innerHeight: 1000, scrollY: 0, addEventListener() {}, removeEventListener() {}, scrollBy() {} },
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
  };
  const before = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  t.after(() => {
    for (const [name, was] of before) {
      if (was) Object.defineProperty(globalThis, name, was);
      else delete globalThis[name];
    }
  });

  const seen = { drag: null, sessions: [] };
  const react = {
    useState: (value) => [value, (next) => { seen.drag = next; }],
    useRef: (current) => ({ current }),
    useEffect: (effect) => { effect(); },
  };
  const { usePieceDrag } = loadComponentModule('src/components/atelier/usePieceDrag.ts', 'fr', { react });
  usePieceDrag({ current: layer }, session, (next) => seen.sessions.push(next));

  const send = (type, event) => {
    const sent = { prevented: false, cancelable: true, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...event };
    listeners[type]?.listener(sent);
    return sent;
  };
  const touch = (type) => (x, y, { target = layer, id = 1, others = [], ...rest } = {}) => {
    const finger = { identifier: id, clientX: x, clientY: y, target };
    const lifted = type === 'touchend' || type === 'touchcancel';
    return send(type, { target, changedTouches: [finger], touches: lifted ? others : [finger, ...others], ...rest });
  };
  return {
    seen, listeners, layer, bar,
    onPiece: (n) => new FakeElement(svg, n),
    onBar: (n) => new FakeElement(bar, n),
    down: touch('touchstart'), move: touch('touchmove'), up: touch('touchend'), lost: touch('touchcancel'),
    mouse: (type, x, y, target) => send(type, { target, clientX: x, clientY: y, button: 0, buttons: type === 'mouseup' ? 0 : 1 }),
  };
}

test('a finger on the piece chosen drags it, and the page stays still', (t) => {
  const session = tapPiece(two(), 2);
  const [x, y] = middle(placed(session, 2));
  const page = open(session, t);
  const target = page.onPiece(2);
  assert.equal(page.down(x, y, { target }).prevented, false, 'it may still be a tap');
  assert.equal(page.move(x + 3, y + 3, { target }).prevented, true, 'at the first move, or the page has started to scroll');
  assert.equal(page.seen.drag, null, 'a finger is never quite still');
  page.move(180, 240, { target });
  assert.ok(page.seen.drag.spot, 'the place it would take shows');
  assert.equal(page.up(180, 240, { target }).prevented, true, 'no tap after it');
  assert.equal(page.seen.drag, null);
  assert.equal(target.clicks.length, 0);
  assert.equal(page.seen.sessions.length, 1);
  const [before, after] = [placed(session, 2), placed(page.seen.sessions[0], 2)];
  assert.ok(after.x > before.x || after.y > before.y, 'moved');
});

test('a finger on any other piece scrolls the page: it is not taken', (t) => {
  for (const session of [two(), tapPiece(two(), 1)]) {
    const [x, y] = middle(placed(session, 2));
    const page = open(session, t);
    const target = page.onPiece(2);
    page.down(x, y, { target });
    assert.equal(page.move(180, 240, { target }).prevented, false);
    assert.equal(page.up(180, 240, { target }).prevented, false);
    assert.deepEqual([page.seen.drag, page.seen.sessions.length], [null, 0]);
  }
});

test('the mouse still takes any piece', (t) => {
  const session = two();
  const [x, y] = middle(placed(session, 2));
  const page = open(session, t);
  page.mouse('mousedown', x, y, page.onPiece(2));
  page.mouse('mousemove', 180, 240, page.layer);
  assert.ok(page.seen.drag);
  page.mouse('mouseup', 180, 240, page.layer);
  assert.equal(page.seen.sessions.length, 2, 'chosen, then moved');
});

test('a waiting piece chosen is dragged from the bar; another one lets the row move sideways', (t) => {
  const session = tapPiece(setSelectedAside(tapPiece(setSelectedAside(tapPiece(session3(), 1)), 2)), 2);
  const other = open(session, t);
  other.down(20, -50, { target: other.onBar(1) });
  assert.equal(other.move(60, -50, { target: other.onBar(1) }).prevented, false);

  const page = open(session, t);
  const target = page.onBar(2);
  page.down(20, -50, { target });
  page.move(40, -40, { target });
  assert.equal(page.seen.drag.spot, null, 'nothing is let go through the bar');
  page.move(150, 200, { target });
  page.up(150, 200, { target });
  assert.ok(placed(page.seen.sessions[0], 2), 'back on the panel');
});
function session3() {
  const pieces = [piece('a', 100, 50), piece('b', 60, 40), piece('c', 30, 20)];
  return openSession(openManualBoard(optimizeCutting2D(pieces, [PANEL], { kerfWidth: 3 }), { sheets: [PANEL], options: {}, pieces }), 0);
}

test('let go over the bar, the piece stays where it was', (t) => {
  const session = tapPiece(two(), 2);
  const [x, y] = middle(placed(session, 2));
  const page = open(session, t);
  page.down(x, y);
  page.move(x, -40);
  page.up(x, -40);
  assert.deepEqual([page.seen.drag, page.seen.sessions.length], [null, 0]);
});

test('a turned piece, which lets the finger through, is dragged as it will lie', (t) => {
  const session = turnSelected(tapPiece(two(), 2));
  const [x, y] = middle(placed(session, 2));
  const page = open(session, t);
  page.down(x, y);
  page.move(150, 200);
  const { width, height } = placed(session, 2);
  assert.deepEqual([page.seen.drag.held.width, page.seen.drag.held.height], [height, width]);
});

test('a tap that shook is a tap still, once', (t) => {
  const session = tapPiece(two(), 2);
  const [x, y] = middle(placed(session, 2));
  const page = open(session, t);
  const target = page.onPiece(2);
  page.down(x, y, { target });
  page.move(x + 3, y, { target });
  // The move was kept from the page: whether the browser still taps is up to it.
  assert.equal(page.up(x + 3, y, { target }).prevented, true);
  assert.deepEqual(target.clicks.map((c) => [c.type, c.bubbles, c.clientX, c.clientY]), [['click', true, x + 3, y]]);
  assert.equal(page.seen.sessions.length, 0);

  page.down(x, y, { target });
  assert.equal(page.up(x, y, { target }).prevented, false, 'a still one is left to the browser');
  assert.equal(target.clicks.length, 1);
});

test('a second finger, or a call coming in, lets the piece go where it was', (t) => {
  const session = tapPiece(two(), 2);
  const [x, y] = middle(placed(session, 2));
  for (const stop of [
    (page) => page.down(20, 20, { id: 2, others: [{ identifier: 1 }] }),
    (page) => page.lost(180, 240),
  ]) {
    const page = open(session, t);
    page.down(x, y);
    page.move(180, 240);
    assert.ok(page.seen.drag);
    stop(page);
    assert.equal(page.seen.drag, null);
    page.move(170, 230);
    page.up(170, 230);
    assert.deepEqual([page.seen.drag, page.seen.sessions.length], [null, 0]);
  }
});

test('a page already scrolling keeps scrolling', (t) => {
  const session = tapPiece(two(), 2);
  const [x, y] = middle(placed(session, 2));
  const page = open(session, t);
  page.down(x, y);
  page.move(180, 240, { cancelable: false });
  page.move(180, 230);
  assert.equal(page.seen.drag, null);
});

test('the browser is told that a move can be kept from the page', (t) => {
  // Without it a listener on the document cannot stop the scrolling.
  const page = open(two(), t);
  assert.equal(page.listeners.touchmove?.options?.passive, false);
  assert.equal(page.listeners.touchend?.options?.passive, false);
});
