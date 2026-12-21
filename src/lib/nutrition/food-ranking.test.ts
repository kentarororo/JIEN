import assert from 'node:assert/strict';
import test from 'node:test';

import { SINGAPORE_FOOD_ESTIMATES } from '../../data/singapore-food-estimates.ts';
import { rankFoodCandidates, type FoodRankingCandidate } from './food-ranking.ts';

const candidates = [
  { id: 'provider', name: 'Char Kway Teow', brand: 'Provider', source: 'open_food_facts' },
  { id: 'history', name: 'Char Koay Teow', brand: null, source: 'custom', isFromHistory: true,
    usageCount: 6, timeOfDayUsageCount: 4, lastUsedAt: '2026-10-20T12:00:00.000Z' },
  { id: 'saved', name: 'Chicken rice', brand: null, source: 'custom', usageCount: 2,
    lastUsedAt: '2026-10-19T12:00:00.000Z' },
  { id: 'starter', name: 'Chicken breast', brand: null, source: 'starter' },
];

test('ranks personal history above provider matches and learns the current time of day', () => {
  assert.deepEqual(
    rankFoodCandidates(candidates, 'char kway teow', 8, new Date('2026-10-22T12:00:00.000Z')).map((food) => food.id),
    ['history', 'provider'],
  );
  assert.equal(rankFoodCandidates(candidates, '', 1, new Date('2026-10-22T12:00:00.000Z'))[0]?.id, 'history');
});

test('matches local abbreviations and ordinary typos without sending a network query', () => {
  assert.deepEqual(rankFoodCandidates(candidates, 'ckt').map((food) => food.id), ['history', 'provider']);
  assert.deepEqual(rankFoodCandidates(candidates, 'chiken rice').map((food) => food.id), ['saved']);
});

const food = (id: string, name: string, extra: Partial<FoodRankingCandidate> = {}): FoodRankingCandidate => ({
  id, name, brand: null, source: 'usda', ...extra,
});
const names = (results: FoodRankingCandidate[]) => results.map((item) => item.name);

test('a one-word staple search puts the plain staple first (#98)', () => {
  const ranked = rankFoodCandidates([
    food('1', 'Rice noodles, cooked'),
    food('2', 'Brown rice, cooked', { source: 'starter' }),
    food('3', 'Chicken curry with rice'),
    food('4', 'White rice, cooked', { source: 'starter' }),
    food('5', 'Chicken rice', { source: 'sg_estimate' }),
  ], 'rice');
  assert.equal(ranked[0]!.name, 'White rice, cooked');
  assert.ok(names(ranked).indexOf('Chicken curry with rice') > names(ranked).indexOf('Rice noodles, cooked'));
});

test('short searches match word starts, not the middle of a word (#137)', () => {
  const ranked = rankFoodCandidates([
    food('1', 'Steamed chicken rice', { isFromHistory: true }),
    food('2', 'Chinese tea', { source: 'sg_estimate' }),
  ], 'tea');
  assert.deepEqual(names(ranked), ['Chinese tea']);
});

test('a dish ordered without an ingredient does not match that ingredient (#137)', () => {
  const ranked = rankFoodCandidates([
    food('1', 'Mee siam, no egg', { isFromHistory: true }),
    food('2', 'Egg, hard-boiled', { source: 'starter' }),
  ], 'egg');
  assert.deepEqual(names(ranked), ['Egg, hard-boiled']);
});

test('order words after the dish name still find your saved dish (#136)', () => {
  const saved = [food('1', 'Mee rebus', { source: 'custom' }), food('2', 'Mee siam', { source: 'custom' })];
  for (const query of ['mee rebus no egg', 'mee rebus extra taukwa', 'mee rebus kosong', 'mee rebus less gravy', 'mee rebus with satay sauce']) {
    assert.equal(rankFoodCandidates(saved, query)[0]?.name, 'Mee rebus', query);
  }
});

test('UK and Singapore spellings find the same food (#84)', () => {
  assert.deepEqual(names(rankFoodCandidates([food('1', 'Greek yogurt, plain nonfat', { source: 'starter' })], 'greek yoghurt')), ['Greek yogurt, plain nonfat']);
});

