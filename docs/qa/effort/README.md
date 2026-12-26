# What got faster on the JIEN rehearsal?

**READ-ONLY developer evidence · 26 December · four matched pairs.** The strongest time gain was a new 19-set pull session. The clearest reduction in effort was onboarding. Repeat meals and three-item lunch logging required the same number of actions. These local synthetic results do not establish a live persona run, independent Grok approval or release readiness.

| Goal | What happened | Follow-up after review |
|---|---|---|
| #302 · breakfast in two taps | Both builds took two clicks when breakfast was the last meal. After lunch, isolating the earlier breakfast took five clicks on both. | #308 could put a named, time-matched breakfast beside the latest meal. On a day with breakfast and lunch, test Food → Repeat breakfast, require both breakfast rows and exclude lunch. Preserve Undo. |
| #302 · three hawker foods together | Both saved three local results in one draft. Nine actions from Today, seven after opening the tray. Search-to-save time improved in two pairs and worsened in two. | No consistent speed gain here. Keep the tray, then test a saved combination for returning users. |
| #304 · first log under two minutes | 25 → 22 actions. Script medians 4.596 → 4.690 seconds. Main ranged 4.048–9.798 s and rehearsal 4.450–5.101 s. Two pairs faster, two slower. | The scripted route clears 120 s. Human completion time with real sign-in remains unknown. |
| #303 · match a set in one tap | History ready → confirmed set fell from two clicks to one. From Today, four → three clicks, yet elapsed time rose in every pair (median paired increase 141.5 ms). | #309 should profile route opening, history read and first usable suggestion separately. If the history read dominates, start it when the exercise is selected and reuse that result for the suggestion and guidance, keeping the request-ID guard. Confirm on-device before changing code. |
| #303 · full pull | Script median fell 4.356 → 3.486 s, about 20%. Faster in all four pairs by 722–1,391 ms. Still 50 actions. Opening drop details costs the click saved at Finish. | Consider a direct Add drop set action for the final working set. Retain the existing type picker and verify 19 sets and the same total work. |

### Median scripted duration and observed actions

| Task | Main clicks + fields | Rehearsal clicks + fields | Characters each | Main ms | Rehearsal ms | Paired Δ ms |
|---|---:|---:|---:|---:|---:|---:|
| Setup | 16 + 2 | 13 + 2 | 5 | 3291.5 | 3407.5 | +98.5 |
| First log incl. setup | 21 + 4 | 18 + 4 | 21 | 4596 | 4690 | +33 |
| Latest breakfast | 2 + 0 | 2 + 0 | 0 | 305.5 | 210.5 | -95 |
| Earlier breakfast | 5 + 0 | 5 + 0 | 0 | 532.5 | 431.5 | -124.5 |
| Lunch from Today | 6 + 3 | 6 + 3 | 28 | 1413 | 1550 | +16.5 |
| Lunch search to save | 4 + 3 | 4 + 3 | 28 | 1204.5 | 1272 | +16.5 |
| 19-set pull | 22 + 28 | 22 + 28 | 76 | 4356 | 3486 | -772.5 |
| Open prior exercise | 2 + 0 | 2 + 0 | 0 | 286.5 | 514 | +199.5 |
| Match first set | 2 + 0 | 1 + 0 | 0 | 128 | 66.5 | -61.5 |
| From Today through match | 4 + 0 | 3 + 0 | 0 | 410 | 580 | +141.5 |

### How to read these measurements

Each pair used the same fresh synthetic owner, empty local store, local catalogue, profile, meal quantities and exercise history. A single Chromium worker ran both variants serially, in order AB, BA, AB, BA. Each run used a new browser process. The app clock was fixed in Singapore time, but elapsed time used the runner's monotonic clock. Timers include Playwright actionability waits, navigation, assertions and rendering. They exclude startup before the stated ready point, scrolling effort, reading, human typing, rest intervals and any real identity-provider exchange. There was no real account or network search. Four pairs illustrate this machine's variability and cannot establish human speed or field performance.

A click counts once. Each field replacement counts once plus its recorded characters, regardless of auto-focus. The script uses click and fill, not touch hardware or individual keystrokes. No keyboard submits. Returning tasks start on a fresh navigation to the root with Today visible. A locator can auto-scroll, so two clicks do not guarantee both controls are above the fold. The first-log row includes setup. Lunch from Today includes opening Food and Add food plus the search-to-save segment. Combined durations sum segments within each run before computing medians. A positive paired delta means a longer rehearsal time. It is the median of four within-pair differences, not the difference of the marginal medians.

