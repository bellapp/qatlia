/**
 * An in-memory Supabase client that really filters, orders, inserts, updates
 * and deletes, for tests of requests running side by side (fake-supabase.js
 * records the filters without applying them). Only what the photo reads use.
 * `unique`: the column of a table that takes each value once (null aside).
 * `numbered`: the tables whose ids are numbers, as `whatsapp_messages`' are.
 * `rpc(name, args)`: what a database function answers.
 */
function createMemoryDb(tables = {}, { unique = {}, numbered = [], rpc = async () => ({ data: null, error: null }) } = {}) {
  let nextId = 0;
  let lastStamp = 0;

  /** « summary->details->>notAList », or a plain column. */
  const valueAt = (row, column) =>
    column.split(/->>?/).reduce((value, key) => (value === null || value === undefined ? undefined : value[key]), row);
  const stamp = () => {
    lastStamp = Math.max(lastStamp + 1, Date.now());
    return new Date(lastStamp).toISOString();
  };
  const project = (row, columns) => {
    if (!columns || columns === '*') return { ...row };
    return Object.fromEntries(
      columns.split(',').map((part) => {
        const [alias, path] = part.trim().split(/:(.*)/);
        return [alias, valueAt(row, path || alias) ?? null];
      }),
    );
  };

  function from(name) {
    tables[name] ??= [];
    const filters = [];
    let action = { type: 'select' };
    let columns = null;
    let order = null;
    let limit = Infinity;
    let single = false;

    const run = () => {
      const rows = tables[name];
      if (action.type === 'insert') {
        const taken = (added) => unique[name] && (added[unique[name]] ?? null) !== null && rows.some((row) => row[unique[name]] === added[unique[name]]);
        if ([].concat(action.row).some(taken)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
        if (Array.isArray(action.row)) {
          rows.push(...action.row.map((row) => ({ id: `r${(nextId += 1)}`, created_at: stamp(), ...row })));
          return { data: null, error: null };
        }
        nextId += 1;
        const row = { id: numbered.includes(name) ? nextId : `r${nextId}`, created_at: stamp(), ...action.row };
        rows.push(row);
        return { data: single ? project(row, columns) : [project(row, columns)], error: null };
      }
      let found = rows.filter((row) => filters.every((keep) => keep(row)));
      if (action.type === 'update') for (const row of found) Object.assign(row, action.row);
      if (action.type === 'delete') tables[name] = rows.filter((row) => !found.includes(row));
      if (order) {
        const [column, { ascending = true } = {}] = order;
        found = [...found].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (ascending ? 1 : -1));
      }
      const data = found.slice(0, limit).map((row) => project(row, columns));
      return { data: single ? data[0] ?? null : data, error: null };
    };
    // A request takes a moment, so requests side by side interleave.
    const execute = () => new Promise((resolve) => setImmediate(() => resolve(run())));

    const chain = {
      select: (value) => ((columns = value), chain),
      insert: (row) => ((action = { type: 'insert', row }), chain),
      update: (row) => ((action = { type: 'update', row }), chain),
      delete: () => ((action = { type: 'delete' }), chain),
      eq: (column, value) => (filters.push((row) => valueAt(row, column) === value), chain),
      neq: (column, value) => (filters.push((row) => valueAt(row, column) !== value), chain),
      in: (column, values) => (filters.push((row) => values.includes(valueAt(row, column))), chain),
      gt: (column, value) => (filters.push((row) => valueAt(row, column) > value), chain),
      gte: (column, value) => (filters.push((row) => valueAt(row, column) >= value), chain),
      lt: (column, value) => (filters.push((row) => valueAt(row, column) < value), chain),
      is: (column, value) => (filters.push((row) => (valueAt(row, column) ?? null) === value), chain),
      not: (column, _is, value) => (filters.push((row) => (valueAt(row, column) ?? null) !== value), chain),
      order: (...args) => ((order ??= args), chain),
      limit: (value) => ((limit = value), chain),
      single: () => ((single = true), execute()),
      maybeSingle: () => ((single = true), execute()),
      then: (resolve, reject) => execute().then(resolve, reject),
    };
    return chain;
  }

  return { client: { from, rpc }, rows: (name) => tables[name] ?? [] };
}

module.exports = { createMemoryDb };
