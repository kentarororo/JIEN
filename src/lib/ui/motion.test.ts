import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  entranceDuration,
  entranceOffset,
  motionDurations,
  screenEntrance,
  shouldAnimateNumber,
} from './motion.ts';

test('press feedback and number animations stay inside their budgets', () => {
  assert.ok(motionDurations.press < 100);
  assert.ok(motionDurations.number < 300);
});

test('numbers animate only on a real change, never on first render or with reduced motion', () => {
  assert.equal(shouldAnimateNumber(null, 1650, false), false);
  assert.equal(shouldAnimateNumber(1650, 1650, false), false);
  assert.equal(shouldAnimateNumber(1650.2, 1650.4, false), false, 'a change that rounds away does not move');
  assert.equal(shouldAnimateNumber(1200, 1650, false), true);
  assert.equal(shouldAnimateNumber(1200, 1650, true), false);
  assert.equal(shouldAnimateNumber(Number.NaN, 1650, false), false);
});

test('pushed screens slide in, sheets rise, and the app start stays still', () => {
  const base = { firstFocus: true, canGoBack: true, closedPresentation: null, reduceMotion: false } as const;
  assert.equal(screenEntrance({ ...base, presentation: 'card' }), 'push');
  assert.equal(screenEntrance({ ...base, presentation: 'modal' }), 'present');
  assert.equal(screenEntrance({ ...base, canGoBack: false, presentation: 'card' }), 'none');
});

test('going back slides the previous screen in after a push, but not after a sheet', () => {
  const back = { firstFocus: false, canGoBack: false, presentation: 'card', reduceMotion: false } as const;
  assert.equal(screenEntrance({ ...back, closedPresentation: 'card' }), 'reveal');
  assert.equal(screenEntrance({ ...back, closedPresentation: 'modal' }), 'none');
  assert.equal(screenEntrance({ ...back, closedPresentation: null }), 'none');
});

test('reduced motion turns every screen transition off', () => {
  assert.equal(screenEntrance({ firstFocus: true, canGoBack: true, presentation: 'card', closedPresentation: null, reduceMotion: true }), 'none');
  assert.equal(screenEntrance({ firstFocus: false, canGoBack: true, presentation: 'card', closedPresentation: 'card', reduceMotion: true }), 'none');
});

test('entrances move from the expected edge and settle quickly', () => {
  assert.ok(entranceOffset('push').x > 0, 'push comes from the trailing edge');
  assert.ok(entranceOffset('reveal').x < 0, 'back comes from the leading edge');
  assert.ok(entranceOffset('present').y > 0, 'sheets rise from below');
  assert.deepEqual(entranceOffset('none'), { x: 0, y: 0, opacity: 1 });
  assert.equal(entranceDuration('none'), 0);
  assert.ok(entranceDuration('reveal') < entranceDuration('push'));
  assert.ok(entranceDuration('push') <= 300);
});
