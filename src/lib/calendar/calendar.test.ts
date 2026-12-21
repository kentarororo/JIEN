import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildMonthGrid, calendarSelectionForDate, dayAccessibilityText, daySummaryText, isRepeatedCalendarDayActivation, moveMonth, moveMonthSelection } from './index.ts';

const todayScreen = () => readFileSync(new URL('../../app/(tabs)/today.tsx', import.meta.url), 'utf8');

test('builds a stable six-week Monday-first month grid', () => {
  const cells = buildMonthGrid(new Date(2026, 7, 1), new Date(2026, 7, 14));
  assert.equal(cells.length, 42);
  assert.equal(cells[0]?.dateKey, '2026-07-27');
  assert.equal(cells.at(-1)?.dateKey, '2026-09-06');
  assert.equal(cells.find((cell) => cell.isToday)?.dateKey, '2026-08-14');
});

test('moves across year boundaries without date overflow', () => {
  const next = moveMonth(new Date(2026, 11, 31), 1);
  assert.equal(next.getFullYear(), 2027);
  assert.equal(next.getMonth(), 0);
  assert.equal(next.getDate(), 1);
});

test('keeps calendar selection inside the newly visible month', () => {
  const september = moveMonthSelection(new Date(2026, 7, 1), '2026-08-31', 1);
  assert.equal(september.dateKey, '2026-09-30');

  const january = moveMonthSelection(new Date(2026, 11, 1), '2026-12-14', 1);
  assert.equal(january.dateKey, '2027-01-14');
});

test('an adjacent-month day moves the visible calendar with the selection', () => {
  const selection = calendarSelectionForDate('2026-09-01');
  assert.equal(selection?.dateKey, '2026-09-01');
  assert.equal(selection?.month.getFullYear(), 2026);
  assert.equal(selection?.month.getMonth(), 8);
  assert.equal(selection?.month.getDate(), 1);
  assert.equal(calendarSelectionForDate('2026-02-31'), null);
  assert.equal(calendarSelectionForDate('not-a-date'), null);
});

test('opens a day workspace only for a quick repeated activation of the same date', () => {
  const first = { dateKey: '2026-08-24', activatedAt: 1_000 };
  assert.equal(isRepeatedCalendarDayActivation(null, first), false);
  assert.equal(isRepeatedCalendarDayActivation(first, { ...first, activatedAt: 1_350 }), true);
  assert.equal(isRepeatedCalendarDayActivation(first, { dateKey: '2026-08-25', activatedAt: 1_200 }), false);
  assert.equal(isRepeatedCalendarDayActivation(first, { ...first, activatedAt: 1_600 }), false);
});

test('the calendar day workspace keeps itemized training and food edit routes date-aware', () => {
  const source = todayScreen();
  assert.match(source, /isRepeatedCalendarDayActivation/);
  assert.match(source, /<Button label="Open day"/);
  assert.match(source, /dayWorkspaceOpen \? <Modal visible/);
  assert.match(source, /if \(dayWorkspaceOpen \|\| !dayDestination\) return/);
  assert.match(source, /router\.push\(dayDestination\)/);
  assert.match(source, /pathname: '\/workouts\/new', params: \{ date: selectedDate \}/);
  // Food leaves today out of the URL so it follows the clock across midnight (#146).
  assert.match(source, /pathname: '\/food', params: dayRouteParams\(selectedDate\)/);
  assert.match(source, /pathname: '\/workouts\/\[id\]'/);
  assert.match(source, /href=\{`\/meals\/\$\{meal\.id\}` as Href\}/);
  assert.match(source, /Review · Edit/);
  assert.match(source, /Loading this day’s records/);
  assert.match(source, /CalendarLegendItem/);
  assert.match(source, /selectedRecordCompact/);
});

const oneOfEach = {
  workoutCount: 1, plannedWorkoutCount: 0, workingSetCount: 1, mealCount: 1,
  bodyMeasurementCount: 1, sleepLogCount: 1, caloriesKcal: 612.4,
};

test('day summary counts one of a thing in the singular (#212)', () => {
  assert.equal(daySummaryText(oneOfEach), '1 completed · 0 planned · 1 training set · 1 meal · 1 body log · 1 sleep log · 612 kcal');
  assert.equal(
    daySummaryText({ ...oneOfEach, workingSetCount: 8, mealCount: 0, bodyMeasurementCount: 2, sleepLogCount: 0 }, 2),
    '1 completed · 0 planned · 8 training sets · 0 meals · 2 body logs · 0 sleep logs · 612 kcal · 2 cardio',
  );
});

test('a calendar day reads its counts in the singular too (#212)', () => {
  assert.equal(dayAccessibilityText(oneOfEach), '1 completed workout, 0 planned workouts, 1 meal, 1 body measurement, 1 sleep log');
  assert.doesNotMatch(todayScreen(), /\$\{selectedActivity\.mealCount\} meals/);
});
