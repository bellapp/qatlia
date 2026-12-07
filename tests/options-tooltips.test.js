const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// 07/12/2026 (user screenshot): the help bubble of the « Tarification » card
// hung on the whole card, so it opened over the labour and edge fields while
// they were being filled. The bubbles of the cards that hold a field (blade,
// margin, pricing) now hang on the card title only.

const source = fs.readFileSync(path.join(__dirname, '..', 'src/components/OptionsPanel.tsx'), 'utf8');

/** The JSX between `<Tooltip text={t('<key>')}>` and its closing tag. */
function tooltipBody(key) {
  const start = source.indexOf(`<Tooltip text={t('${key}')}>`);
  assert.ok(start >= 0, `${key} tooltip is present`);
  const end = source.indexOf('</Tooltip>', start);
  return source.slice(start, end);
}

for (const [key, title] of [
  ['options.pricing.tooltip', 'options.pricing.title'],
  ['options.kerf.tooltip', 'options.kerf.title'],
  ['options.margin.tooltip', 'options.margin.title'],
]) {
  test(`the ${key} bubble hangs on the card title, never over a field`, () => {
    const body = tooltipBody(key);
    assert.match(body, new RegExp(title.replace(/\./g, '\\.')));
    assert.doesNotMatch(body, /<input|<select|<label/);
  });
}
