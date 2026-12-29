const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { renderComponent } = require('./helpers/render-component');

// Play Store closed test: on a phone the atelier header looked as if
// « Connexion » covered the language menu and the Guide button. Nothing
// overlapped: the toolbar (2D/1D, language, Guide, theme, credits) needs about
// 394 px and had 91 px at 360 px wide, so it scrolled and its first button was
// cut flush against « Connexion ». Below `sm` the language shows its flag, the
// Guide its icon, 2D/1D moves to the end, the PRO tag is gone, and the toolbar
// fades out at its end so a cut button reads as « more to scroll ». Measured
// on qatlia.ma: language and Guide then show whole at 360 px in fr, en and ar.

const read = (file) => fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
const atelier = read('src/app/(site)/atelier/page.tsx');
const header = atelier.slice(atelier.indexOf('<header'), atelier.indexOf('</header>'));
const classesOf = (tag) => ((tag.match(/className="([^"]*)"/) || [])[1] || '').split(/\s+/);

test('the toolbar fades at its end on a phone, in both directions', () => {
  const scroller = header.match(/<div className="[^"]*overflow-x-auto[^"]*">/);
  assert.ok(scroller, 'toolbar found');
  const classes = classesOf(scroller[0]);
  assert.ok(classes.includes('max-sm:[mask-image:linear-gradient(to_right,#000_calc(100%-20px),transparent)]'), 'fade on the right in LTR');
  assert.ok(classes.includes('max-sm:rtl:[mask-image:linear-gradient(to_left,#000_calc(100%-20px),transparent)]'), 'fade on the left in RTL');
  assert.ok(classes.includes('max-sm:pe-5'), 'the last button can scroll clear of the fade');
});

test('on a phone 2D/1D goes last', () => {
  const mode = header.match(/<div dir="ltr" className="[^"]*">/);
  assert.ok(classesOf(mode[0]).includes('max-sm:order-last'));
});

test('the header shows QatliA without a PRO tag (owner, 2026-12-08)', () => {
  assert.match(header, />QatliA<\/span>/);
  assert.doesNotMatch(header, /\bPRO\b/);
});

test('the atelier asks for the compact language button', () => {
  assert.match(header, /<LocaleSwitcher compact \/>/);
});

function renderSwitcher(props) {
  // useLayoutEffect warns on every server render; the markup is what is checked.
  const error = console.error;
  console.error = (...args) => {
    if (!String(args[0]).includes('useLayoutEffect does nothing on the server')) error(...args);
  };
  try {
    return renderComponent('src/components/LocaleProvider.tsx', 'LocaleSwitcher', props);
  } finally {
    console.error = error;
  }
}

test('the compact language button keeps its name for screen readers only on a phone', () => {
  const compact = renderSwitcher({ compact: true });
  const plain = renderSwitcher({});
  const label = (html) => html.match(/<span lang="fr"[^>]*>/)[0];
  assert.match(label(compact), /class="max-sm:sr-only"/);
  assert.doesNotMatch(label(plain), /sr-only/, 'other screens unchanged');
});

test('the Guide button shows its icon only on a phone', () => {
  const tour = read('src/components/OnboardingTour.tsx');
  assert.match(tour, /<span className="max-sm:sr-only">\{t\('tour\.button'\)\}<\/span>/);
});

// Owner's phone, 2026-12-29: a grey scrollbar showed under the toolbar, whose
// flag touched the QatliA name.
test('the toolbar shows no scrollbar and keeps clear of the name', () => {
  const classes = classesOf(header.match(/<div className="[^"]*overflow-x-auto[^"]*">/)[0]);
  assert.ok(classes.includes('[scrollbar-width:none]'));
  assert.ok(classes.includes('[&::-webkit-scrollbar]:hidden'));
  const row = header.match(/<div className="[^"]*justify-between[^"]*">/);
  assert.ok(classesOf(row[0]).includes('gap-3'));
});

// Same phone: with « Optimisation réussie » shown, the badge and the button took
// the whole line and squashed the job name to one word per line.
test('on a phone the job name keeps its own line, the badge and button go under it', () => {
  const strip = atelier.slice(atelier.indexOf('{/* Project strip'), atelier.indexOf('id="plan-top"'));
  const block = (pattern) => (strip.match(pattern) || assert.fail(`${pattern} found`))[1].split(/\s+/);
  assert.ok(block(/<div className="([^"]*)">\s*<label htmlFor="project-name-input"/).includes('flex-1'));
  assert.ok(block(/<div className="([^"]*)">\s*\{result && !restoredAt/).includes('max-sm:w-full'));
});
