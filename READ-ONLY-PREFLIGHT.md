## READ-ONLY launch preflight for Claude

## 26 December update for Claude

READ-ONLY. Do not merge or deploy this branch. The earlier rehearsal below is historical.

Starting from 5c408ee95fcad1064bfc5427e031c510176ace0d, main and all previously integrated heads except #322 were unchanged. Rehearsed #322 at 32c262d0ad67c33a14301f03affee065945fa7f1 (runtime 6324e1efe6f0afee37ac02ea2851ba4b1bc828d2) then #168 at 9f2a2d0aa808be2242fa2082ad1f29acd6ed6067. The primary app tree is 755fc0ae019631301f154d123c1164599f4a35b9.

### Resolutions to carry forward
- #322 applied cleanly to the primary tree. Keep auth outside SQLite and the displaced flag above auth across logout and session restore. Preserve #317's Windows baselines, including training-history-390-win32.png. All six match #317 byte for byte.
- #168 conflicted in package.json. Preserve the existing pretest and test commands, append ai-guidance-errors.test.ts and wellness-provider-status.test.ts, and retain posttest in the consent variant. Compared against both parents and every tracked test file. All 85 primary and 87 detached unit files are registered.
- Only the detached #320/#321 variant conflicted in AI Settings. Keep one useSQLiteContext import and db handle, pass db to savePersonalGeminiKey, and keep health and healthError state independent of connection status. Retain both localAiAllowed and the Edge allowsAi check before provider calls. In _layout keep #321's startup boundary around RootContent, add useCallback, and nest WebSQLiteGate with onDisplaced inside WebAuthGate.
- #117 now opens AI connection through Settings, checks persisted success and offline error after reload, checks for leaked prompt or raw error strings, and records page errors throughout. The previous filter copied the empty error array at startup.
- Wide desktop initially found zero load fields because the compact labels differ. Accept only the compact or numbered kg and rep labels in daily-driver and require nine of each.

### Verification and limits

Both trees passed frozen pnpm 11.16.0 install, design checks, TypeScript, pnpm test (623 primary and 632 detached executions, lifecycle scripts included) and production-mode pnpm e2e:build against the fake Supabase origin. Node 22.24.0 and Corepack 0.37.0, environment proxy and system CA enabled. No runtime edits after export. Browser tests used Linux Chromium, 1366×900 and Pixel 7 emulation, one worker per checkout, tracing off and a 150-second test budget.

- Primary first run 11/12, then both offline day cases passed after the selector fix. Final rerun at 718f2b26ce9bd73f3b8393adc77df97955390815 passed all 12 together. Tests cover rejected key, quota, server configuration, missing endpoint, unavailable provider, offline retry and successful reply, redacted diagnostics after reopen, interrupted deletion cleanup and fresh onboarding, Google entry with a held SQLite lock, owner handoff across session restore, offline food and workout logging with reload and sync.
- Detached #320 and #321 with #168 and updated #322 passed 10/10 including AI retry, deletion, recovery, consent withdrawal and AI denial for storage-only permission. Two additional runs reopened Wellness after offline withdrawal and reconnection. Both saw guidance off, Send disabled and zero chat calls. Version 1 responses were mocked. No schema applied and no #319 policy or RLS verification.
- The 2.349 s simulated median is from docs/perf.md for #322 runtime 6324e1e, not a combined build or field measurement. Windows Edge training-history mismatch remains open. Physical installation, native/WebKit checks, live AI cause and provider configuration, deployed monitoring and production smoke remain unverified. No real account, key, deployment or live migration used.

Claude should carry the resolutions to the original stack in board order only after independent Grok review, current phone and desktop evidence, fresh green CI and acceptance checks. Ken retains privacy, migration, key and spending decisions. Keep #319 separate. No launch verdict.

## Historical rehearsal, 24 December

Disposable integration evidence only. Do not merge, deploy, or use as a review verdict. Reapply resolutions to the original PRs in board order after their gates clear.

### Included heads in integration order
- main 2ef5b56c24c25574a7b73fa22184a3b0d1df9f75
- #307 1f2ff73bfa2d154734f1f640ac6c6e9db9db9ff2
- #317 64637bfe1991f1098718b0f63064c926ef61c3ed
- #308 74d4075117f4dd3ad3eddd3e3ea2bd0b2b70b547
- #309 2502f6b01c219f9e0a2c1d4f476fc676a1dc8cbe
- #310 00da118c053fff4e5b07592b92434133ea86174e
- #311 b9ec33c459cbcbaa24aa80fe0acfe1db19d26a83
- #318 5a6326ce13b490c14978855b4cbda968227a79af
- #323 d14df1de2fa52cfae2ae7cc0d28ad72c5243d68c
- #322 14ef3f96f1f3b72bab2b07fa9c95008f73d254b6

