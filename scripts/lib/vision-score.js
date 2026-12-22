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
 * Pairs the two lists in order, so one skipped line does not make every line
 * after it wrong. A missing or an extra line costs 3, a wrong field 1: a line
 * with more than three wrong fields may still be paired, never cheaper than
 * one missing plus one extra (6).
 */
function align(expected, got) {
  const GAP = 3;
  const cost = Array.from({ length: expected.length + 1 }, () => new Array(got.length + 1).fill(0));
  for (let i = 1; i <= expected.length; i++) cost[i][0] = i * GAP;
  for (let j = 1; j <= got.length; j++) cost[0][j] = j * GAP;
  for (let i = 1; i <= expected.length; i++) {
    for (let j = 1; j <= got.length; j++) {
      cost[i][j] = Math.min(
        cost[i - 1][j - 1] + wrongFields(expected[i - 1], got[j - 1]).length,
        cost[i - 1][j] + GAP,
        cost[i][j - 1] + GAP,
      );
    }
  }
  const pairs = [];
  let i = expected.length;
  let j = got.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + wrongFields(expected[i - 1], got[j - 1]).length) {
      pairs.unshift([expected[--i], got[--j]]);
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + GAP) {
      pairs.unshift([expected[--i], null]);
    } else {
      pairs.unshift([null, got[--j]]);
    }
  }
  return pairs;
}

/** `got` null: the read failed, every line is missing. */
function scoreSheet(expected, got) {
  const result = { lines: expected.length, right: 0, missing: 0, extra: 0, wrongSize: 0, wrongQuantity: 0, wrongEdges: 0, errors: [] };
  for (const [want, read] of align(expected, got || [])) {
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
