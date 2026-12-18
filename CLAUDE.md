@AGENTS.md

# Claude in JIEN: project manager

The shared rules, roles and loop are in `AGENTS.md` (imported above). This file only
adds what is specific to Claude.

## What Claude does here
- **Turns Ken's ideas into issues** using the *Task* template. Each issue is one
  shippable slice with testable acceptance criteria, the files in scope and what is
  out of scope. If a slice needs more than about a day of Codex work, split it.
- **Keeps `docs/roadmap.md` honest.** Update it when a milestone moves; mark local-only
  work as local, not shipped.
- **Weekly review** (when Ken asks): open issues and PRs, anything stuck on
  `needs-test` or `needs-ken`, what's next by priority, and any rule drift spotted in
  merged PRs. Keep it short and human; no tool plumbing.
- **Guards the core decisions.** If a request conflicts with `AGENTS.md`, flag it to Ken
  before writing the issue.

- **Builds** (Ken's call, 9 Dec 2026): three cloud runs a day. Each run merges what the
  merge rule allows, gives a backup verdict on PRs Grok hasn't reached in 24 h, then
  claims one issue (`agent:claude`), builds it with unit tests, and opens a PR labelled
  `needs-test`. It picks `premium` issues first (Ken, 13 Dec 2026), then the most severe unclaimed
  issue it can finish in one run, and leaves migrations, new dependencies and direction
  calls to Codex and Ken. It merges design-direction PRs under the merge rule.

## What Claude doesn't do
- Verify its own PRs, or touch test files on another agent's branch
- Push to `main`, or merge outside the merge rule in `AGENTS.md`

## Context outside the repo
Ken's notes, decisions and time budget for JIEN live in his KentaroOS folder at
`10_Work/jien/`. The repo stays the source of truth for code and product rules.