### Resolution map
- #311, e2e/training-content-first.spec.ts — scope Log workout to Log training per #317 and keep Hide workout options from #311 before exercise search.
- #322, e2e/workout-import.spec.ts — wait for the deferred Settings heading, then require Data and use #317’s accessible name with the CSV preview description. All six Windows snapshots match #317 byte for byte.
- #322, src/app/_layout.tsx — retain web chrome, title and launch screen, remove the boot mark when ready and invoke prepareDailyRoutes from DatabaseRuntime. #318 and #323 applied cleanly before this layer.

### Detached only, excluded from the branch
- #320 74d4ba408e2baca99c10920da26e7618296d9e41
- #321 6c26e8aa46e6d912a6ebab3947a70b2d5056d337
- #168 9f2a2d0aa808be2242fa2082ad1f29acd6ed6067
- #319 c4006d5eb97016c6fb64747c92b512aa502b6ec2 was never applied. Main lacks privacy_choices and save_privacy_choices. #320 needs both, and #321 descends from #320. Mocked responses cannot establish RPC permissions, RLS, account deletion cascades, or deployed Edge compatibility.
- Rehearsed #320 after #323 in a detached checkout. Keep Head, LaunchScreen and ConsentBoundary in _layout. In web-auth-gate keep the branded loading return, tester copy, welcome dialogs and the full Privacy notice action, including direct /privacy and Back. Reconcile the summary dialog and full notice with Ken before shipping.
- #321 on that tree needs both useRef for #318 deletion and useSyncExternalStore for reports in (tabs)/settings.tsx. Keep capture alongside LaunchScreen in web-sqlite-gate and wrap startup in the recovery boundary while preserving the web title and route observer. Reapply #322 last.
- #168 has a package.json conflict and overlaps AI settings, wellness chat client and Edge work. Leave it separate.

### Verification
- Tested code tree at 1ad182f87c9dc43473cebdc47c2e96ca9acc60c2. Both checkouts used isolated Node 22.24.0, Corepack 0.37.0, pnpm 11.16.0 with frozen lockfile, NODE_USE_ENV_PROXY=1 and NODE_USE_SYSTEM_CA=1. Both passed pnpm typecheck, pnpm test (606 test executions here, 615 detached, including lifecycle scripts), and pnpm e2e:build using the fake Supabase origin.
- Local Linux Chromium 156 at 390×844, temporary Playwright config with two workers and 150s test budget, mocked network. No Windows Edge visual comparison, WebKit, native, cross-device sync, real account, actual Edge deployment or production verification.
- Primary first pass 15 passed, 2 phone-only skips and 1 failed. /qa-sign-in showed tabs but missed the 10s redirect assertion. It passed alone unchanged with tracing off. Passed public welcome dialogs and boot frame, training history and progress, food editing and repeat meals, full offline day and reconnect, install and offline reload, OAuth bypass, updates, offline welcome, deletion and both CSV import cases.
- Detached #320/#321 first pass 6 passed, including tester through privacy to setup, privacy withdrawal and AI denial, recovery and report controls. Deletion twice missed the 10s onboarding assertion at launch or account restore, then passed unchanged alone with tracing off. Investigate startup timing under contention before relying on CI. Synthetic only.
- Phone follow-up found a semantic collision in e2e/unmarked-sets-finish.spec.ts. Both original #78 cases expected a sheet with three valid rows, but #309 implements #303 AC2 in src/app/workouts/new.tsx:684 and both runs saved 512 kg·reps immediately. Keep direct-save coverage and exercise the #78 sheet by leaving the last reps field blank, checking 352 for all valid rows and 192 for just the ticked row. No product code changed for this test adjustment.

Claude owns merges. Require fresh independent Grok PASS on each final head, phone and desktop evidence, fresh green CI and acceptance review. Ken still owns consent copy, migrations and other owner decisions. Production smoke, cross-device and launch gates remain outstanding.

All three revised phone cases passed on Chromium Pixel 7 emulation at 83ec9fdad8e1aef1de0dc0ce2d9bca8de4677a47. Scoped the volume assertion to kg·reps work because the muscle breakdown repeats the same number. Only test code and this note changed after the build and unit run.
