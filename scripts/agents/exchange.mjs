#!/usr/bin/env node
// Hand-over between GitHub and an agent whose sandbox has no GitHub sign-in (Codex).
// This script runs outside the sandbox, so the agent never holds a GitHub token.
//
//   node scripts/agents/exchange.mjs brief   <workdir> [base clone]   writes <workdir>/.agent/brief.md
//   node scripts/agents/exchange.mjs publish <workdir> [base clone]   publishes <workdir>/.agent/outbox
//
// Outbox: one JSON file per item.
//   {"branch":"codex/12-x","bundle":"12-x.bundle","title":"...","body":"Closes #12 ..."}
//   {"comment_on":12,"body":"..."}

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = process.env.JIEN_REPO ?? 'kentarororo/JIEN';
const BOARD = Number(process.env.JIEN_BOARD ?? 292);
const TRUSTED = 'kentarororo';
// Unattended runs may not change what runs unattended, or the rules.
const PROTECTED = [/^\.github\//, /^scripts\/agents\//, /^AGENTS\.md$/, /^CLAUDE\.md$/, /^docs\/agents\//];

const [command, workArg, baseArg] = process.argv.slice(2);
if (!['brief', 'publish'].includes(command) || !workArg) {
  console.error('usage: exchange.mjs brief|publish <workdir>');
  process.exit(2);
}
const work = path.resolve(workArg);
// Git runs in the base clone, which the agent's sandbox can't write to.
const repoDir = path.resolve(baseArg ?? workArg);
const box = path.join(work, '.agent');
const outbox = path.join(box, 'outbox');
mkdirSync(outbox, { recursive: true });

const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: repoDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const git = (...args) => run('git', args).trim();
const api = (route) => JSON.parse(run('gh', ['api', `repos/${REPO}/${route}`]));
function send(method, route, data) {
  const dir = mkdtempSync(path.join(tmpdir(), 'jien-x-'));
  const file = path.join(dir, 'body.json');
  writeFileSync(file, JSON.stringify(data));
  try {
    return JSON.parse(run('gh', ['api', '-X', method, `repos/${REPO}/${route}`, '--input', file]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function brief() {
  const comments = (n) =>
    api(`issues/${n}/comments?per_page=100`)
      .filter((c) => c.user.login === TRUSTED)
      .slice(-3)
      .map((c) => `> ${c.created_at} ${c.body.slice(0, 2500).replace(/\n/g, '\n> ')}`)
      .join('\n\n');
  const board = api(`issues/${BOARD}`).body ?? '';
  const today = board.slice(Math.max(0, board.indexOf('## Today')), board.indexOf('## The week') >= 0 ? board.indexOf('## The week') : undefined);
  const out = [`# Brief, ${new Date().toISOString()}`, today, '# Open pull requests'];
  for (const p of api('pulls?state=open&per_page=100').filter((x) => x.user.login === TRUSTED)) {
    const labels = p.labels.map((l) => l.name);
    out.push(`## PR #${p.number} ${p.title}\nbranch ${p.head.ref} at ${p.head.sha} [${labels.join(', ')}]`);
    if (/^codex\//.test(p.head.ref) || labels.includes('overhaul')) out.push(comments(p.number));
  }
  out.push('# Issues to build, in order');
  const seen = new Set();
  for (const label of ['overhaul', 'launch-blocker', 'push:today']) {
    for (const i of api(`issues?state=open&labels=${encodeURIComponent(label)}&sort=created&direction=asc&per_page=30`)) {
      if (i.pull_request || seen.has(i.number) || i.user.login !== TRUSTED) continue;
      seen.add(i.number);
      out.push(`## Issue #${i.number} ${i.title} [${i.labels.map((l) => l.name).join(', ')}]\n${i.body ?? ''}\n\n${comments(i.number)}`);
    }
  }
  writeFileSync(path.join(box, 'brief.md'), out.join('\n\n'));
  console.log(`brief: ${seen.size} issues`);
}

function publishBranch(item) {
  const { branch, bundle, title, body } = item;
  if (!/^(codex|claude)\/[A-Za-z0-9._/-]+$/.test(branch ?? '') || branch.includes('..')) throw new Error(`branch not allowed: ${branch}`);
  const file = path.join(outbox, path.basename(bundle ?? ''));
  if (!bundle || !existsSync(file)) throw new Error('bundle missing');
  const open = api('pulls?state=open&per_page=100').find((p) => p.head.ref === branch && p.head.repo?.full_name.toLowerCase() === REPO.toLowerCase());
  if (branch.startsWith('claude/') && !open) throw new Error('claude/ branches can only be updated when they have an open PR');
  git('fetch', '--quiet', 'origin', '+refs/heads/*:refs/remotes/origin/*');
  const ref = `refs/jien-agent/${branch}`;
  git('fetch', '--quiet', file, `+refs/heads/${branch}:${ref}`);
  const changed = git('diff', '--name-only', `origin/main...${ref}`).split('\n').filter(Boolean);
  const blocked = changed.filter((f) => PROTECTED.some((r) => r.test(f)));
  if (blocked.length) throw new Error(`changes protected files: ${blocked.join(', ')}`);
  if (!changed.length) throw new Error('no changes against main');
  // No force: a branch someone else moved on is refused.
  git('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', '--quiet', 'origin', `${ref}:refs/heads/${branch}`);
  const pr = open ?? send('POST', 'pulls', { title: title || branch, head: branch, base: 'main', body: body || '' });
  if (open && body) send('POST', `issues/${pr.number}/comments`, { body });
  send('POST', `issues/${pr.number}/labels`, { labels: ['needs-test', ...(item.overhaul ? ['overhaul'] : [])] });
  return `PR #${pr.number}`;
}

function publish() {
  const done = path.join(box, 'published');
  mkdirSync(done, { recursive: true });
  let failed = 0;
  for (const name of readdirSync(outbox).filter((f) => f.endsWith('.json')).sort()) {
    try {
      const item = JSON.parse(readFileSync(path.join(outbox, name), 'utf8').replace(/^\uFEFF/, ''));
      let what;
      if (item.branch) what = publishBranch(item);
      else if (Number.isInteger(item.comment_on) && item.body) {
        send('POST', `issues/${item.comment_on}/comments`, { body: String(item.body) });
        what = `comment on #${item.comment_on}`;
      } else throw new Error('unknown item');
      if (item.bundle) renameSync(path.join(outbox, path.basename(item.bundle)), path.join(done, path.basename(item.bundle)));
      renameSync(path.join(outbox, name), path.join(done, name));
      console.log(`published ${name}: ${what}`);
    } catch (e) {
      failed += 1; // stays in the outbox, and the next run is told why
      const why = String(e.stderr || e.message).trim().slice(0, 500);
      writeFileSync(path.join(outbox, `${name}.error.txt`), why);
      console.log(`not published ${name}: ${why}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

if (command === 'brief') brief();
else publish();
