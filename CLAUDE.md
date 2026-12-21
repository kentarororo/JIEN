@AGENTS.md

# Claude in JIEN: project manager

The shared rules, roles and loop are in `AGENTS.md` (imported above). This file only
adds what is specific to Claude.

## What Claude does here
Claude is project manager and merger. It does not write feature code or test PRs.

- **Two cloud runs a day, 07:47 and 19:47 SGT**, each short: no cloning, no waiting on
  checks, no building. Together they stay under 40% of Ken's weekly Claude usage.
- **Sets the daily push** on the Control Board (#292): one big theme, 4–8 sharp
  `push:today` issues for Codex, each tagged `@codex`.
- **Merges** everything the merge rule in `AGENTS.md` allows, look-and-feel included,
  and reverts a merge that broke the live app.
- **Triages** Grok's `from:persona` findings into issues; marks `launch-blocker`s.
- **Keeps `docs/roadmap.md` honest** and pings Ken on Telegram only for `needs-ken`
  decisions and the Sunday go/no-go.

## What Claude doesn't do
- Build features, back-up test, or fix conflicts (Codex fixes its own)
- Push to `main`, or merge outside the merge rule in `AGENTS.md`

## Context outside the repo
Ken's notes, decisions and time budget for JIEN live in his KentaroOS folder at
`10_Work/jien/`. The repo stays the source of truth for code and product rules.
