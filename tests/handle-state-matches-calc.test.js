const test = require('node:test');
const assert = require('node:assert/strict');
const { loadTsModule } = require('./helpers/load-ts-module');

// The handle button of a piece row must show what the calculation will do.
// The calculation's rotation rule (expandPieces in binpacking.ts) blocks the
// turn when `rotatable === false`, when `grainDirection` is true, or when the
// global « Respect du fil » switch is on: a piece shown as « peut tourner »
// while one of these holds would end up unplaced.

const { pieceHandleState, nextHandleState } = loadTsModule('src/lib/pieces/handle-state.ts');
const { optimizeCutting2D } = loadTsModule('src/lib/cutting/binpacking.ts');

const base = { id: 'p1', name: 'Côté', height: 200, width: 60, quantity: 1 };

test('rule 1: a piece that has not left its handle is « handle », whatever the locks', () => {
  for (const grainLocked of [false, true]) {
    for (const panelHasGrain of [false, true]) {
      assert.equal(pieceHandleState(base, panelHasGrain, grainLocked), 'handle');
      assert.equal(pieceHandleState({ ...base, noHandle: false, grain: 'none', rotatable: false }, panelHasGrain, grainLocked), 'handle');
    }
  }
});

test('rule 2: the global lock, a fixed direction or rotatable false make a piece without a handle « fixed »', () => {
  const free = { ...base, noHandle: true, grain: 'none', grainDirection: false };
  for (const panelHasGrain of [false, true]) {
    assert.equal(pieceHandleState(free, panelHasGrain, false), 'free');
    assert.equal(pieceHandleState(free, panelHasGrain, true), 'fixed');
    assert.equal(pieceHandleState({ ...free, grainDirection: true }, panelHasGrain), 'fixed');
    assert.equal(pieceHandleState({ ...free, rotatable: false }, panelHasGrain), 'fixed');
    assert.equal(pieceHandleState({ ...free, rotatable: true }, panelHasGrain), 'free');
    // The lock defaults to off.
    assert.equal(pieceHandleState(free, panelHasGrain), 'free');
  }
});

test('rule 3: grain « none » is free, an unset grain is free on a panel without grain only', () => {
  const read = { ...base, noHandle: true };
  assert.equal(pieceHandleState({ ...read, grain: 'none' }, true, false), 'free');
  assert.equal(pieceHandleState({ ...read, grain: 'none' }, false, false), 'free');
  assert.equal(pieceHandleState(read, false, false), 'free');
  assert.equal(pieceHandleState(read, true, false), 'fixed');
});

test('rule 4: any other piece without a handle is fixed', () => {
  for (const panelHasGrain of [false, true]) {
    assert.equal(pieceHandleState({ ...base, noHandle: true, grain: 'vertical' }, panelHasGrain), 'fixed');
    assert.equal(pieceHandleState({ ...base, noHandle: true, grain: 'horizontal' }, panelHasGrain), 'fixed');
  }
});

test('the presses: handle → fixed → free → handle, and handle → fixed → handle under the global lock', () => {
  for (const panelHasGrain of [false, true]) {
    const fixed = nextHandleState(base, panelHasGrain, false);
    assert.deepEqual(fixed, { ...base, noHandle: true, grain: 'vertical', grainDirection: true });
    const free = nextHandleState(fixed, panelHasGrain, false);
    assert.deepEqual(free, { ...base, noHandle: true, grain: 'none', grainDirection: false });
    assert.deepEqual(nextHandleState(free, panelHasGrain, false), base);

    // Under the lock free cannot exist: fixed goes straight back to the handle.
    const lockedFixed = nextHandleState(base, panelHasGrain, true);
    assert.deepEqual(lockedFixed, { ...base, noHandle: true, grain: 'vertical', grainDirection: true });
    assert.equal(pieceHandleState(lockedFixed, panelHasGrain, true), 'fixed');
    assert.deepEqual(nextHandleState(lockedFixed, panelHasGrain, true), base);
  }
});

test('fixed → free takes the rotatable false off, so the shown « free » is real', () => {
  const stuck = { ...base, noHandle: true, grain: 'vertical', grainDirection: true, rotatable: false };
  const freed = nextHandleState(stuck, false, false);
  assert.equal('rotatable' in freed, false);
  assert.equal(freed.grain, 'none');
  assert.equal(freed.grainDirection, false);
  assert.equal(pieceHandleState(freed, false, false), 'free');
  assert.equal(pieceHandleState(freed, true, false), 'free');
});

test('the press does not change the piece it is given', () => {
  const piece = { ...base, noHandle: true, grain: 'vertical', grainDirection: true, rotatable: false, edges: { left: true } };
  const frozen = JSON.stringify(piece);
  nextHandleState(piece, false, false);
  nextHandleState(piece, true, true);
  assert.equal(JSON.stringify(piece), frozen);
});

const STARTS = {
  plain: base,
  'rotatable false': { ...base, rotatable: false },
  'grainDirection true': { ...base, grainDirection: true },
  'noHandle alone': { ...base, noHandle: true },
  'noHandle, none, grainDirection true': { ...base, noHandle: true, grain: 'none', grainDirection: true },
};

