# Welcome performance and installation

## Method

Run from a frozen install with Node 22.24.0 and pnpm 11.16.0. Use
`pnpm e2e:build` for the clean production Expo web export and PWA finalizer
with synthetic Supabase values. Run `JIEN_GZIP=1 pnpm e2e:serve`, then
`node scripts/measure-welcome.mjs` in another terminal with Playwright
Chromium installed. For the baseline use the same measurement and server
scripts against the export from `2ef5b56`.

Each run starts at / in a fresh browser context with an empty HTTP cache,
no session and no service worker. Chromium 151.0.7922.34 on Linux, 390 × 844
CSS pixels, DPR 2, touch, 4× CPU slowdown, simulated 4G (4 Mbps down,
1 Mbps up, 80 ms latency). The localhost server streams gzip. Real devices,
TLS and CDN delivery will differ.

FCP and LCP come from the browser's paint entries. The observer stays
active 1.5 s after Playwright sees the Google sign-in button. The separate
button time includes Playwright polling and helps distinguish a fast splash
from a usable screen. JS counts sum decoded and encoded resource bodies
for page requests ending in .js, excluding headers, inline code and the
worker's background offline downloads.

| Export | FCP (ms) | LCP (ms) | Sign-in visible (ms) |
| --- | ---: | ---: | ---: |
| Before 1 | 267 | 3522 | 3826 |
| Before 2 | 169 | 3679 | 3921 |
| Before 3 | 241 | 4720 | 4987 |
| Before 4 | 299 | 4079 | 4331 |
| Before 5 | 220 | 3985 | 4146 |
| **Before median** | **241** | **3985** | **4146** |
| After 1 | 233 | 3423 | 3541 |
| After 2 | 189 | 2808 | 3097 |
| After 3 | 188 | 3441 | 3668 |
| After 4 | 337 | 3326 | 3568 |
| After 5 | 232 | 3091 | 3317 |
| **After median** | **232** | **3326** | **3541** |

Median LCP improved by 659 ms. **The 2500 ms target remains open** on
this profile. All five runs within each build had the same JS sizes.

| Bytes | Before | After |
| --- | ---: | ---: |
| Initial page JS | 2,616,580 | 2,096,326 |
| Initial page JS, gzip | 694,711 | 554,355 |
| All precached JS, decoded | 2,723,605 | 2,726,465 |
| All precached files, decoded | 4,314,817 | 4,318,685 |

## What moved

Production web uses Expo Router's async routes. The root HTML references
the Metro runtime, entry, shared modules, root layout and index. These
route chunks are absent from that list and load for their own screens.

- Train (`train-*.js`) carries progress charts.
- Workout import (`import-workouts-*.js`) carries CSV preview and mapping.
- Settings (`settings-*.js`) carries CSV, JSON and Sheets export controls.
- AI settings (`ai-*.js`), Wellness (`wellness-*.js`) and meal entry
  (`new-*.js`) carry their respective AI interfaces.

Shared database and account code remains available at startup. The
finalizer locates the SQLite WASM reference in either the shared or entry
bundle, rewrites its URL and hashes the resulting bundle before generating
the service worker. Background precaching keeps **all** routes available
after worker activation. Allow that first visit to finish online. The
20.2% gzip reduction applies to initial page scripts. Total offline storage
and background download volume are separate costs.

## Visual checks

| View | Startup | Welcome |
| --- | --- | --- |
| 390 × 844 | [Light](perf/phone-boot.png) | [Light](perf/phone.png) |
| 390 × 844 | [Dark](perf/dark-boot.png) | [Dark](perf/dark.png) |
| 1366 × 900 | [Desktop](perf/desktop-boot.png) | [Desktop](perf/desktop.png) |

Startup captures hold JS requests for the screenshot only. The
[offline reload](perf/offline.png) shows the cached signed-out screen.
Chromium can report navigator.onLine as true during a Playwright offline
reload. A sign-in button in that state does not imply offline authentication.

## Device checks still required

On the deployed HTTPS origin, use Chrome's Install app on Android and
Safari's Share → Add to Home Screen on iPhone. Launch from each home
screen and check the icon, splash, safe areas and absence of browser
controls. After worker activation, repeat in airplane mode signed out
and with an existing synthetic local account. Browser automation alone
cannot verify the OS install sheet or installed display mode.

## Automated installation and offline coverage

`e2e/offline-pwa.spec.ts` checks manifest fields, icon responses and dimensions,
Apple metadata and active service worker control. Chromium also checks its
installability errors and app manifest via CDP. The signed-out test drops
connections to a dedicated local origin, reloads the welcome page and
checks an uncached probe fails until the origin reconnects. This keeps the
browser's online flag independent of actual server reachability.

Existing Chromium tests use a synthetic account to verify food and workout
records after a disconnected reload and a new tab, worker updates and
OAuth callback bypass. Playwright WebKit cannot intercept the synthetic
restore reliably with a controlling worker, so the signed-in test remains
a Chromium check. The local run used bundled Chromium in place of Edge
and WebKit 26.5 on Linux.
