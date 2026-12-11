import assert from 'node:assert/strict';
import test from 'node:test';

import { parseCardioMinutes, validateCardio } from './cardio.ts';

test('durations read the way people type them (#134)', () => {
  assert.equal(parseCardioMinutes('20'), 20);
  assert.equal(parseCardioMinutes(' 20.5 '), 20.5);
  assert.equal(parseCardioMinutes('20,5'), 20.5);
  assert.equal(parseCardioMinutes('15 mins'), 15);
  assert.equal(parseCardioMinutes('15min'), 15);
  assert.equal(parseCardioMinutes('45 Minutes'), 45);
  assert.equal(parseCardioMinutes('1h'), 60);
  assert.equal(parseCardioMinutes('1.5 hours'), 90);
  assert.equal(parseCardioMinutes('1 h 5 min'), 65);
  assert.equal(parseCardioMinutes('1hr 30'), 90);
});

test('clock readings are minutes:seconds, or hours:minutes:seconds (#134)', () => {
  assert.equal(parseCardioMinutes('20:00'), 20);
  assert.equal(parseCardioMinutes('20:30'), 20.5);
  assert.equal(parseCardioMinutes('90:00'), 90);
  assert.equal(parseCardioMinutes('1:05:00'), 65);
  assert.equal(parseCardioMinutes('0:45:30'), 45.5);
});

test('text that is not a duration is not read as one (#134)', () => {
  assert.equal(parseCardioMinutes(''), null);
  assert.equal(parseCardioMinutes('   '), null);
  assert.equal(parseCardioMinutes('twenty'), null);
  assert.equal(parseCardioMinutes('20:75'), null);
  assert.equal(parseCardioMinutes('20 km'), null);
  assert.equal(parseCardioMinutes('-5'), null);
});

test('a parsed duration still goes through the range check', () => {
  const minutes = parseCardioMinutes('20:00');
  assert.equal(validateCardio({ activity: 'walk', minutes: minutes!, distanceKm: null, effort: null }).minutes, 20);
  assert.throws(() => validateCardio({ activity: 'walk', minutes: parseCardioMinutes('25:00:00')!, distanceKm: null, effort: null }));
});
