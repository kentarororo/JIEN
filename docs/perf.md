# Welcome performance and installation

## 29 December · welcome after integrating main 69ecc1a

**All five cold loads on #334 met the 2.5 s target.** Median largest
contentful paint (LCP) fell by 1,170 ms and initial gzip JavaScript fell
by 20.9%. First contentful paint (FCP) took 27 ms longer. The Google
button was visible within 2.5 s on all five loads.

The earlier stack through #322 met the LCP target on four of five loads.
Both branches include #323. Each had its own alternating comparison with
main, so compare each candidate with its paired baseline. These lab
results do not establish field performance or physical installation.

| Build | Median FCP (ms) | Median LCP (ms) | Median Google button visible (ms) | Initial JS (gzip bytes) | Initial JS (decoded bytes) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Main 69ecc1a in #334 comparison | 173 | 3,449 | 3,874 | 713,298 | 2,672,585 |
| #334 6d536dd including #322 | 200 | 2,279 | 2,309 | 564,463 | 2,126,193 |
| Main 69ecc1a in #322 comparison | 183 | 3,296 | 3,722 | 713,298 | 2,672,585 |
| #322 0330671 | 222 | 2,434 | 2,298 | 563,634 | 2,124,131 |

| Cold LCP (ms), main → candidate | Pair 1 | Pair 2 | Pair 3 | Pair 4 | Pair 5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| #334 | 3517 → 2379 | 3287 → 2279 | 3449 → 2439 | 3498 → 2271 | 3184 → 2066 |
| #322 | 3392 → 2423 | 3296 → 2591 | 3255 → 2295 | 3126 → 2434 | 3352 → 2477 |