- **First log** starts at Continue with Google. The real button issues an intercepted authorization request. A local redirect and synthetic session replace Google. Choose body composition, consistent training, 175 cm, 72 kg, machines, flexible eating, kg and AI off. Save kaya toast with two eggs and kopi C as one breakfast, verifying both day rows. Setup ends at Today. No consent schema draft or live sign-in was tested.
- **Repeat** on day two uses Food → Copy previous meal on main and Food → Repeat on the rehearsal. On day three, lunch intervenes. Both use Food → Choose past food → select both breakfast items → Copy selected. Require both breakfast entries and no chicken rice. These are specific routes, not an exhaustive shortest-path search.
- **Lunch** searches the local Singapore catalogue for chicken rice, roti prata and kopi O, adds each default serving to one draft and saves once. All three day entries must appear.
- **Pull** starts a blank workout with no matching history. Use four common exercise buttons and search for Machine High Row and Rope Face Pull. Enter 11/10/9 reps for each exercise, use Fill 2 blank loads, add a fourth set to Cable Curl as a drop of 12 kg × 10. Require 19 load fields, the selected drop type and 6,420 kg·reps on the saved summary. Main uses Mark all as done. The rehearsal opens type details for the drop and saves without that final prompt.
- **Prior set** opens a new Lat Pulldown the following day. Measure separately from the point where history is available. Main uses Fill from latest then marks the first set. Rehearsal marks the suggestion directly. Validate completion and 50 kg × 11. This measures one matching set in the logger, not a second completed workout.

The Dec 25 synthetic [#38 log](https://github.com/kentarororo/JIEN/issues/38) supplied the exercise list and drop-set pattern. The loads, reps and menu are controlled fixtures. Its manual hawker entry, Quick add breakfast, action sequence and estimated human seconds differ. No historical row was treated as a baseline observation.

### Reproduction

Use separate clean worktrees for the app exports and run the benchmark from the evidence checkout. Use Node 22.24.0, Corepack 0.37.0, pnpm 11.16.0, Chromium 156.0.8078.79 at /usr/bin/chromium, Linux, en-SG, 390 × 844 CSS pixels, service workers blocked. Run only the test exports with no production environment files. The fixture uses existing test helpers. Pilot runs used to debug selectors were discarded, including an unnecessary Change exercise tap on an already open picker.

```bash
export NODE_USE_ENV_PROXY=1 NODE_USE_SYSTEM_CA=1 EXPO_OFFLINE=1 CI=1
base=$(mktemp -d)
git worktree add --detach "$base/main" 2ef5b56c24c25574a7b73fa22184a3b0d1df9f75
git worktree add --detach "$base/rehearsal" b448d32a2d22f1bbf3df718bcbe64a3a181131f8
pnpm install --frozen-lockfile
for tree in main rehearsal; do
  (cd "$base/$tree" && pnpm install --frozen-lockfile && pnpm e2e:build) || exit 1
done
# Serve each export on loopback, using the paths above.
(cd "$base/main" && JIEN_E2E_PORT=4174 node scripts/serve-e2e-web.mjs) &
(cd "$base/rehearsal" && JIEN_E2E_PORT=4173 node scripts/serve-e2e-web.mjs) &
# After both print their listening addresses, run in the evidence checkout.
bash docs/qa/effort/run.sh
# Pass the printed Results path to report.py for the new run.
python3 docs/qa/effort/report.py docs/qa/effort/results.jsonl
```

Git object IDs for the inputs

- A, main `2ef5b56c24c25574a7b73fa22184a3b0d1df9f75`
- B, READ-ONLY rehearsal `b448d32a2d22f1bbf3df718bcbe64a3a181131f8`
- [Effort fixture](effort.ts) blob `598bf4b7b528810b30421662e79093f2a8cb4be7`
- Rehearsal e2e/helpers.ts blob `1fc005c108b744d3cfd71b4137c02a712ae55ebc`, used for both
- Shared Singapore catalogue blob `0bdf8281e573074a86bb5420ff0ada2e25c1f1ec`
- Shared exercise seed (src/lib/db/migrate.ts) blob `9dcaa62cd6d1f09db4466aeeddbfae33b0920502`
- [Raw observations](results.jsonl) blob `ec107cc176e08d1b9db80a38f6b5e821d3228d38`
