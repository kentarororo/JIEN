# Chicken rice lookup · developer rehearsal

**The literal search worked offline.** No evidence that the steamed chicken row was missing or ranked out of reach in either tested build. The [Dec 26 #38 entry](https://github.com/kentarororo/JIEN/issues/38#issuecomment-6384928497) describes a scripted manual path. Its 10 actions and estimated 26 seconds do not establish that manual nutrition entry was required.

| Local production-mode export | Git SHA |
|---|---|
| Main | `2ef5b56c24c25574a7b73fa22184a3b0d1df9f75` |
| READ-ONLY | `9f9f2a95dd58ffffee8e5af4b86a489cfaad9444` |

Reused the rehearsal export built at 755fc0a. Only tests and evidence changed through 9f9f2a9. Both use Singapore catalogue blob `0bdf8281e573074a86bb5420ff0ada2e25c1f1ec`. No direct row injection or SQL edits. Each case started in a new context with that checkout's synthetic session, empty mocked cloud and onboarding helper. HTTPS providers were blocked. At 390 × 844, open Food then Quick add or Add food. Go offline as soon as the field is editable. Type exactly `chicken rice`. Select **Chicken rice, steamed chicken**, one plate, 572 kcal. Verify the SG source, quantity and resulting day entry without filling macros. Reconnect only for local page loading, with providers still intercepted.

- Early cases used the first editable field after onboarding, with no added sleep. Settled cases waited for the empty log, reloaded, waited for the log and network idle, then searched. Settled Add food also pressed Enter. Both builds await seedMissingSingaporeFoods in src/lib/db/migrate.ts. This exercise checks actual persisted catalogue availability via the UI, not a pre-migration query or all four variants.
- Chromium 156 on Linux passed 4/4 on each build including direct reload and the retained 572 kcal entry.
- WebKit 26.5 on Linux failed all eight direct reload cases. Six reached the saved row before a 12-second reload assertion timeout. Main settled Quick add and rehearsal settled Add food timed out during the **empty** pre-search reload. A separate early Quick add diagnostic on rehearsal saw the launch mark then an empty body on /food even with a 30-second assertion. Removing the fixed clock also timed out. This is a separate WebKit reproduction, not proof of lost rows or a live Safari failure. The local host used temporary Debian libraries for WebKit, including GLES, with Playwright host validation skipped after verifying launch.
- WebKit REOPEN control passed 4/4 per build. In this mode settled cases wait for the empty log and network idle without the preliminary reload. After saving offline, reconnect, close the page, open the root in a new page of the same context and tap Food. All eight restored the entry from local storage with an empty mock cloud. This changes both navigation and page lifetime and does not pinpoint the reload cause.

## What the comparison isolates

The exact grok38-daily.spec.ts was absent from both trees and fetched history. We cannot attribute its choice to a timeout, device, missing seed, provider or fixture. The related tracked [founder spec](https://github.com/kentarororo/JIEN/blob/2ef5b56c24c25574a7b73fa22184a3b0d1df9f75/e2e/persona-founder.spec.ts#L192-L199) calls searchThenManual and then unconditionally enters its own **roasted** chicken fixture (600 kcal) and kopi C. That helper accepts a match message too. This does not test whether the steamed variant can be used. Keep that manual scenario separate. Ask the tester to record visible match names and the chosen serving before fallback.

For the reload issue, isolate empty /food reload on a standard WebKit runner and Safari before proposing a product change. Compare direct reload to root navigation, recording route hydration, SQLite ownership and first rendered log. Require the empty or saved state to render after reload. No demonstrated catalogue fix or schema change. Desktop Linux engines at phone width do not reproduce the exact Pixel 7 or iPhone 13 harness, physical touch, real authentication or production. No independent verdict or launch evidence.

## Reproduce

Use disposable checkouts at the two SHAs above, each with a frozen pnpm install and pnpm e2e:build. Run node scripts/serve-e2e-web.mjs from the checkout, with JIEN_E2E_PORT=4174 for main or 4173 for rehearsal. Use the matching PORT below. Prepare Chromium at /usr/bin/chromium and Playwright WebKit. From each disposable root, with EVIDENCE pointing to this evidence directory, run the following. The tests use the checkout's existing e2e/helpers.ts unchanged.

```bash
cp "$EVIDENCE/check.ts.in" ricecheck.ts
cp "$EVIDENCE/config.ts.in" riceconfig.ts
export PORT=4174   # use 4173 for rehearsal
node_modules/.bin/playwright test -c riceconfig.ts --project=chromium
node_modules/.bin/playwright test -c riceconfig.ts --project=webkit
REOPEN=1 node_modules/.bin/playwright test -c riceconfig.ts --project=webkit
```
