# Repeat breakfast after lunch · #302

From Today, open **Food** and choose **Repeat last breakfast**. The row shows the foods, source day and time, count and rounded calories before anything is added. The latest meal stays available separately. A single matching latest meal needs just one row. Use **Choose past food** for individual items and other combinations.

## How matching works

The Food screen reads the last seven logged dates up to and including the selected day from local history. It uses the device clock and the same bands as recent foods. Breakfast runs from midnight to 10 am, lunch to 3 pm, dinner to 9 pm and late meals to midnight. An explicit meal type overrides the source time. In the late band the explicit type is snack. Untagged entries use the recorded time, so an early supper may look like breakfast. Check the food names and time. One tap repeats one saved meal, never every item in a time band.

Backfilled dates keep only the latest shortcut. With no history, the empty day and Add food remain. Changed item IDs, names, portions or calories invalidate the preview on copy. Undo removes only the new meal.

## Developer check

[Earlier matched runs](https://github.com/kentarororo/JIEN/tree/9f9f2a95dd58ffffee8e5af4b86a489cfaad9444/docs/qa/effort) used main `2ef5b56` and rehearsal `b448d32`. The follow-up uses the same foods and local times on a separate branch from #308. Count clicks from the loaded Today tab through the saved day rows, excluding setup, date changes and Undo.

| From Today | Main | Rehearsal | 390 px | 1366 px |
|---|---:|---:|---:|---:|
| Latest breakfast | 2 | 2 | 2 | 2 |
| Breakfast after lunch | 5 | 5 | 2 | 2 |

Run `pnpm e2e:build`, then run [the Playwright fixture](../../../e2e/repeat-breakfast.spec.ts) with the repository server and Asia/Singapore timezone. These runs used Node 22.24.0, Corepack 0.37.0, frozen pnpm 11.16.0 and a local project override for Chromium 156 on Linux. Code under test was `f05a419af6e0343bd1e35d375ecf36caf70ce2b1`.

1. Log Kaya toast with two eggs and Kopi C at 8 am. Repeat the latest meal the next morning. At noon log chicken rice, roti prata and Kopi O in one tray.
2. Load Today the following morning and take the browser offline. Tap Food, then Repeat last breakfast. Verify both breakfast rows and no lunch foods. The saved day shows 689 kcal, 24 g protein, 85 g carbs and 28 g fat.
3. Undo the copy. Select only Kopi O via Choose past food and undo again. Verify all five original entries remain on the previous day.

| Viewport | Before | After |
|---|---|---|
| 390 × 844 | [Choices](390-choices.png) | [Day totals and rows](390-copied.png) |
| 1366 × 900 | [Choices](1366-choices.png) | [Day totals and rows](1366-copied.png) |

This is a scripted action count with a synthetic account. The app was loaded before disconnecting. Offline cold start, native devices, assistive technology, live account switching and cross-device sync were outside this run. The database tests exercise local account reset and stale preview rejection. No timing comparison or release decision follows from these checks.
