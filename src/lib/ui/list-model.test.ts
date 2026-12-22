import assert from 'node:assert/strict';
import test from 'node:test';

import { spacing } from '../../theme/tokens.ts';
import { APPEARANCE_OPTIONS, appearanceLabel, dividerInset, LIST_ICON_BOX, listRowAccessibilityLabel, withDividers } from './list-model.ts';

test('dividers sit between rows, never after the last one (#204)', () => {
  const divider = (index: number) => `divider-${index}`;
  assert.deepEqual(withDividers([], divider), []);
  assert.deepEqual(withDividers(['a'], divider), ['a']);
  assert.deepEqual(withDividers(['a', 'b', 'c'], divider), ['a', 'divider-1', 'b', 'divider-2', 'c']);
});

test('dividers are inset to where the row text starts', () => {
  assert.equal(dividerInset(false), spacing.md);
  assert.equal(dividerInset(true), spacing.md + LIST_ICON_BOX + spacing.sm);
  assert.ok(dividerInset(true) > dividerInset(false));
});

test('a row announces its title, then its value, then its subtitle', () => {
  assert.equal(listRowAccessibilityLabel({ title: 'Sync now' }), 'Sync now');
  assert.equal(listRowAccessibilityLabel({ title: 'Appearance', value: 'Dark' }), 'Appearance, Dark');
  assert.equal(listRowAccessibilityLabel({ title: 'AI connection', subtitle: 'Meal photos and wellness replies' }), 'AI connection, Meal photos and wellness replies');
  assert.equal(listRowAccessibilityLabel({ title: 'Account', value: 'Cloud current', subtitle: '  ' }), 'Account, Cloud current');
  assert.equal(listRowAccessibilityLabel({ title: 'Delete account', subtitle: 'Permanent', accessibilityLabel: 'Delete account' }), 'Delete account');
});

test('appearance offers system, light and dark, and names the current choice', () => {
  assert.deepEqual(APPEARANCE_OPTIONS.map((option) => option.value), ['system', 'light', 'dark']);
  assert.equal(appearanceLabel('system'), 'System');
  assert.equal(appearanceLabel('dark'), 'Dark');
  assert.equal(appearanceLabel('light'), 'Light');
});