Use Windows Chromium 151.0.7922.34 at 390 × 844, DPR 2, 4× CPU slowdown,
4 Mbps down, 1 Mbps up and 80 ms latency. Run `pnpm e2e:build` on each
revision. From each export parent, serve with 6d536dd's
`scripts/serve-e2e-web.mjs` and `JIEN_GZIP=1`. Set `JIEN_E2E_PORT=4174`
for main and 4173 for the candidate. From 6d536dd run
`node scripts/measure-welcome.mjs --compare --check-click` once per
candidate, with #334 first. The script opens a fresh context per load
and visits main first in odd pairs. All 20 clicks reached an intercepted
Google authorization request using synthetic configuration. Initial JS
excludes background worker downloads. See [What moved](#what-moved)
for the route split.

## 26 December · main 2ef5b56 → PR 6324e1e

**Median welcome LCP fell from 3,115 to 2,349 ms.** The nearest-rank
75th percentile fell from 3,297 to 2,464 ms. Eight of ten PR loads met
2.5 seconds. Two took 2,542 and 2,989 ms. These are synthetic cold loads
on Linux Chromium, with no claim about production field percentiles.

The Google sign-in button appeared sooner in every pair (median 3,374 →
2,544 ms). All 20 clicks reached the intercepted authorization request.
The median click-to-request time was similar (120 → 124 ms). The first
paint was slightly later (178 → 193 ms), so the improvement is in reaching
the welcome content. Initial page scripts stayed constant across rounds.

| Page JS | Main | PR | Reduction |
| --- | ---: | ---: | ---: |
| Gzip body bytes | 694,711 | 554,978 | 20.11% |
| Decoded bytes | 2,616,580 | 2,097,804 | 19.83% |

### Reproduction and distribution

Follow the [measurement method](#method-and-original-comparison-main-vs-0e614cf)
with a synthetic production export of each revision. Serve **both** with
the PR's `scripts/serve-e2e-web.mjs` from their respective export parents
(the directory containing `dist/`). Use `JIEN_GZIP=1` for both and
`JIEN_E2E_PORT=4174` for main, default 4173 for the PR. Run
`node scripts/measure-welcome.mjs --compare --check-click` from the PR.
Use the click option only with synthetic configuration.

A used the existing exports. B followed a clean `pnpm e2e:build` on the PR
and a byte-for-byte comparison of both PR export directories. Run the
same command for each batch. Every cell shows main → PR in milliseconds.
Main went first in odd rounds. Each navigation began at `/` in a fresh
browser context, with no concurrent build or browser tests.

| Round | FCP | LCP | Button visible | Click to request | Last JS response | Long tasks |
| --- | --- | --- | --- | --- | --- | --- |
| A1 | 196 → 192 | 3155 → 2262 | 3399 → 2449 | 112 → 127 | 1643 → 1947 | 861 → 605 |
| A2 | 182 → 187 | 3026 → 2464 | 3350 → 2701 | 144 → 122 | 1618 → 2019 | 736 → 744 |
| A3 | 171 → 193 | 3331 → 2215 | 3585 → 2405 | 118 → 104 | 1623 → 1911 | 1079 → 627 |
| A4 | 170 → 209 | 3297 → 2328 | 3543 → 2478 | 188 → 129 | 1624 → 2027 | 915 → 684 |
| A5 | 193 → 250 | 3624 → 2989 | 3900 → 3157 | 138 → 128 | 1649 → 2560 | 1193 → 1141 |
| B1 | 204 → 189 | 3105 → 2268 | 3332 → 2541 | 96 → 190 | 1651 → 1903 | 797 → 593 |
| B2 | 171 → 198 | 3046 → 2453 | 3326 → 2557 | 131 → 118 | 1619 → 2181 | 763 → 803 |
| B3 | 174 → 189 | 2926 → 2370 | 3269 → 2548 | 118 → 132 | 1624 → 2001 | 695 → 707 |
| B4 | 176 → 222 | 3068 → 2542 | 3328 → 2741 | 123 → 114 | 1626 → 2046 | 748 → 710 |
| B5 | 180 → 168 | 3125 → 2254 | 3403 → 2346 | 117 → 122 | 1631 → 1937 | 825 → 660 |

The final script response includes the separately requested tab layout.
Its median arrival moved from 1,625 to 2,010 ms, while summed long-task
time through button observation fell from 811 to 696 ms. The slowest PR
run also had the latest script response and most long-task time. Future
profiling should check that layout request and shared module execution
under load. Both batch medians were below the target, so this measurement
does not change the runtime, worker or route warming.

### Verification on the measured revision

Typecheck, the production web export and all 564 unit tests passed.
Playwright ran the welcome-startup, qa-sign-in, offline-pwa and
offline-routes specs plus the isolated daily loop. Linux bundled Chromium
substituted for Edge. The desktop profile passed 11/12, mobile Chromium
12/12 and mobile WebKit 9/9. Both mobile daily loops completed deletion and
fresh setup with the retired tab open. A separate local desktop check
confirmed the synthetic deletion response, return to sign-in and fresh
setup with that tab still displaced.

The desktop daily loop stopped before deletion at the existing
`training-history-390.png` mismatch. The [Windows run](https://github.com/kentarororo/JIEN/actions/runs/51714535710)
also reported that mismatch (166 passed, 22 skipped, one failed).
The snapshot and tolerances are unchanged. Physical home-screen installation
and live sign-in remain unverified.

## Earlier startup work (86ac18b)

While profiling `14ef3f9`, the entry bundle finished at 1,364 ms in one
instrumented load. Chromium then reported 458 and 261 ms main-thread
tasks, with LCP at 2,900 ms. SQLite ownership added a 350 ms handoff
wait even without an account. If another page held the lock indefinitely,
the sign-in action could remain unreachable.

Web auth already uses browser storage. Resolve the session before requesting
SQLite ownership. A signed-in page still waits for ownership, migration and
hydration in the same order. OAuth returns still take precedence. The new
browser tests hold the real lock in another page during a first click, and
check that a second signed-in page can still take ownership.

In the desktop Chromium negative control on `14ef3f9`, the locked page
still said “Opening local storage” at the 12 s test limit. A rapid handoff
between two signed-in pages also exposed a separate race in the initial
candidate. Chromium showed the old document holding `/jien.db-outer` while
the new document held `jien:sqlite:jien.db` and waited for that file lock.
The old close path could call SQLite close before a running statement
finalized. A deterministic unit test reproduced this ordering on `14ef3f9`.
The fix marks the handle closed synchronously and sequences SQLite close
behind the existing operation chain. Queued operations still reject.

### Paired cold runs at 86ac18b

Use the method below with the unmodified `14ef3f9` synthetic export on 4174
and the final export on 4173. Start the baseline with
`JIEN_E2E_PORT=4174 JIEN_GZIP=1 pnpm e2e:serve` from its own checkout.
Run `node scripts/measure-welcome.mjs --compare --check-click`.
Only use the click option against the synthetic builds. Each cell shows
previous → final in milliseconds. The previous export goes first in odd rounds.

| Round | FCP | LCP | Button visible | Click to request | Last JS response | Long tasks |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 220 → 283 | 3314 → 2817 | 3818 → 3024 | 177 → 174 | 2502 → 2456 | 1084 → 880 |
| 2 | 303 → 210 | 3404 → 3130 | 3612 → 3321 | 193 → 164 | 2437 → 2607 | 1224 → 1344 |
| 3 | 242 → 385 | 3262 → 3101 | 3564 → 3644 | 172 → 131 | 2443 → 2566 | 1091 → 1082 |
| 4 | 343 → 231 | 3215 → 2800 | 3354 → 3007 | 109 → 140 | 2284 → 2412 | 1054 → 1097 |
| 5 | 230 → 200 | 3060 → 2521 | 3308 → 2701 | 172 → 224 | 2080 → 2141 | 916 → 894 |
| Median | 242 → 231 | 3262 → 2817 | 3564 → 3024 | 172 → 164 | 2437 → 2456 | 1084 → 1082 |

Long tasks sum browser-reported task durations starting before the button
observation. Last JS response includes the tab layout. After the 1.5 s
paint observation window, click to request measures from the start of
Playwright’s click action to detection of the Google authorization request.
The test aborts the synthetic navigation locally. It does not measure a
provider round trip. The separate held-lock test clicks as soon as the
control is actionable.

LCP improved in all five pairs, with a median within-pair saving of 416 ms.
Button visibility improved in four. All ten clicks started authorization,
with mixed timings. The fastest run at that revision took 2,521 ms. Initial page JS was 2,097,333 bytes, 555,484 gzip
vs 555,604 on the previous head and 694,711 on main (`2ef5b56`), a 20.04%
reduction from main. Script delivery and execution still dominate startup.

### Earlier experiments

The gate change alone measured 3,136 → 2,594 ms median LCP and
3,400 → 2,798 ms button visibility in five earlier pairs. Median paired
LCP saving was 417 ms. Host load varied between experiments. Compare
within each pair, not across separate runs.

A second five-pair experiment enabled Metro's experimental graph
optimization and tree shaking on the gate-only build. Initial gzip fell
from 555,479 to 544,738 bytes. Median LCP moved from 2,780 to 2,763 ms,
with slower paints in three pairs and an unusually slow first round on
both builds. There is no convincing timing win. The flags remain off.
Next, profile how much of the shared bundle runs before session resolution
and separate signed-in dependencies at that boundary. Check the first
offline navigation again before accepting a split.

## Offline navigation follow-up (14ef3f9)

The first split export (`0e614cf`) could strand a signed-in user who lost
the network before the service worker controlled the tab. With workers
blocked, the Singapore foods test loaded Food online, disconnected, then
failed requesting the meal-entry script. The route never reached Food search.

The signed-in database runtime now starts loading the tab layout, Today,
Food, Train, new and existing meals, and new and existing workouts. Metro
retains the loaded modules for that document. This does not render those
screens, hold up SQLite or change the signed-out route list. Imports are
best effort. Without a worker, a disconnect before those downloads finish
can still interrupt navigation. Cold offline reload requires an installed
worker. Import, export and AI settings remain on demand.

The regression test in `e2e/offline-routes.spec.ts` onboards a synthetic
account with service workers blocked, disconnects before first opening
Food and checks meal entry works without another script request. Identical
runs on Linux desktop Chromium and WebKit passed on `2ef5b56`, failed on
`0e614cf` waiting for Add food and passed with the fix. Mobile Chromium
also passed with the fix.

Using the method below, the fixed export loaded 2,097,310 bytes of initial
JS (555,604 gzip, 20.0% below main). Its 61 precached files total 4,319,512
decoded bytes, including 2,727,217 bytes of JS. These separate cold runs
are not paired with the earlier measurements. LCP remains above 2.5 s.

| Run | FCP (ms) | LCP (ms) | Sign-in visible (ms) |
| --- | ---: | ---: | ---: |
| 1 | 238 | 3579 | 3931 |
| 2 | 251 | 3677 | 3832 |
| 3 | 206 | 3231 | 3475 |
| 4 | 202 | 3676 | 4323 |
| 5 | 485 | 3440 | 3673 |
| **Median** | **238** | **3579** | **3832** |

## Method and original comparison (main vs 0e614cf)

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
| After 1 | 340 | 3493 | 3647 |
| After 2 | 689 | 5684 | 6239 |
| After 3 | 273 | 5466 | 6278 |
| After 4 | 275 | 4112 | 4902 |
| After 5 | 350 | 3444 | 3677 |
| **After median** | **340** | **4112** | **4902** |

The sequential runs above were separated by builds and testing. LCP varied
by over two seconds on the final export. To check sensitivity to host load,
the second comparison below uses the same two exports in one browser,
with a new context per navigation and no parallel build or test job.
Run a second copy of the gzip server in the baseline checkout with
`JIEN_E2E_PORT=4174` and add `--compare` to the measurement command.
Odd rounds start with the baseline. Even rounds reverse the order.

| Round | Before FCP / LCP / button (ms) | After FCP / LCP / button (ms) |
| --- | ---: | ---: |
| 1 | 290 / 5169 / 5282 | 228 / 4153 / 4287 |
| 2 | 236 / 5341 / 5864 | 260 / 5037 / 5747 |
| 3 | 470 / 3596 / 3869 | 230 / 3512 / 3784 |
| 4 | 343 / 4766 / 4926 | 320 / 4537 / 5089 |
| 5 | 241 / 4162 / 4306 | 232 / 5013 / 5169 |
| **Median** | 290 / 4766 / 4926 | 232 / 4537 / 5089 |

**The 2500 ms LCP target remains open.** Four of five paired LCP runs improved,
but the median button time increased 163 ms. The JS savings are repeatable.
The timing results are sensitive to machine load and should be verified
on hardware. All runs within each export had identical JS sizes.

| Bytes | Before | After |
| --- | ---: | ---: |
| Initial page JS | 2,616,580 | 2,096,353 |
| Initial page JS, gzip | 694,711 | 554,383 |
| All precached JS, decoded | 2,723,605 | 2,726,492 |
| All precached files, decoded | 4,314,817 | 4,318,787 |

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
