# The autonomous loop

How Claude, Codex and Grok run JIEN without Ken. Rules: `AGENTS.md`. Board: issue #292.

## Who runs where

| Agent | Where | When | Run prompt |
|---|---|---|---|
| Claude | Anthropic cloud (scheduled task) | 07:47 and 19:47 SGT | Kept in Claude's scheduled task |
| Codex | Ken's PC | About every 90 min, 08:00–02:00 | `docs/agents/runs/codex-build.md` |
| Codex | Codex cloud | When Claude tags `@codex` on a `push:today` issue | The issue itself, plus `AGENTS.md` |
| Grok | Ken's PC | About every 2 h, 08:45–01:45 | `docs/agents/runs/grok-test.md` |
| Grok | Ken's PC | 12:00, 17:00, 22:00 | `docs/agents/runs/grok-persona.md` |
| Grok | Grok Bot (cloud computer, routines) | Tests about every 2 h; synthetic users 12:00, 17:00, 22:00 | Same two prompts |
| Grok | GitHub Actions (optional, per-use API key) | Only when Grok hasn't run for 3 h | Same two prompts |

## Pacing
Codex and Grok aim for about 90% of their weekly limits, spread evenly until their
weekly reset. Before each run, `scripts/agents/pace.mjs` compares runs so far with an
even spread of the week's budget and skips the run if the agent is ahead. A usage-limit
message pauses that agent for 5 hours. At each weekly reset the budget tunes itself: if
the agent hit its limit, next week's budget is 92% of the runs it managed before that;
if it never hit the limit, the budget rises by 30%. The count lives in a hidden block on
#292, shared by the PC and the cloud. Reset times default to Monday 00:00 SGT; tell
Claude the real ones and it updates them.

Claude's own JIEN work stays under 40% of Ken's weekly Claude usage: two short runs a
day on Sonnet, no building.

## Ken's setup on the PC (about 15 minutes, once)
1. Check `codex` and `grok` are installed and signed in (`docs/agents/local-setup.md`):
   run `codex` and `grok` once each in any folder and sign in if asked.
2. In PowerShell:
   ```powershell
   cd $env:USERPROFILE
   git clone https://github.com/kentarororo/JIEN.git jien-setup
   powershell -ExecutionPolicy Bypass -File jien-setup\scripts\agents\install.ps1
   ```
   This creates `%USERPROFILE%\jien-agents` (separate working folders for each run
   type) and the three Windows schedules. Re-run it any time to update.
3. Give Grok a QA account for the live app (`docs/qa-sign-in.md`), saved on this PC only:
   ```powershell
   [Environment]::SetEnvironmentVariable("JIEN_QA_EMAIL", "<qa email>", "User")
   [Environment]::SetEnvironmentVariable("JIEN_QA_PASSWORD", "<qa password>", "User")
   ```
4. Keep the PC awake while plugged in: `powercfg /change standby-timeout-ac 0`. Stay
   signed in to Windows; the runs pause while the PC is off or asleep.
5. Tell Claude both weekly reset times (`/status` in Codex; usage settings in Grok).

To stop everything: `powershell -ExecutionPolicy Bypass -File %USERPROFILE%\jien-agents\base\scripts\agents\install.ps1 -Uninstall`.
Logs: `%USERPROFILE%\jien-agents\logs`.

**Risk to know:** the scheduled agents run unattended with permission to edit files and
use the network. Codex is limited to its own working folder; Grok runs with
auto-approve. Both work only in `jien-agents`, but it is still your personal PC.

## Cloud setup (optional, for when the PC is off)

### Codex cloud (uses your ChatGPT plan)
1. Open https://chatgpt.com/codex, connect GitHub and allow `kentarororo/JIEN`.
2. Create an environment for the repo. Setup script:
   `corepack enable && pnpm install --frozen-lockfile`. Turn internet access on for the
   package registries.
3. That's all. Claude tags `@codex` on each `push:today` issue, and Codex cloud picks
   them up alongside the PC runs. If Codex hasn't replied to a tag within a day, Claude
   says so once.

Don't put Codex's ChatGPT sign-in into GitHub Actions for this repo: OpenAI's guidance
is to use that only on trusted private infrastructure, never public repos.

### Grok cloud (billed per use by xAI)
GitHub Actions can run Grok as a backup when the PC is off
(`.github/workflows/agent-grok-cloud.yml`). Headless Grok in the cloud signs in with an
xAI API key, which xAI bills per use, separately from a SuperGrok subscription. Set a
monthly spend cap in the xAI console first. Then in GitHub → Settings → Secrets and
variables → Actions:
- Secrets: `XAI_API_KEY`, `AGENT_GH_TOKEN` (a fine-grained token for this repo with
  contents, issues and pull requests read/write; GitHub's own Actions token can't
  trigger the PR checks), `JIEN_QA_EMAIL`, `JIEN_QA_PASSWORD`.
- Variable: `GROK_CLOUD` = `on`. Set it to anything else to switch the cloud runs off.
