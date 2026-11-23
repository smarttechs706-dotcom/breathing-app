// The Relief wordmark image and the plain-text name. Run with:
//   node --test tests/brand/wordmark.test.cjs
// Source checks only (no React Native in Node).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repo = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');

function sourceFiles(dir) {
  return fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((e) => {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) return sourceFiles(rel);
    return /\.(ts|tsx)$/.test(e.name) ? [rel] : [];
  });
}
const APP_SOURCES = [...sourceFiles('app'), ...sourceFiles('src')];

test('the PNG is white on transparent at the size the component assumes', () => {
  const png = fs.readFileSync(path.join(repo, 'assets/images/relief-wordmark.png'));
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  assert.deepEqual([w, h], [541, 247]);
  assert.equal(png[25], 6, 'colour type 6: RGBA');
  assert.ok(read('src/components/Wordmark.tsx').includes('export const WORDMARK_ASPECT = 541 / 247;'));
});

test('one wordmark image in the app: only Wordmark.tsx loads it, and no other logo file exists', () => {
  const imageRequire = /require\(\s*['"]([^'"]+\.(?:png|jpe?g|webp|svg))['"]\s*\)/g;
  for (const f of APP_SOURCES) {
    for (const m of read(f).matchAll(imageRequire)) {
      const file = path.basename(m[1]).toLowerCase();
      if (!/wordmark|logo|brand|^relief\./.test(file)) continue;
      assert.equal(f, 'src/components/Wordmark.tsx', `${f} loads a wordmark/logo image: ${m[1]}`);
      assert.equal(m[1], '../../assets/images/relief-wordmark.png');
    }
  }
  const images = fs.readdirSync(path.join(repo, 'assets', 'images'));
  assert.deepEqual(images.filter((n) => /wordmark|logo|relief/i.test(n)), ['relief-wordmark.png']);
});

test('one size constant: every width in the scale comes from WORDMARK_WIDTH', () => {
  const src = read('src/components/Wordmark.tsx');
  assert.ok(/export const WORDMARK_WIDTH = \d+;/.test(src));
  const scale = src.slice(src.indexOf('export const WORDMARK_WIDTHS'), src.indexOf('} as const;'));
  assert.ok(!/:\s*\d+\s*,/.test(scale), 'no hard-coded width in the scale');
  for (const f of APP_SOURCES) {
    if (f.endsWith('Wordmark.tsx')) continue;
    assert.ok(!/<Wordmark[^>]*\bsize=/.test(read(f)), `${f}: uses a different size`);
  }
});

test('Wordmark: label "Relief", header role only when it is the screen title, no font', () => {
  const src = read('src/components/Wordmark.tsx');
  assert.ok(src.includes('accessibilityLabel="Relief"'));
  assert.ok(src.includes("accessibilityRole={isScreenTitle ? 'header' : 'image'}"));
  assert.ok(src.includes("require('../../assets/images/relief-wordmark.png')"));
  assert.ok(!/fontFamily|fontWeight/.test(src));
  assert.ok(src.includes('fadeDuration={0}'), 'no fade-in on Android');
});

test('the wordmark is on Home, Welcome and every session phase, and nowhere else', () => {
  const users = APP_SOURCES.filter((f) => /<Wordmark\b/.test(read(f)) && !f.endsWith('Wordmark.tsx'));
  assert.deepEqual(users.sort(), [
    'app/onboarding/welcome.tsx',
    'app/session-player.tsx',
    'src/features/home/HomeScreen.tsx',
  ]);
  // Home: the screen's title. Welcome: the sentence is the heading instead.
  assert.ok(read('src/features/home/HomeScreen.tsx').includes('<Wordmark isScreenTitle />'));
  assert.ok(read('app/onboarding/welcome.tsx').includes('<Wordmark />'));

  // Session player: the top bar always draws it (choose-your-mood, the active
  // session, Session Complete, and the loading/error states), with no text name.
  const player = read('app/session-player.tsx');
  const topBar = player.slice(player.indexOf('function TopBar('), player.indexOf('export default function'));
  assert.ok(/<View style=\{styles\.topBarWordmark\} pointerEvents="none">\s*<Wordmark \/>/.test(topBar));
  assert.ok(!/showWordmark|phase/.test(topBar), 'not tied to a phase');
  assert.ok(!/>\s*Relief\s*</.test(player), 'no plain-text name in the session player');
  // All three phases render under that one top bar.
  const main = player.slice(player.lastIndexOf('<TopBar '));
  for (const p of ['pre-mood', 'active', 'post-mood']) {
    assert.ok(main.includes(`{phase === '${p}' && (`), `${p} renders under the same top bar`);
  }
  // The bar's extra height comes out of the spacer the same way in every phase.
  assert.ok(main.includes('<BackdropSpacer reduceBy={TOP_BAR_WORDMARK_EXTRA} />'));
});

test('the old name is gone from what people see; no wordmark font', () => {
  for (const f of APP_SOURCES) {
    const src = read(f);
    assert.ok(!src.includes('Breathease'), `${f} still says Breathease`);
    assert.ok(!/leckerli/i.test(src), `${f} mentions Leckerli`);
  }
  const fontsDir = path.join(repo, 'assets', 'fonts');
  if (fs.existsSync(fontsDir)) {
    assert.ok(!fs.readdirSync(fontsDir).some((n) => /leckerli/i.test(n)));
  }
});
