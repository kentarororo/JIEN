#!/usr/bin/env node
// Pacing for Codex and Grok: spread each agent's runs evenly across its usage week so it
// lands near 90% of the weekly limit at reset, without running dry midweek.
//
// State lives in a hidden block on the Control Board issue, so Ken's PC and the cloud
// workflow share one count.
//
//   node scripts/agents/pace.mjs check  <codex|grok> [--fallback-hours N]
//        exit 0 = run now, exit 10 = skip (reason printed)
//   node scripts/agents/pace.mjs record <codex|grok> <ok|limit|fail|skip> [--where pc|cloud]
//   node scripts/agents/pace.mjs show
//
// Needs the GitHub CLI (`gh`) signed in, or GH_TOKEN set.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const REPO = process.env.JIEN_REPO ?? 'kentarororo/JIEN';
const BOARD = process.env.JIEN_BOARD ?? '292';
const WEEK_MS = 7 * 24 * 3600 * 1000;
const SGT_OFFSET_MS = 8 * 3600 * 1000;
const COOLDOWN_MS = 5 * 3600 * 1000;
const START = '<!-- pacing';
const END = 'pacing -->';

// Starting guesses for week 1. The weekly roll-over tunes them from real limit hits.
const DEFAULTS = {
  codex: { budget: 70, resetDow: 1, resetHour: 0 },
  grok: { budget: 60, resetDow: 1, resetHour: 0 },
};

function gh(args, input) {
  return execFileSync('gh', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] });
}

function readBoard() {
  const body = JSON.parse(gh(['api', `repos/${REPO}/issues/${BOARD}`])).body ?? '';
  const a = body.indexOf(START);
  const b = body.indexOf(END);
  let state = { version: 1, agents: {} };
  if (a >= 0 && b > a) {
    try {
      state = JSON.parse(body.slice(a + START.length, b).trim());
    } catch {
      // A hand-edited or broken block starts again from defaults.
    }
  }
  return { body, state };
}

function writeBoard(body, state) {
  const block = `${START}\n${JSON.stringify(state)}\n${END}`;
  const a = body.indexOf(START);
  const b = body.indexOf(END);
  const next = a >= 0 && b > a ? body.slice(0, a) + block + body.slice(b + END.length) : `${body}\n\n${block}`;
  const dir = mkdtempSync(path.join(tmpdir(), 'jien-pace-'));
  const file = path.join(dir, 'body.json');
  writeFileSync(file, JSON.stringify({ body: next }));
  try {
    gh(['api', '-X', 'PATCH', `repos/${REPO}/issues/${BOARD}`, '--input', file, '--silent']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Start of the current usage week, as epoch ms. Reset times are in Singapore time.
function weekStart(now, resetDow, resetHour) {
  const sgt = new Date(now + SGT_OFFSET_MS);
  const candidate = Date.UTC(sgt.getUTCFullYear(), sgt.getUTCMonth(), sgt.getUTCDate(), resetHour) - SGT_OFFSET_MS;
  const daysBack = (sgt.getUTCDay() - resetDow + 7) % 7;
  let start = candidate - daysBack * 24 * 3600 * 1000;
  if (start > now) start -= WEEK_MS;
  return start;
}

function agentState(state, name, now) {
  const s = (state.agents[name] ??= { ...DEFAULTS[name], weekStart: 0, runs: 0 });
  const current = weekStart(now, s.resetDow, s.resetHour);
  if (s.weekStart !== current) {
    if (s.weekStart) {
      // Tune next week's budget from what happened this week.
      if (s.runsAtFirstLimit) s.budget = Math.max(10, Math.round(s.runsAtFirstLimit * 0.92));
      else if (s.runs >= s.budget * 0.95) s.budget = Math.round(s.budget * 1.3);
      s.history = [
        { weekStart: new Date(s.weekStart).toISOString(), runs: s.runs, runsAtFirstLimit: s.runsAtFirstLimit ?? null },
        ...(s.history ?? []),
      ].slice(0, 4);
    }
    s.weekStart = current;
    s.runs = 0;
    s.runsAtFirstLimit = null;
    s.cooldownUntil = null;
  }
  return s;
}

function flag(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const [command, name, result, ...rest] = process.argv.slice(2);
const now = Date.now();

if (command === 'show') {
  console.log(JSON.stringify(readBoard().state, null, 2));
  process.exit(0);
}
if (!['check', 'record'].includes(command) || !DEFAULTS[name]) {
  console.error('usage: pace.mjs check|record <codex|grok> [ok|limit|fail]');
  process.exit(2);
}

const { body, state } = readBoard();
const s = agentState(state, name, now);

if (command === 'check') {
  const args = [result, ...rest].filter(Boolean);
  const fallbackHours = Number(flag(args, '--fallback-hours') ?? 0);
  const elapsed = (now - s.weekStart) / WEEK_MS;
  const allowed = Math.min(s.budget, Math.ceil(s.budget * elapsed) + 1);
  let skip = null;
  if (s.cooldownUntil && now < s.cooldownUntil) skip = `cooling down after a usage limit until ${new Date(s.cooldownUntil).toISOString()}`;
  else if (s.runs >= s.budget) skip = `weekly budget of ${s.budget} runs used`;
  else if (s.runs >= allowed) skip = `ahead of pace (${s.runs} runs, ${allowed} allowed so far this week)`;
  else if (fallbackHours && s.lastRunAt && now - s.lastRunAt < fallbackHours * 3600 * 1000) skip = `ran ${s.lastRunWhere ?? 'elsewhere'} within ${fallbackHours} h`;
  writeBoard(body, state); // persists any week roll-over
  if (skip) {
    console.log(`skip ${name}: ${skip}`);
    process.exit(10);
  }
  console.log(`run ${name}: ${s.runs + 1} of ${s.budget} this week`);
  process.exit(0);
}

// record
// A run that couldn't start (not signed in, crashed at once) used nothing.
if (result !== 'skip') {
  s.runs += 1;
  s.lastRunAt = now;
}
s.lastRunWhere = flag(rest, '--where') ?? 'pc';
s.lastResult = result ?? 'ok';
if (result === 'limit') {
  s.runsAtFirstLimit ??= s.runs;
  s.cooldownUntil = now + COOLDOWN_MS;
}
writeBoard(body, state);
console.log(`recorded ${name}: ${s.lastResult}, ${s.runs} of ${s.budget} this week`);
