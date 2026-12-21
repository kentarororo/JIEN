import assert from 'node:assert/strict';
import test from 'node:test';

import { barcodeLookupFailure, foodSearchFailure, isConnectionFailure } from './lookup-failure.ts';

const chromium = new TypeError('Failed to fetch');
const webkit = new TypeError('Load failed');
const firefox = new TypeError('NetworkError when attempting to fetch resource.');
const native = new TypeError('Network request failed');

test('recognises dropped connections from every browser and React Native', () => {
  for (const cause of [chromium, webkit, firefox, native]) {
    assert.equal(isConnectionFailure(cause, null), true, cause.message);
  }
  assert.equal(isConnectionFailure(new Error('Food database request failed (500).'), true), false);
  assert.equal(isConnectionFailure(new Error('The food database took too long to respond. Try again.'), false), true);
});

test('an invalid barcode is still reported as invalid while offline', () => {
  const failure = barcodeLookupFailure(
    new Error('Scan or enter a valid 8-14 digit barcode.'),
    { online: false, retriesWhenOnline: true },
  );
  assert.deepEqual(failure, { offline: false, message: 'Scan or enter a valid 8-14 digit barcode.' });
});

test('offline barcode lookup says so, keeps the number and never shows the raw error', () => {
  for (const cause of [chromium, webkit]) {
    const failure = barcodeLookupFailure(cause, { online: false, retriesWhenOnline: true });
    assert.equal(failure.offline, true);
    assert.match(failure.message, /^You're offline/);
    assert.match(failure.message, /looked up again when you're back online/);
    assert.doesNotMatch(failure.message, /Failed to fetch|Load failed/);
  }
  const nativeFailure = barcodeLookupFailure(native, { online: null, retriesWhenOnline: false });
  assert.equal(nativeFailure.offline, true);
  assert.match(nativeFailure.message, /tap Look up barcode again when you have signal/);
});

test('a real no-match still reads as a no-match, not as offline', () => {
  const failure = barcodeLookupFailure(
    new Error('No food matched that barcode. Try another angle or enter it manually.'),
    { online: true, retriesWhenOnline: true },
  );
  assert.deepEqual(failure, {
    offline: false,
    message: 'No food matched that barcode. Try another angle or enter it manually.',
  });
});

test('a raw transport error while the device claims to be online is still treated as a connection failure', () => {
  const failure = barcodeLookupFailure(chromium, { online: true, retriesWhenOnline: true });
  assert.equal(failure.offline, true);
  assert.doesNotMatch(failure.message, /Failed to fetch/);
});

test('offline food search points to saved foods or manual entry, not to creating a duplicate', () => {
  const withLocal = foodSearchFailure(chromium, { online: false, retriesWhenOnline: true, localMatches: 3 });
  assert.equal(withLocal.offline, true);
  assert.equal(withLocal.message, "You're offline, so only your saved foods are shown (3). The online search runs again when you're back online.");

  const none = foodSearchFailure(webkit, { online: false, retriesWhenOnline: false, localMatches: 0 });
  assert.equal(none.offline, true);
  assert.match(none.message, /online food database wasn't searched/);
  assert.match(none.message, /Search again when you have signal/);
  assert.doesNotMatch(none.message, /Load failed|private food/);
});

test('an online search failure keeps its reason and the private-food route', () => {
  const failure = foodSearchFailure(
    new Error('The food database took too long to respond. Try again.'),
    { online: true, retriesWhenOnline: true, localMatches: 0 },
  );
  assert.deepEqual(failure, {
    offline: false,
    message: 'The food database took too long to respond. Try again. You can still create a private food below.',
  });
  assert.equal(
    foodSearchFailure(new Error('Food database request failed (502).'), { online: true, retriesWhenOnline: true, localMatches: 1 }).message,
    'Food database request failed (502). 1 saved match is shown.',
  );
});
