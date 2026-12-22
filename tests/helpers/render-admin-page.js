const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { loadComponentModule } = require('./render-component');

/** Every `SortableTable` element of a rendered tree, in page order. */
function sortableTables(node) {
  if (Array.isArray(node)) return node.flatMap(sortableTables);
  if (!React.isValidElement(node)) return [];
  if (node.type.name === 'SortableTable') return [node];
  return sortableTables(node.props.children);
}

/**
 * Runs a real back office page (path under admin/(secure)) as the signed-in
 * admin, on the given database client. Returns its HTML and its tables.
 */
async function renderAdminPage(file, db, props = {}) {
  const page = loadComponentModule(`src/app/(site)/admin/(secure)/${file}`, 'fr', {
    '@/lib/admin/auth': { requireAdminPage: async () => {} },
    '@/lib/admin/db': { getAdminDb: () => db },
  }).default;
  const tree = await page(props);
  return {
    html: renderToStaticMarkup(tree),
    tables: sortableTables(tree).map((table) => ({ ...table.props, html: renderToStaticMarkup(table) })),
  };
}

module.exports = { renderAdminPage };
