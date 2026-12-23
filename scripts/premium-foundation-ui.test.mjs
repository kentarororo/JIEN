import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// #204: premium foundation. Grouped lists, a sticky action bar and a sheet, proven on Settings.
const list = readFileSync(new URL('../src/components/list.tsx', import.meta.url), 'utf8');
const settings = readFileSync(new URL('../src/app/(tabs)/settings.tsx', import.meta.url), 'utf8');

test('list building blocks are exported and drawn from design tokens', () => {
  for (const name of ['ListGroup', 'ListRow', 'StickyActionBar', 'Sheet']) {
    assert.match(list, new RegExp(`export function ${name}\\(`), `${name} is exported`);
  }
  assert.match(list, /minHeight: controls\.height/, 'rows are at least the 48 pt control height');
  assert.match(list, /height: StyleSheet\.hairlineWidth/, 'dividers are hairlines');
  assert.match(list, /marginLeft: inset/, 'dividers are inset from the leading edge');
  assert.match(list, /withDividers\(rows/, 'dividers go between rows only');
  assert.match(list, /pressed && \{ backgroundColor: colors\.surfaceMuted \}/, 'rows show a pressed state');
  assert.match(list, /borderColor: focused \? colors\.accent : 'transparent'/, 'rows show a keyboard focus ring');
  assert.doesNotMatch(list, /textTransform: 'uppercase'/, 'group headers are sentence case, not eyebrows');
  assert.match(list, /role="heading" aria-level=\{2\}/, 'group headers are headings');
});

test('the sheet dims the screen, closes on Close, backdrop, Escape or back, and is a modal dialog', () => {
  assert.match(list, /<Modal visible=\{visible\} transparent/);
  assert.match(list, /onRequestClose=\{dismissible \? onClose : undefined\}/, 'Escape on web and Android back call onClose');
  assert.match(list, /backgroundColor: colors\.overlay/, 'the backdrop is dimmed');
  assert.match(list, /role="dialog"[\s\S]*aria-modal/, 'announced as a modal dialog; React Native Web traps focus inside a Modal');
  assert.match(list, /<Button label=\{closeLabel\} onPress=\{onClose\}/, 'dismissible sheets have a visible Close');
});

test('the sticky action bar has one primary action and an optional quiet secondary', () => {
  assert.match(list, /StickyActionBar\(\{ primary, secondary \}/);
  assert.match(list, /variant="primary"/);
  assert.match(list, /variant="quiet"/);
  assert.match(list, /barPrimary: \{ flexGrow: 1/, 'the primary action takes the remaining width at 360 to 768 px');
});

test('Settings is built on grouped lists with no nested cards or eyebrows', () => {
  assert.match(settings, /from '@\/components\/list'/);
  assert.doesNotMatch(settings, /<Card\b/, 'no cards on Settings');
  assert.doesNotMatch(settings, /SectionHeading/, 'group headers replace section headings');
  assert.doesNotMatch(settings, /eyebrow=/, 'no eyebrow labels');
  for (const header of ['Profile', 'Preferences', 'Health guidance', 'Contextual reminders', 'Account and sync', 'App recovery', 'Export']) {
    assert.match(settings, new RegExp(`<ListGroup[^>]*header="${header}"`), `${header} is a list group`);
  }
  assert.match(settings, /<Sheet visible=\{appearanceOpen\} title="Appearance"/, 'appearance opens in a sheet');
  assert.match(settings, /Not medical advice/, 'the medical disclaimer stays reachable from Settings');
});

test('every Settings action is still reachable', () => {
  for (const label of ['Review profile', 'Start guided setup', 'AI connection', 'Open wellness', 'Sync now', 'Sign out', 'Sign in or create account',
    'Clear recovery history', 'Workout CSV', 'Nutrition CSV', 'Full data JSON', 'Delete account', 'Permanently delete account', 'Finish clearing this device']) {
    assert.ok(settings.includes(`'${label}'`) || settings.includes(`"${label}"`), `${label} is still on Settings`);
  }
  for (const name of ['Possible missing meal reminder', 'Planned workout reminder', 'Sync needs attention reminder']) {
    assert.ok(settings.includes(`'${name}'`), `${name} switch is still on Settings`);
  }
  assert.match(settings, /ScreenSkeleton layout="train" label="Loading settings"/, 'loading state');
  assert.match(settings, /StatePanel title="Settings are unavailable"/, 'error state');
});