test('one-letter typos and swapped letters still find the food (#70, #110)', () => {
  assert.deepEqual(names(rankFoodCandidates([food('1', 'Whey protein shake', { source: 'custom' })], 'whey protien')), ['Whey protein shake']);
  assert.deepEqual(names(rankFoodCandidates([food('1', 'Rolled oats, dry', { source: 'starter' })], 'oatmel')), ['Rolled oats, dry']);
  assert.deepEqual(names(rankFoodCandidates([food('1', 'Rolled oats, dry', { source: 'starter' })], 'oatmeal')), ['Rolled oats, dry']);
});

// #121 AC3: local names and sugar variants against the real bundled SG estimates.
const sgCatalog: FoodRankingCandidate[] = SINGAPORE_FOOD_ESTIMATES.map((item, index) => ({
  id: `sg-${index}`, name: item.name, brand: null, source: 'sg_estimate',
}));
const sgTop = (query: string, limit = 3) => names(rankFoodCandidates(sgCatalog, query, limit));

test('SG local-name aliases find a bundled SG estimate (#121)', () => {
  const queries = [
    'fried carrot cake', 'chai tow kway', 'chye tow kueh', 'chwee kway', 'chwee kuey', 'bee hon',
    'economy bee hoon', 'prawn mee', 'hae mee', 'bak chor mee', 'fishball noodles', 'soya bean milk',
    'soya milk', 'tau huey', 'dou hua', 'kaya toast', 'bandung drink', 'ckt', 'mee pok tah',
  ];
  for (const query of queries) assert.ok(sgTop(query).length > 0, `no SG result for "${query}"`);
  assert.equal(sgTop('prawn mee', 1)[0], 'Prawn noodles, dry');
  assert.equal(sgTop('chai tow kway', 1)[0], 'Carrot cake, black');
});

test('kopi and teh sugar variants rank their exact variant first (#121)', () => {
  assert.equal(sgTop('kopi o kosong', 1)[0], 'Kopi O kosong');
  assert.equal(sgTop('teh c siew dai', 1)[0], 'Teh C siew dai');
  assert.equal(sgTop('kopi si kosong', 1)[0], 'Kopi C kosong');
  assert.equal(sgTop('teh si siew dai', 1)[0], 'Teh C siew dai');
});

test('spaced fishball, meepok and prata telur find the bundled dish (#121, PR #246)', () => {
  for (const query of ['fish ball', 'fish ball noodle', 'fish ball noodles', 'Fish-Ball Noodles!', 'fishball noodle']) {
    assert.deepEqual(sgTop(query, 2), ['Fishball noodles, dry', 'Fishball noodles, soup'], `"${query}" should find Fishball noodles first`);
  }
  assert.deepEqual(sgTop('meepok', 2), ['Mee pok, dry', 'Mee pok, soup']);
  assert.equal(sgTop('prata telur', 1)[0], 'Roti prata, egg');
  const egg = sgCatalog.find((food) => food.name === 'Roti prata, egg');
  assert.equal(rankFoodCandidates(sgCatalog, 'prata telur', 1)[0], egg, 'the alias returns the cached row itself, nutrition untouched');
  assert.ok(!sgTop('fishball mee pok', 10).some((name) => name.startsWith('Mee pok')), 'fishball mee pok must not silently pick the pork Mee pok recipe');
});

test('reported SG name variants find the bundled dish first (#121, PR #243)', () => {
  for (const query of ['chwee keuh', 'chui kueh', 'water rice cake']) {
    assert.equal(sgTop(query, 1)[0], 'Chwee kueh', `"${query}" should find Chwee kueh first`);
  }
  for (const query of ['hakka thunder tea rice', 'thunder tee rice']) {
    assert.equal(sgTop(query, 1)[0], 'Thunder tea rice (lei cha fan)', `"${query}" should find Thunder tea rice first`);
  }
  assert.deepEqual(new Set(sgTop('mixed veg rice', 3)), new Set([
    'Economy rice, chicken and vegetables', 'Economy rice, fish and vegetables', 'Economy rice, tofu and vegetables',
  ]));
  assert.ok(!sgTop('tee', 10).includes('Thunder tea rice (lei cha fan)'), 'a bare "tee" must not match Thunder tea rice');
});
