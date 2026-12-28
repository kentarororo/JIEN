/**
 * Pure helpers behind the grouped-list building blocks in `src/components/list.tsx`
 * (premium track, issue 204). Kept free of React Native so they run in node tests.
 */

import { spacing } from '../../theme/tokens.ts';

/** Leading icon box in a list row, in points. The icon itself is drawn smaller inside. */
export const LIST_ICON_BOX = 28;

/**
 * Dividers start where the row's text starts, like iOS Settings: inset by the row's
 * leading padding, plus the icon box and its gap when the group's rows carry icons.
 */
export function dividerInset(withIcons: boolean): number {
  return spacing.md + (withIcons ? LIST_ICON_BOX + spacing.sm : 0);
}

/** Puts one divider between neighbouring items and none after the last. */
export function withDividers<Item, Divider>(items: readonly Item[], divider: (index: number) => Divider): Array<Item | Divider> {
  const result: Array<Item | Divider> = [];
  items.forEach((item, index) => {
    if (index > 0) result.push(divider(index));
    result.push(item);
  });
  return result;
}

/**
 * What a screen reader announces for a row: the explicit label when given, otherwise
 * the title, then the trailing value, then the subtitle.
 */
export function listRowAccessibilityLabel(row: { title: string; subtitle?: string | null; value?: string | null; accessibilityLabel?: string }): string {
  if (row.accessibilityLabel) return row.accessibilityLabel;
  return [row.title, row.value, row.subtitle].filter((part): part is string => Boolean(part && part.trim())).join(', ');
}

export type AppearancePreference = 'system' | 'light' | 'dark';

export const APPEARANCE_OPTIONS: ReadonlyArray<{ value: AppearancePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function appearanceLabel(preference: AppearancePreference): string {
  return APPEARANCE_OPTIONS.find((option) => option.value === preference)?.label ?? 'System';
}
