/**
 * Scores what a model read on a cut-list photo against the list checked by
 * hand. A line is [height, width, quantity, edgesHeight, edgesWidth]; in the
 * checked list a value may be an array of accepted values, for a digit nobody
 * can settle from the photo ([13, 15]).
 */

const FIELDS = ['height', 'width', 'quantity', 'edgesHeight', 'edgesWidth'];

const matches = (expected, got) =>
  (Array.isArray(expected) ? expected : [expected]).some((value) => Math.abs(value - got) < 0.01);

/** A piece as readCutList returns it, as a line. */
function toLine(piece) {
  const edges = piece.edges || {};
  return [
    piece.height,
    piece.width,
    piece.quantity,
    Number(!!edges.left) + Number(!!edges.right),
    Number(!!edges.top) + Number(!!edges.bottom),
  ];
}

const wrongFields = (expected, got) => FIELDS.filter((_, i) => !matches(expected[i], got[i]));

/**
 * Pairs the two lists whatever their order: a sheet in two columns may be read
 * down or across, and the cutting plan is the same. The closest lines are
 * paired first, the nearest in the list on a tie. Lines with more than three
 * wrong fields are never paired: one is missing, the other is extra.
 */
function pairLines(expected, got) {
  const candidates = [];
  expected.forEach((want, i) => got.forEach((read, j) => {
    const wrong = wrongFields(want, read).length;
    if (wrong <= 3) candidates.push({ i, j, wrong, distance: Math.abs(i - j) });
  }));
  candidates.sort((a, b) => a.wrong - b.wrong || a.distance - b.distance);
  const readOf = new Map();
  const used = new Set();
  for (const { i, j } of candidates) {
    if (readOf.has(i) || used.has(j)) continue;
    readOf.set(i, j);
    used.add(j);
  }
  return [
    ...expected.map((want, i) => [want, readOf.has(i) ? got[readOf.get(i)] : null]),
    ...got.filter((_, j) => !used.has(j)).map((read) => [null, read]),
  ];
}

/** `got` null: the read failed, every line is missing. */
function scoreSheet(expected, got) {
  const result = { lines: expected.length, right: 0, missing: 0, extra: 0, wrongSize: 0, wrongQuantity: 0, wrongEdges: 0, errors: [] };
  for (const [want, read] of pairLines(expected, got || [])) {
    if (!read) {
      result.missing++;
      result.errors.push({ want, read: null });
      continue;
    }
    if (!want) {
      result.extra++;
      result.errors.push({ want: null, read });
      continue;
    }
    const wrong = wrongFields(want, read);
    if (wrong.length === 0) {
      result.right++;
      continue;
    }
    if (wrong.includes('height') || wrong.includes('width')) result.wrongSize++;
    if (wrong.includes('quantity')) result.wrongQuantity++;
    if (wrong.includes('edgesHeight') || wrong.includes('edgesWidth')) result.wrongEdges++;
    result.errors.push({ want, read });
  }
  result.perfect = result.right === result.lines && result.extra === 0;
  return result;
}

module.exports = { toLine, scoreSheet };
