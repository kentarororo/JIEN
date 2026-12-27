# Workout entry from Today

Developer check for #303. Compare #309 at `2502f6b` to the follow-up on that exact base. These are synthetic local web runs, separate from the earlier main vs combined rehearsal experiment at [9f9f2a9](https://github.com/kentarororo/JIEN/tree/9f9f2a95dd58ffffee8e5af4b86a489cfaad9444/docs/qa/effort).

## Results

Two alternating pairs per width (AB then BA, eight fresh browser runs). Median milliseconds, base → candidate. Pull took **22 → 20 clicks plus 28 field replacements (76 characters)** at both widths. The two clicks saved are consistent across all four pairs. Elapsed pull savings were 910 and 1,120 ms on phone, 245 and 3 ms on desktop. A 3 ms change is negligible. The sample is too small for a speed guarantee.

| Stage | 390 | 1366 |
| --- | ---: | ---: |
| Full pull through summary | 5991 → 4976 | 4018 → 3894 |
| Today to picker visible | 345.5 → 216 | 157 → 178 |
| Today to populated exercise | 760 → 672 | 538 → 575.5 |
| Today to confirmation, 3 clicks | 857 → 761 | 611 → 648 |
| Browser click to picker DOM | 159 → 62 | 39.5 → 38.5 |
| Picker DOM to exercise click | 361 → 343.5 | 343 → 377 |
| Exercise click to suggestion DOM | 99.5 → 121.5 | 69 → 60 |
| ↳ Selection handler to read | 14.5 → 10 | 15.5 → 11.5 |
| ↳ Await history | 73 → 99 | 44.5 → 42.5 |
| ↳ Read end to suggestion DOM | 12 → 12.5 | 8.5 → 6 |

One read per selection served both suggestions and coaching. The biggest observed interval was waiting for the exercise click after the picker appeared (318–398 ms). This includes Playwright waiting for a stable target during route motion. The trace does not isolate how much came from motion or explain the earlier cross-stack regression. Repeat-set times moved in opposite directions across widths. Keep the existing history path and request guards. Next, compare normal and reduced motion with browser actionability traces on the same build, then measure tap readiness on a phone before considering any navigation changes.

## What was measured

- New Chromium context with a synthetic local owner. Use the actual setup controls. Navigate back to Today with an empty workout history. Block external HTTPS and service workers. Switch Chromium offline after Today loads, including for the save.
- Start Log workout, choose Lat Pulldown, Seated Cable Row, Machine High Row, Rope Face Pull, Cable Curl and Cable Crunch. Use 11/10/9 reps, quick-fill the two remaining loads, add a Cable Curl drop of 12 kg × 10. Check the D badge, 19 rows, then the saved 19 sets and 6,420 kg·reps. The base takes Add set → set 4 details → Drop. The candidate takes Add drop set. Both require entering load and reps and saving.
- Reconnect to reload Today on the next synthetic day. Go offline again. Route, open and confirmed times are **cumulative** from Today. Log workout → Lat Pulldown → Mark set complete. Require the previous 50 kg × 11 and an undo button.
- Each click and field replacement costs one action. Times use a monotonic runner clock with Playwright waits, auto-scroll and assertions. Browser marks use rounded performance.now milliseconds relative to the page. Choices is the first DOM observation of the picker input. Usable requires the suggestion hint and the populated load. These observations precede any guarantee of a painted frame or stable hit target. Read includes scheduling and contention during the awaited call. It is not a SQL-only timer.
- Chromium 156 on Linux, Node 22.24.0, Corepack 0.37.0, pnpm 11.16.0 frozen dependencies. Widths 390 and 1366, height 844. Singapore clock fixed within each day. Production Expo web exports with the synthetic E2E configuration, identical temporary marks, cold Metro transform cache for base and warm cache for candidate. Build time excluded. No dev server, real sign-in, remote data, physical taps or human typing. No claim about native speed, OS termination or cross-device sync.

## Reproduce

Use isolated checkouts and install frozen dependencies. Apply [profile.patch](profile.patch) to both for profiling only. Run `pnpm e2e:build` and serve with `JIEN_E2E_PORT=4174 pnpm e2e:serve` for base and 4175 for candidate. Use the candidate checkout for both drivers, with Chromium at /usr/bin/chromium. Run `bash docs/qa/entry/run.sh`. Keep the printed temporary file for comparison with [raw results](results.jsonl). Run `python3 docs/qa/entry/report.py` for the checked-in observations.

For additional safety checks run with each WIDTH (390, 1366) from the candidate checkout:

```sh
WIDTH=390 VARIANT=candidate SAFETY=1 PAIR=0 RESULTS=$(mktemp) node_modules/.bin/playwright test -c docs/qa/entry/config.ts
```

## Safety checks outside the timed runs

Both widths passed. One confirmed 50 × 11 started 1:30 rest. The new row began blank with no extra completion. Pressing Finish with just 32 kg exposed a stale warning in the first prototype. Entering 9 reps now removes the old omission action immediately. Switch Drop → Working → Drop via details, then reload with local storage intact. Require the restored type, 32 × 9, one completed set and rest. Cancel a swap on the entered block. In another block select Lat Pulldown → Cable Curl → Seated Cable Row in succession without waiting for history. Require 45 × 9 in the final row. Finish with 838 kg·reps, excluding all untouched suggestions. The reload itself has localhost access. The switch check does not force DB responses to arrive out of order.

| Width | One-tap confirmation | Corrected drop | Saved pull |
| --- | --- | --- | --- |
| 390 | [Rest](390-repeat.png) | [Drop](390-drop.png) | [19 sets](390-summary.png) |
| 1366 | [Rest](1366-repeat.png) | [Drop](1366-drop.png) | [19 sets](1366-summary.png) |
