import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  isSoftKeyboardOpen,
  SHELL_VIEWPORT,
  shellColours,
  shellCss,
  SPLASH_SCREENS,
  splashFileName,
  splashLinks,
  syncWebChrome,
  themeColourMeta,
} from './app-shell.ts';

const root = path.resolve(import.meta.dirname, '../../..');

test('status bar colour is the canvas in light and dark, not the accent (#207 AC3)', () => {
  assert.deepEqual(themeColourMeta(), [
    { media: '(prefers-color-scheme: light)', content: '#F7F1E7' },
    { media: '(prefers-color-scheme: dark)', content: '#17120F' },
  ]);
});

test('the first paint uses the canvas, never a white page, and overscroll reveals nothing (#207 AC3, AC4)', () => {
  const css = shellCss();
  assert.match(css, /html, body \{ background-color: #F7F1E7; overscroll-behavior: none;/);
  assert.match(css, /prefers-color-scheme: dark\) \{ html, body \{ background-color: #17120F; \} \}/);
  assert.match(css, /-webkit-tap-highlight-color: transparent/);
  assert.match(css, /\[role="tab"\][^{]*\{[^}]*user-select: none/);
});

test('focus rings stay keyboard-only, keeping the tab fix from #67 (#207 AC5)', () => {
  const css = shellCss();
  assert.match(css, /:focus:not\(:focus-visible\) \{ outline: none; \}/);
  assert.match(css, /\[id\^="jien-tab-"\]:focus:not\(:focus-visible\) \{ border-color: transparent !important; \}/);
});

test('Android Chrome keeps the layout still when the keyboard opens (#207 AC1)', () => {
  assert.match(SHELL_VIEWPORT, /viewport-fit=cover/);
  assert.match(SHELL_VIEWPORT, /interactive-widget=resizes-visual/);
});

test('the keyboard counts as open only when it takes real height and the page is not zoomed', () => {
  assert.equal(isSoftKeyboardOpen({ layoutHeight: 844, visualHeight: 508, visualScale: 1 }), true);
  // Browser bars collapsing or expanding move the visual viewport by well under the threshold.
  assert.equal(isSoftKeyboardOpen({ layoutHeight: 844, visualHeight: 770, visualScale: 1 }), false);
  // A pinch zoom shrinks the visual viewport too; that is not a keyboard.
  assert.equal(isSoftKeyboardOpen({ layoutHeight: 844, visualHeight: 400, visualScale: 2 }), false);
  assert.equal(isSoftKeyboardOpen({ layoutHeight: 0, visualHeight: 0, visualScale: 1 }), false);
  assert.equal(isSoftKeyboardOpen({ layoutHeight: Number.NaN, visualHeight: 400, visualScale: 1 }), false);
});

test('the app theme, including a Settings override, drives the status bar and page background', () => {
  const metas = ['#F7F1E7', '#17120F'].map((content) => {
    const meta = {
      content,
      setAttribute(name: string, value: string) {
        assert.equal(name, 'content');
        meta.content = value;
      },
    };
    return meta;
  });
  const doc = {
    documentElement: { style: { backgroundColor: '' } },
    body: { style: { backgroundColor: '' } },
    querySelectorAll: (selector: string) => {
      assert.equal(selector, 'meta[name="theme-color"]');
      return metas;
    },
  };
  syncWebChrome(doc, shellColours.dark);
  assert.deepEqual(metas.map((meta) => meta.content), ['#17120F', '#17120F']);
  assert.equal(doc.documentElement.style.backgroundColor, '#17120F');
  assert.equal(doc.body.style.backgroundColor, '#17120F');
  syncWebChrome({ ...doc, body: null }, shellColours.light);
  assert.equal(doc.documentElement.style.backgroundColor, '#F7F1E7');
});

test('every iPhone launch screen exists in light and dark at its exact pixel size (#207 AC4)', () => {
  const links = splashLinks();
  assert.equal(links.length, SPLASH_SCREENS.length * 2);
  assert.equal(new Set(links.map((link) => link.media)).size, links.length, 'each media query matches one image');
  for (const screen of SPLASH_SCREENS) {
    for (const scheme of ['light', 'dark'] as const) {
      const file = path.join(root, 'public', 'splash', splashFileName(screen, scheme));
      assert.ok(existsSync(file), `${file} is missing; run scripts/generate-splash-screens.mjs`);
      const bytes = readFileSync(file);
      assert.equal(bytes.subarray(1, 4).toString('ascii'), 'PNG');
      assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, `${screen.width * screen.ratio}x${screen.height * screen.ratio}`);
    }
  }
});

test('the manifest launches on the canvas with maskable icons (#207 AC4)', () => {
  const manifest = JSON.parse(readFileSync(path.join(root, 'public', 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.name, 'JIEN');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, shellColours.light);
  assert.equal(manifest.background_color, shellColours.light);
  assert.ok(manifest.icons.some((icon: { purpose: string }) => icon.purpose === 'maskable'));
});

test('the tab bar shows icon and label, a non-colour selected cue, and steps aside for the keyboard (#207 AC1)', () => {
  const source = readFileSync(path.join(root, 'src', 'components', 'global-tab-bar.tsx'), 'utf8');
  assert.match(source, /accessibilityRole="tablist"/);
  assert.match(source, /active \? item\.activeIcon : item\.icon/, 'the selected tab uses a filled icon, not colour alone');
  assert.match(source, /useSoftKeyboardVisible\(\)/);
  assert.match(source, /edges=\{\['bottom'\]\}/, 'the bar sits above the home indicator');
  assert.doesNotMatch(source, /accentSoft/, 'no tinted pill behind the selected tab');
});

test('tab titles are large titles at 28/34 (#207 AC2)', () => {
  const ui = readFileSync(path.join(root, 'src', 'components', 'ui.tsx'), 'utf8');
  assert.match(ui, /title: \{ \.\.\.typography\.title, fontWeight: '700'/);
  assert.doesNotMatch(ui, /eyebrow: \{[^}]*uppercase/);
});
