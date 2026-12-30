// The installed web app's shell: what makes JIEN feel like a phone app rather than
// a website (issue 207). Pure data and functions so the rules can be unit tested;
// `src/app/+html.tsx`, the tab bar and the root layout read from here.

import { themes } from '../../theme/tokens.ts';

export type ShellScheme = 'light' | 'dark';

/** The status bar, overscroll and launch background match the canvas, never the accent. */
export const shellColours: Record<ShellScheme, string> = {
  light: themes.light.colors.canvas,
  dark: themes.dark.colors.canvas,
};

/** `interactive-widget=resizes-visual` stops Android Chrome shrinking the layout (and lifting the tab bar) when the keyboard opens. */
export const SHELL_VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual';

export function themeColourMeta(): Array<{ media: string; content: string }> {
  return (['light', 'dark'] as const).map((scheme) => ({
    media: `(prefers-color-scheme: ${scheme})`,
    content: shellColours[scheme],
  }));
}

/**
 * Global CSS for the web shell. Runs before the app's JavaScript, so the first paint
 * already has the canvas colour (no white flash) in light and dark.
 */
export function shellCss(): string {
  return [
    `html, body { background-color: ${shellColours.light}; overscroll-behavior: none; -webkit-text-size-adjust: 100%; }`,
    `@media (prefers-color-scheme: dark) { html, body { background-color: ${shellColours.dark}; } }`,
    `.launch-brand { font: 700 28px/34px system-ui; letter-spacing: 1.2px; color: ${themes.light.colors.accent}; }`,
    `@media (prefers-color-scheme: dark) { .launch-brand { color: ${themes.dark.colors.accent}; } }`,
    'body { -webkit-tap-highlight-color: transparent; }',
    // Buttons and tabs behave like controls: a long press doesn't select their label.
    '[role="button"], [role="tab"], [role="tablist"], [role="button"] *, [role="tab"] * { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }',
    // Focus rings are for keyboards only (#67).
    ':focus:not(:focus-visible) { outline: none; }',
    '[id^="jien-tab-"]:focus { outline: none; }',
    '[id^="jien-tab-"]:focus:not(:focus-visible) { border-color: transparent !important; }',
  ].join('\n');
}

/** iPhone launch screens: iOS only shows a startup image when the device size matches exactly. */
export type SplashScreen = { width: number; height: number; ratio: 2 | 3 };

export const SPLASH_SCREENS: readonly SplashScreen[] = [
  { width: 440, height: 956, ratio: 3 }, // 16 Pro Max
  { width: 402, height: 874, ratio: 3 }, // 16 Pro
  { width: 430, height: 932, ratio: 3 }, // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  { width: 393, height: 852, ratio: 3 }, // 14 Pro, 15, 15 Pro, 16
  { width: 428, height: 926, ratio: 3 }, // 12/13 Pro Max, 14 Plus
  { width: 390, height: 844, ratio: 3 }, // 12, 13, 14, 12/13 Pro
  { width: 375, height: 812, ratio: 3 }, // X, XS, 11 Pro, 12/13 mini
  { width: 414, height: 896, ratio: 3 }, // XS Max, 11 Pro Max
  { width: 414, height: 896, ratio: 2 }, // XR, 11
  { width: 375, height: 667, ratio: 2 }, // SE, 8
];

export function splashFileName(screen: SplashScreen, scheme: ShellScheme): string {
  return `splash-${screen.width * screen.ratio}x${screen.height * screen.ratio}-${scheme}.png`;
}

export function splashLinks(): Array<{ href: string; media: string }> {
  return SPLASH_SCREENS.flatMap((screen) => (['light', 'dark'] as const).map((scheme) => ({
    href: `/splash/${splashFileName(screen, scheme)}`,
    media: `(prefers-color-scheme: ${scheme}) and (device-width: ${screen.width}px) and (device-height: ${screen.height}px) and (-webkit-device-pixel-ratio: ${screen.ratio}) and (orientation: portrait)`,
  })));
}

/**
 * Whether the on-screen keyboard is covering the bottom of the page. The layout
 * viewport keeps its height while the visual viewport shrinks by the keyboard; a
 * pinch zoom also shrinks the visual viewport, so a zoomed page never counts.
 * Collapsing browser bars move it by well under the threshold.
 */
export const KEYBOARD_THRESHOLD_PX = 150;

export function isSoftKeyboardOpen({ layoutHeight, visualHeight, visualScale }: {
  layoutHeight: number;
  visualHeight: number;
  visualScale: number;
}): boolean {
  if (!(layoutHeight > 0) || !(visualHeight > 0)) return false;
  if (visualScale > 1.01) return false;
  return layoutHeight - visualHeight >= KEYBOARD_THRESHOLD_PX;
}

type ChromeDocument = {
  documentElement: { style: { backgroundColor: string } };
  body: { style: { backgroundColor: string } } | null;
  querySelectorAll: (selector: string) => Iterable<{ setAttribute: (name: string, value: string) => void }>;
};

/**
 * Keeps the status bar and overscroll background on the canvas the app is actually
 * using, including when Settings overrides the device's light or dark choice.
 */
export function syncWebChrome(doc: ChromeDocument, canvas: string): void {
  for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', canvas);
  doc.documentElement.style.backgroundColor = canvas;
  if (doc.body) doc.body.style.backgroundColor = canvas;
}
