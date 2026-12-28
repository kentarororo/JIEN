import { test, expect, type Locator } from '@playwright/test';
import {
  prepareIsolatedJienContext,
  completeOnboarding,
  expectNoHorizontalOverflow,
} from '../../../e2e/helpers';
import { appendFileSync } from 'node:fs';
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
  viewport: { width: Number(process.env.WIDTH), height: 844 },
  timezoneId: 'Asia/Singapore',
  locale: 'en-SG',
  serviceWorkers: 'block',
  actionTimeout: 7000,
  launchOptions: { executablePath: '/usr/bin/chromium' },
});
test('effort', async ({ page: p, context: c }) => {
  test.setTimeout(180000);
  const variant = process.env.VARIANT!,
    candidate = variant === 'candidate';

  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await c.route('https://**', (r) => r.abort());
  expect(['base', 'candidate']).toContain(variant);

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
      width: process.env.WIDTH,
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
  await prepareIsolatedJienContext(c, p);
  await completeOnboarding(p);
  await day(1, 9);
  await c.setOffline(true);
  reset();
  const loads = role('textbox', /^(Load \(kg\)|Set \d+ load in kg)$/),
    reps = role('textbox', /^(Reps|Set \d+ reps)$/);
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
      if (candidate) await tap(role('button', 'Add drop set').last());
      else {
        await tap(role('button', 'Add set').last());
        await tap(b('Set 4 type and details'));
        await tap(role('radio', 'Drop').last());
      }
      await fill(loads.last(), '12');
      await fill(reps.last(), '10');
      await expect(b('Set 4 type and details')).toHaveText('D');
    }
  }
  await expect(loads).toHaveCount(19);
  await tap(b(candidate ? 'Finish workout' : 'Save completed workout'));

  await expect(role('heading', 'Workout').first()).toBeVisible();
  await expect(p.getByText(volume.toLocaleString('en-SG'), { exact: true }).first()).toBeVisible();
  await expect(p.getByText('19', {exact:true}).first()).toBeVisible();
  record('pull');
  if (candidate && process.env.SAFETY) {
    await p.screenshot({ path: 'docs/qa/entry/' + process.env.WIDTH + '-summary.png' });
  }
  await c.setOffline(false);
  await day(2);
  await p.evaluate(() => {
    const marks: [string, number][] = [];
    Object.assign(window, { entryMarks: marks });
    const mark = performance.mark.bind(performance);
    performance.mark = (name, options) => {
      if (['choices', 'tap', 'select', 'read', 'readEnd', 'usable'].includes(name))
        marks.push([name, Math.round(performance.now())]);
      return mark(name, options);
    };
    document.addEventListener('click', () => performance.mark('tap'), true);
    const observer = new MutationObserver(() => {
      if (
        !marks.some(([key]) => key === 'choices') &&
        document.querySelector('[aria-label="Find exercise for exercise 1"]')
      )
        performance.mark('choices');
      if (
        document.body.textContent?.includes('Tap ○ to log') &&
        Array.from(document.querySelectorAll('input')).some((i) => i.value === '50')
      ) {
        performance.mark('usable');
        observer.disconnect();
      }
    });
    observer.observe(document.body, { subtree: true, childList: true });
  });
  await c.setOffline(true);
  reset();
  await tap(b(/Log workout/));
  await b('Lat Pulldown').waitFor();
  record('route');
  await tap(b('Lat Pulldown'));
  await p.getByText(/Tap ○ to log/).waitFor();
  await expect(loads.first()).toHaveValue('50');
  await expect(reps.first()).toHaveValue('11');
  record('open');
  await tap(b('Mark set complete'));
  await expect(b('Undo completed set')).toBeVisible();
  record('confirmed');
  const marks = await p.evaluate(() => Reflect.get(window, 'entryMarks'));
  rows.push({ pair: process.env.PAIR, variant, width: process.env.WIDTH, marks });
  console.log(marks);
  if (candidate && process.env.SAFETY) {
    const capture = async (stage: string) => {
      await expectNoHorizontalOverflow(p);
      await p.screenshot({ path: 'docs/qa/entry/' + process.env.WIDTH + '-' + stage + '.png' });
    };
    await expect(p.getByText(/^Rest 1:30/)).toBeVisible();
    await capture('repeat');
    await tap(b('Add drop set'));
    await expect(loads.last()).toHaveValue('');
    await expect(reps.last()).toHaveValue('');
    await expect(role('button', 'Undo completed set')).toHaveCount(1);
    await fill(loads.last(), '32');
    await tap(b('Finish workout'));
    await expect(b('Save only completed sets')).toBeVisible();
    await fill(reps.last(), '9');
    await expect(b('Save only completed sets')).toHaveCount(0);
    await tap(b('Set 4 type and details'));
    await expect(role('radio', 'Drop')).toBeChecked();
    await tap(role('radio', 'Working'));
    await tap(role('radio', 'Drop'));
    await tap(b('Set 4 type and details'));
    await b('Add drop set').scrollIntoViewIfNeeded();
    await capture('drop');
    await c.setOffline(false);
    await p.reload();
    await expect(p.getByText('Unfinished workout restored')).toBeVisible();
    await c.setOffline(true);
    await expect(loads.last()).toHaveValue('32');
    await expect(reps.last()).toHaveValue('9');
    await expect(role('button', 'Undo completed set')).toHaveCount(1);
    await expect(b('Set 4 type and details')).toHaveText('D');
    await expect(p.getByText(/^Rest 1:30/)).toBeVisible();
    await tap(b('Change exercise'));
    await tap(b('Cable Curl'));
    await tap(b('Keep exercise'));
    await expect(loads.first()).toHaveValue('50');
    await tap(b('Add another exercise'));
    for (const name of ['Lat Pulldown', 'Cable Curl', 'Seated Cable Row']) {
      if (name !== 'Lat Pulldown') await tap(role('button', 'Change exercise').last());
      await tap(role('button', name).last());
    }
    await expect(loads.last()).toHaveValue('45');
    await expect(reps.last()).toHaveValue('9');
    await tap(b('Finish workout'));
    await expect(p.getByText('838', { exact: true }).first()).toBeVisible();
  }
  expect(errors).toEqual([]);
  appendFileSync(process.env.RESULTS!, rows.map((x) => JSON.stringify(x) + '\n').join(''));
});
