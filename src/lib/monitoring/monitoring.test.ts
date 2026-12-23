import assert from 'node:assert/strict';
import test from 'node:test';
import type { Decision } from '../consent';
import { allowReports, attachRecorder, capture, deliver, diagnostic, type Report } from './index';
import { sentryProvider } from './sentry';

const choice: Decision = {
  owner: 'synthetic-owner', revision: 'synthetic-revision', pending: false, conflict: false,
  sync: true, ai: false, version: 1, time: '', previous: null,
};
const privateText = 'food=example weight=123 sleep=456 injury=example note=private userId=synthetic-owner';
const report = diagnostic(Object.assign(new Error(privateText), { user: choice.owner, extra: privateText }),
  '/meals/synthetic-owner?details=' + privateText, '0.1.0');

test('only fixed codes, template routes and app version survive arbitrary errors', () => {
  assert.deepEqual(report, { code: 'UI_RENDER_ERROR', route: '/meals/[id]', version: '0.1.0' });
  assert.deepEqual(diagnostic({ get name() { throw new Error(privateText); } }, '/unknown/' + privateText, privateText),
    { code: 'UI_RENDER_ERROR', route: 'unknown', version: 'unknown' });
  assert.equal(diagnostic(privateText, '/today#' + privateText, '').route, '/today');
  assert.equal(diagnostic(privateText, '/workouts/123/private', '').route, 'unknown');
});

test('startup errors become local codes only when storage opens', () => {
  capture(new Error('SQLite ' + privateText));
  const saved: Report[] = [];
  const detach = attachRecorder((entry, _, localOnly) => {
    assert.ok(localOnly);
    saved.push(entry);
  });
  detach();
  assert.deepEqual(saved, [{ code: 'LOCAL_STORAGE_ERROR', route: 'unknown', version: 'unknown' }]);
});

test('no automatic sharing, no stale grants, no replay after withdrawal or provider failure', async () => {
  let calls = 0;
  const send = async () => { calls++; throw new Error('offline'); };
  const read = async () => choice;
  await deliver(report, send, read);
  allowReports(choice);
  await deliver(report, null, read);
  for (const next of [null, { ...choice, sync: false }, { ...choice, pending: true },
    { ...choice, owner: 'other' }, { ...choice, conflict: true }, { ...choice, revision: 'other' }]) {
    await deliver(report, send, async () => next);
  }
  await deliver(report, send, async () => { throw new Error('no storage'); });
  const pending = deliver(report, send, read);
  allowReports(null);
  await pending;
  assert.equal(calls, 0);
  allowReports(choice);
  await deliver(report, send, read);
  allowReports(null);
  assert.equal(calls, 1);
});

test('web envelope omits credentials, referrer and private metadata at the transport boundary', async () => {
  assert.equal(sentryProvider(), null);
  assert.equal(sentryProvider('https://example.invalid/123'), null);
  const key = '0'.repeat(32);
  const provider = sentryProvider(`https://${key}@o0.ingest.us.sentry.io/0`, async (url, options) => {
    assert.equal(url, `https://o0.ingest.us.sentry.io/api/0/envelope/?sentry_version=7&sentry_key=${key}`);
    assert.equal(options?.credentials, 'omit');
    assert.equal(options?.referrerPolicy, 'no-referrer');
    assert.equal(options?.redirect, 'error');
    const [header, item, event] = String(options?.body).trim().split('\n').map(line => JSON.parse(line));
    assert.match(header.event_id, /^[a-f0-9]{32}$/);
    assert.deepEqual(item, { type: 'event' });
    assert.deepEqual(event, { event_id: header.event_id, level: 'error', message: 'UI_RENDER_ERROR',
      release: '0.1.0', tags: { route: '/meals/[id]' } });
    return new Response();
  });
  assert.ok(provider);
  await provider(report);
});
