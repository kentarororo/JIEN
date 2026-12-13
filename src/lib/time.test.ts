import assert from 'node:assert/strict';
import test from 'node:test';

import { dayRouteParams, historicalDateKey, loggingDayLabel, localTimestampForDate, localTimestampForDateAndTime, shiftLocalDateKey, toLocalDateKey } from './time.ts';

test('creates a local timestamp on the selected calendar day', () => {
  const timestamp = localTimestampForDate('2026-07-12', new Date(2026, 7, 14, 18, 25, 30));
  assert.equal(toLocalDateKey(new Date(timestamp)), '2026-07-12');
  assert.equal(new Date(timestamp).getHours(), 18);
});

test('rejects calendar rollover dates', () => {
  assert.throws(() => localTimestampForDate('2026-02-30'), /valid calendar date/);
});

test('creates a local scheduled timestamp from a calendar day and clock time', () => {
  const value = localTimestampForDateAndTime('2026-08-20', '18:30');
  const date = new Date(value);
  assert.equal(toLocalDateKey(date), '2026-08-20');
  assert.equal(date.getHours(), 18);
  assert.equal(date.getMinutes(), 30);
});

test('rejects invalid planned-workout times', () => {
  assert.throws(() => localTimestampForDateAndTime('2026-08-20', '25:00'));
  assert.throws(() => localTimestampForDateAndTime('2026-08-20', '6pm'));
});

test('moves historical food days across month and daylight-saving boundaries', () => {
  assert.equal(shiftLocalDateKey('2026-08-01', -1), '2026-07-31');
  assert.equal(shiftLocalDateKey('2026-03-08', 1), '2026-03-09');
  assert.throws(() => shiftLocalDateKey('2026-02-30', 1), /valid calendar date/);
  assert.throws(() => shiftLocalDateKey('2026-08-01', 0.5), /whole days/);
});

test('food history accepts only valid today-or-earlier route dates', () => {
  assert.equal(historicalDateKey('2026-08-20', '2026-08-21'), '2026-08-20');
  assert.equal(historicalDateKey('2026-08-22', '2026-08-21'), '2026-08-21');
  assert.equal(historicalDateKey('not-a-date', '2026-08-21'), '2026-08-21');
});

test('a day route leaves today out so the view follows the clock across midnight (#146)', () => {
  // Friday 22:15: food saved for today must not pin the URL to Friday.
  assert.deepEqual(dayRouteParams('2026-12-04', '2026-12-04'), {});
  // A day the user chose stays pinned.
  assert.deepEqual(dayRouteParams('2026-12-03', '2026-12-04'), { date: '2026-12-03' });
  // Saturday 07:40 reload of a route written on Friday night: nothing pinned, so Food
  // resolves to the new today rather than Friday.
  const savedOnFriday = dayRouteParams('2026-12-04', '2026-12-04');
  assert.equal(historicalDateKey(savedOnFriday.date, '2026-12-05'), '2026-12-05');
});

test('a day route defaults to the local clock for today', () => {
  assert.deepEqual(dayRouteParams(toLocalDateKey()), {});
});

test('Add food names a day other than today with its weekday, and calls yesterday yesterday (#113)', () => {
  assert.equal(loggingDayLabel(undefined, '2026-11-09'), null);
  assert.equal(loggingDayLabel('2026-11-09', '2026-11-09'), null);
  assert.equal(loggingDayLabel('2026-11-08', '2026-11-09'), 'yesterday, Sun 8 Nov');
  assert.equal(loggingDayLabel('2026-11-06', '2026-11-09'), 'Fri 6 Nov');
  // Across a month and a year boundary.
  assert.equal(loggingDayLabel('2026-11-30', '2026-12-01'), 'yesterday, Mon 30 Nov');
  assert.equal(loggingDayLabel('2026-12-31', '2027-01-01'), 'yesterday, Thu 31 Dec');
  // A malformed or impossible date leaves the usual wording alone.
  assert.equal(loggingDayLabel('2026-02-30', '2026-03-05'), null);
  assert.equal(loggingDayLabel('yesterday', '2026-03-05'), null);
});