test('under every lock, the cycle gets back to the handle within 3 presses, one new state per press', () => {
  for (const grainLocked of [false, true]) {
    for (const panelHasGrain of [false, true]) {
      for (const [label, start] of Object.entries(STARTS)) {
        const where = `${label} | grainLocked ${grainLocked} | panelHasGrain ${panelHasGrain}`;
        let piece = start;
        let back = pieceHandleState(piece, panelHasGrain, grainLocked) === 'handle' ? 0 : -1;
        const seen = [pieceHandleState(piece, panelHasGrain, grainLocked)];
        for (let press = 1; press <= 3; press++) {
          const next = nextHandleState(piece, panelHasGrain, grainLocked);
          const state = pieceHandleState(next, panelHasGrain, grainLocked);
          assert.notEqual(state, seen[seen.length - 1], `${where}: press ${press} did not move (${seen.join(' → ')} → ${state})`);
          seen.push(state);
          piece = next;
          if (state === 'handle' && back < 0) back = press;
        }
        assert.ok(back >= 0 && back <= 3, `${where}: never back to handle (${seen.join(' → ')})`);
        // Under the lock free is never shown.
        if (grainLocked) assert.equal(seen.includes('free'), false, `${where}: free under the lock (${seen.join(' → ')})`);
      }
    }
  }
});

// --- the shown state agrees with the calculation -------------------------------

const J_SHEET = { id: 's0', height: 275, width: 120.1, kerf: 0.3, margin: 0, material: 'mdf', quantity: 1, hasHandleProfile: true };
const OPTIONS = {
  kerfWidth: 3, showLabels: true, singleSheetOnly: false, considerMaterial: false, edgeBanding: false,
  grainDirection: false, optimizationPriority: 'min_waste',
};
// The spec's plinthe: 7 × 263.2 only fits the 120.1-wide panel turned.
const PLINTHE = { id: 'pl', name: 'Plinthe', height: 7, width: 263.2, quantity: 1, material: 'mdf' };

function placedCount(piece, panelHasGrain, grainLocked) {
  const sheet = { ...J_SHEET, ...(panelHasGrain ? { hasGrain: true } : {}) };
  const result = optimizeCutting2D([piece], [sheet], { ...OPTIONS, grainDirection: grainLocked });
  return result.placedPieces.length;
}

test('the plinthe: « free » is placed (turned), « fixed » is unplaced, under every lock', () => {
  const variants = {
    'noHandle alone': { ...PLINTHE, noHandle: true },
    free: { ...PLINTHE, noHandle: true, grain: 'none', grainDirection: false },
    'free + rotatable true': { ...PLINTHE, noHandle: true, grain: 'none', rotatable: true },
    'free + grainDirection true (second swap)': { ...PLINTHE, noHandle: true, grain: 'none', grainDirection: true },
    'free + rotatable false (quick-add, import)': { ...PLINTHE, noHandle: true, grain: 'none', rotatable: false },
    'vertical fixed': { ...PLINTHE, noHandle: true, grain: 'vertical', grainDirection: true },
    horizontal: { ...PLINTHE, noHandle: true, grain: 'horizontal' },
  };
  let freeSeen = 0;
  let fixedSeen = 0;
  for (const grainLocked of [false, true]) {
    for (const panelHasGrain of [false, true]) {
      for (const [label, piece] of Object.entries(variants)) {
        const where = `${label} | grainLocked ${grainLocked} | panelHasGrain ${panelHasGrain}`;
        const state = pieceHandleState(piece, panelHasGrain, grainLocked);
        const placed = placedCount(piece, panelHasGrain, grainLocked);
        if (state === 'free') {
          freeSeen++;
          assert.equal(placed, 1, `${where}: shown free but not placed`);
        } else if (state === 'fixed') {
          fixedSeen++;
          assert.equal(placed, 0, `${where}: shown fixed but the calculation turned it`);
        }
      }
    }
  }
  assert.ok(freeSeen > 0 && fixedSeen > 0);
});

test('every state the presses reach agrees with the calculation, under every lock', () => {
  for (const grainLocked of [false, true]) {
    for (const panelHasGrain of [false, true]) {
      for (const start of [PLINTHE, { ...PLINTHE, rotatable: false }, { ...PLINTHE, grainDirection: true }]) {
        let piece = start;
        for (let press = 0; press <= 3; press++) {
          const state = pieceHandleState(piece, panelHasGrain, grainLocked);
          const where = `press ${press} ${state} | grainLocked ${grainLocked} | panelHasGrain ${panelHasGrain} | ${JSON.stringify(start)}`;
          if (state === 'free') assert.equal(placedCount(piece, panelHasGrain, grainLocked), 1, where);
          if (state === 'fixed') assert.equal(placedCount(piece, panelHasGrain, grainLocked), 0, where);
          piece = nextHandleState(piece, panelHasGrain, grainLocked);
        }
      }
    }
  }
});
