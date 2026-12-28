import assert from 'node:assert/strict';
import test from 'node:test';

import { createFoodSearchGate, foodSearchStatusFor } from './food-search-request.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

/** The same shape as Add food's search: await the lookup, then apply only if still current. */
async function search(
  gate: ReturnType<typeof createFoodSearchGate>,
  lookup: Promise<string[]>,
  shown: { results: string[] },
) {
  const ticket = gate.begin();
  const items = await lookup;
  if (gate.isCurrent(ticket)) shown.results = items;
}

test('a slow lookup for an earlier query does not replace the newer query\'s results (#220)', async () => {
  const gate = createFoodSearchGate();
  const shown = { results: [] as string[] };
  const fishBall = deferred<string[]>();
  const prata = deferred<string[]>();

  const first = search(gate, fishBall.promise, shown);
  gate.invalidate(); // the box was cleared and retyped
  const second = search(gate, prata.promise, shown);

  prata.resolve(['Roti prata, plain']);
  await second;
  fishBall.resolve(['Fish ball', 'Fiskeboller']);
  await first;

  assert.deepEqual(shown.results, ['Roti prata, plain']);
});

test('a lookup still applies when nothing changed while it ran', async () => {
  const gate = createFoodSearchGate();
  const shown = { results: [] as string[] };
  const lookup = deferred<string[]>();
  const pending = search(gate, lookup.promise, shown);
  lookup.resolve(['Roti prata, plain']);
  await pending;
  assert.deepEqual(shown.results, ['Roti prata, plain']);
});

test('editing the query after a lookup starts drops that lookup, even with no new search', async () => {
  const gate = createFoodSearchGate();
  const shown = { results: ['Recent: Kopi C'] };
  const lookup = deferred<string[]>();
  const pending = search(gate, lookup.promise, shown);
  gate.invalidate();
  lookup.resolve(['Fish ball']);
  await pending;
  assert.deepEqual(shown.results, ['Recent: Kopi C']);
});

test('pressing search twice for the same query keeps only the second answer', async () => {
  const gate = createFoodSearchGate();
  const first = gate.begin();
  const second = gate.begin();
  assert.equal(gate.isCurrent(first), false);
  assert.equal(gate.isCurrent(second), true);
});

test('the match count shows only while its own query is in the box', () => {
  const status = { query: 'fish ball', message: 'Found 4 matches. Your history and saved foods are ranked first.' };
  assert.equal(foodSearchStatusFor(status, 'fish ball'), status.message);
  assert.equal(foodSearchStatusFor(status, '  Fish  Ball '), status.message);
  assert.equal(foodSearchStatusFor(status, 'plain prata'), null);
  assert.equal(foodSearchStatusFor(status, ''), null);
  assert.equal(foodSearchStatusFor(null, 'fish ball'), null);
});
