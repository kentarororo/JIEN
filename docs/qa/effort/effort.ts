import { test, expect, type Locator } from '@playwright/test';
import { prepareIsolatedJienContext } from '../../../e2e/helpers';
import { appendFileSync } from 'node:fs';
const breakfast = [
  ['kaya toast', 'Kaya toast with two eggs'],
  ['kopi c', 'Kopi C'],
] as const;
const lunch = [
  ['chicken rice', 'Chicken rice, steamed chicken'],
  ['roti prata', 'Roti prata, plain'],
  ['kopi o', 'Kopi O'],
] as const;
const exercises = [
  ['Lat Pulldown', 50],
  ['Seated Cable Row', 45],
  ['Machine High Row', 40],
  ['Rope Face Pull', 20],
  ['Cable Curl', 20],
  ['Cable Crunch', 35],
] as const;
const volume = exercises.reduce((n, [, kg]) => n + kg * 30, 0) + 120;
test.use({
  viewport: { width: 390, height: 844 },
  timezoneId: 'Asia/Singapore',
  locale: 'en-SG',
  serviceWorkers: 'block',
  actionTimeout: 7000,
  launchOptions: { executablePath: '/usr/bin/chromium' },
});
test('effort', async ({ page: p, context: c }) => {
  test.setTimeout(180000);
  const variant = process.env.VARIANT!,
    modern = variant === 'rehearsal';
  const origin = 'http://127.0.0.1:' + (modern ? 4173 : 4174);
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await c.route('https://**', (r) => r.abort());
  expect(['main', 'rehearsal']).toContain(variant);
  await p.clock.setFixedTime(new Date('2026-08-31T00:00:00Z'));
  const role = (r: 'button' | 'tab' | 'radio' | 'heading' | 'textbox', name: string | RegExp) =>
    p.getByRole(r, { name, exact: true }).filter({ visible: true });
  const b = (name: string | RegExp) => role('button', name).first();
  let start = 0,
    taps = 0,
    fields = 0,
    chars = 0;
  function reset() {
    taps = fields = chars = 0;
    start = performance.now();
  }
  async function tap(l: Locator) {
    await l.click();
    taps++;
  }
  async function fill(l: Locator, s: string) {
    await l.fill(s);
    fields++;
    chars += s.length;
  }
  const rows: object[] = [];
  function record(task: string) {
    const row = {
      pair: process.env.PAIR,
      variant,
      task,
      taps,
      fields,
      chars,
      actions: taps + fields,
      ms: Math.round(performance.now() - start),
    };
    rows.push(row);
    console.log(row);
  }
  const day = async (n: number, h = 0) => {
    await p.clock.setFixedTime(new Date(Date.UTC(2026, 7, 31 + n, h)));
    await p.goto('/');
    await expect(role('heading', 'Today').first()).toBeVisible();
  };
  async function meal(items: typeof breakfast | typeof lunch) {
    await tap(role('tab', 'Food'));
    await tap(b('Add food'));
    const search = p.getByLabel('Food search', { exact: true });
    await expect(search).toBeVisible();
    if (items === lunch) {
      record('open tray');
      reset();
    }
    for (const [query, name] of items) {
      await fill(search, query);
      await tap(p.getByText(name, { exact: true }).filter({ visible: true }).first());
      await expect(search).toHaveValue('');
    }
    await tap(b('Add to day'));
    for (const [, name] of items) await expect(b(new RegExp('^Edit ' + name + ', '))).toBeVisible();
  }
  await prepareIsolatedJienContext(c, p);
  const key = 'sb-jien-e2e-auth-token';
  const value = await p.evaluate((k) => {
    const s = localStorage.getItem(k)!;
    localStorage.removeItem(k);
    return s;
  }, key);
  await p.reload();
  await p.addInitScript(
    ({ key, value, origin }) => {
      if (location.origin === origin) localStorage.setItem(key, value);
    },
    { key, value, origin },
  );
  await c.route('https://jien-e2e.supabase.co/auth/v1/authorize*', (r) =>
    r.fulfill({ status: 302, headers: { location: origin + '/' } }),
  );
  await expect(b('Continue with Google')).toBeVisible();
  reset();
  const auth = p.waitForRequest('https://jien-e2e.supabase.co/auth/v1/authorize*');
  await tap(b('Continue with Google'));
  await auth;
  const next = () => tap(b('Continue'));
  await tap(role('radio', /Change my body composition/));
  await next();
  await tap(role('radio', /Consistent/));
  await next();
  await fill(p.getByLabel('Height (cm)'), '175');
  await fill(p.getByLabel('Weight (kg)'), '72');
  await next();
  await tap(role('radio', 'Machines'));
  await next();
  if (!modern) await next();
  await tap(role('radio', /Flexible and varied/));
  await next();
  if (!modern) {
    await tap(role('radio', /Kilograms/));
    await next();
  }
  await tap(role('radio', /Keep AI context off/));
  await next();
  await tap(b('Finish setup'));
  await expect(role('heading', 'Today').first()).toBeVisible();
  record('setup');
  await meal(breakfast);
  record('first breakfast including setup');
  await day(1);
  reset();
  await tap(role('tab', 'Food'));
  await tap(b(modern ? /^Repeat Kaya toast/ : 'Copy previous meal'));
  for (const [, name] of breakfast) await expect(b(new RegExp('^Edit ' + name + ', '))).toBeVisible();
  record('latest breakfast');
  await day(1, 4);
  reset();
  await meal(lunch);
  record('hawker search through save');
  await day(1, 9);
  reset();
  const loads = role('textbox', 'Load (kg)'),
    reps = role('textbox', 'Reps');
  async function pick(i: number, name: string) {
    if (!i) await tap(b(/Log workout/));
    else {
      await tap(b('Add another exercise'));
    }
    if ([0, 1, 4, 5].includes(i)) {
      await tap(role('button', name).last());
      return;
    }
    await fill(p.getByLabel('Find exercise for exercise ' + (i + 1)), name);
    await tap(b(new RegExp('^' + name + ' .*(Choose|Selected)$')));
  }
  for (const [i, [name, kg]] of exercises.entries()) {
    await pick(i, name);
    await fill(loads.nth(-3), String(kg));
    await fill(reps.nth(-3), '11');
    await tap(b(/^Fill 2 blank loads/));
    await fill(reps.nth(-2), '10');
    await fill(reps.last(), '9');
    if (name === 'Cable Curl') {
      await tap(role('button', 'Add set').last());
      if (modern) await tap(b('Set 4 type and details'));
      await tap(role('radio', 'Drop').last());
      await fill(loads.last(), '12');
      await fill(reps.last(), '10');
      await expect(role('radio', 'Drop').last()).toBeChecked();
    }
  }
  await expect(loads).toHaveCount(19);
  await tap(b('Save completed workout'));
  if (!modern) await tap(b('Mark all as done'));
  await expect(role('heading', 'Workout').first()).toBeVisible();
  await expect(p.getByText(volume.toLocaleString('en-SG'), { exact: true }).first()).toBeVisible();
  record('pull');
  await day(2);
  reset();
  await tap(role('tab', 'Food'));
  await tap(b('Choose past food'));
  const modal = p.getByRole('dialog');
  for (const [, name] of breakfast)
    await tap(modal.getByRole('checkbox', { name: 'Select ' + name, exact: true }));
  await tap(modal.getByRole('button', { name: 'Copy selected · 2', exact: true }));
  for (const [, name] of breakfast) await expect(b(new RegExp('^Edit ' + name + ', '))).toBeVisible();
  await expect(b(/^Edit Chicken rice/)).toHaveCount(0);
  record('breakfast after lunch');
  await day(2);
  reset();
  await pick(0, 'Lat Pulldown');
  if (modern) await expect(p.getByText(/Tap ○ to log/)).toBeVisible();
  else await expect(b('Fill from latest')).toBeVisible();
  await expect(b('Mark set complete')).toBeVisible();
  record('open prior exercise');
  reset();
  if (!modern) await tap(b('Fill from latest'));
  await tap(b('Mark set complete'));
  await expect(b('Undo completed set')).toBeVisible();
  await expect(loads.first()).toHaveValue('50');
  await expect(reps.first()).toHaveValue('11');
  record('match prior set');
  expect(errors).toEqual([]);
  appendFileSync(process.env.RESULTS!, rows.map((x) => JSON.stringify(x) + '\n').join(''));
});
