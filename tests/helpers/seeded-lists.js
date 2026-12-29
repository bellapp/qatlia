// Piece lists drawn at random from a seed: the same ones at every run. Shared
// by the tests of the manual mode, which move pieces on real computed plans.

function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function seededLists(count, seed = 7) {
  const next = randomFrom(seed);
  const whole = (min, max) => min + Math.floor(next() * (max - min + 1));
  return Array.from({ length: count }, () => Array.from({ length: whole(3, 14) }, (_, i) => ({
    id: `h${i}`, name: `h${i}`, height: whole(10, 190), width: whole(5, 95), quantity: whole(1, 4), rotatable: true,
  })));
}

/** 150 small pieces: a panel as loaded as a workshop makes them. */
const HEAVY_LIST = [
  { id: 'a', name: 'a', height: 24, width: 14, quantity: 90, rotatable: true },
  { id: 'b', name: 'b', height: 31, width: 9, quantity: 60, rotatable: true },
];

const EPS = 1e-6;
/** Closer than the blade on both axes: they overlap, or the saw has no room between them. */
function tooClose(a, b, kerf) {
  return a.x < b.x + b.width + kerf - EPS && b.x < a.x + a.width + kerf - EPS
    && a.y < b.y + b.height + kerf - EPS && b.y < a.y + a.height + kerf - EPS;
}

function inside(rect, area) {
  return rect.x >= area.x - EPS && rect.y >= area.y - EPS
    && rect.x + rect.width <= area.x + area.width + EPS && rect.y + rect.height <= area.y + area.height + EPS;
}

module.exports = { randomFrom, seededLists, HEAVY_LIST, tooClose, inside };
