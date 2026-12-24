// Renders the iPhone launch screens in public/splash/ (issue 207): the canvas colour
// with the app icon centred, in light and dark, one per device size iOS matches on.
// Run by hand when the icon or canvas tokens change:
//   node --experimental-strip-types scripts/generate-splash-screens.mjs
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

import { SPLASH_SCREENS, shellColours, splashFileName } from '../src/lib/ui/app-shell.ts';

const root = path.resolve(import.meta.dirname, '..');
const outputDirectory = path.join(root, 'public', 'splash');
const icon = readFileSync(path.join(root, 'public', 'icons', 'icon.svg'), 'utf8');
const ICON_SIZE = 112;

mkdirSync(outputDirectory, { recursive: true });
// CHROMIUM_PATH lets you point at an existing browser when Playwright's own isn't downloaded.
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  for (const screen of SPLASH_SCREENS) {
    for (const scheme of ['light', 'dark']) {
      const page = await browser.newPage({
        viewport: { width: screen.width, height: screen.height },
        deviceScaleFactor: screen.ratio,
      });
      await page.setContent(`<!doctype html><html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:${shellColours[scheme]}">
        <div style="width:${ICON_SIZE}px;height:${ICON_SIZE}px">${icon.replace('<svg ', `<svg width="${ICON_SIZE}" height="${ICON_SIZE}" `)}</div>
      </body></html>`);
      await page.screenshot({ path: path.join(outputDirectory, splashFileName(screen, scheme)) });
      await page.close();
    }
  }
} finally {
  await browser.close();
}
