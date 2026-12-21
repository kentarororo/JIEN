export type FoodRankingCandidate = {
  id: string;
  name: string;
  brand: string | null;
  source: string;
  isFromHistory?: boolean;
  usageCount?: number;
  timeOfDayUsageCount?: number;
  lastUsedAt?: string | null;
};

const LOCAL_SEARCH_ALIASES: Record<string, string[]> = {
  ckt: ['char kway teow', 'char koay teow'],
  'fried carrot cake': ['carrot cake'],
  'chai tow kway': ['carrot cake'],
  'chye tow kueh': ['carrot cake'],
  'chwee kway': ['chwee kueh'],
  'chwee kuey': ['chwee kueh'],
  'chwee keuh': ['chwee kueh'],
  'chui kueh': ['chwee kueh'],
  'water rice cake': ['chwee kueh'],
  'hakka thunder tea rice': ['thunder tea rice'],
  'thunder tee rice': ['thunder tea rice'],
  'bee hon': ['bee hoon'],
  'economic bee hoon': ['fried bee hoon'],
  'economy bee hoon': ['fried bee hoon'],
  'prawn mee': ['prawn noodles'],
  'hae mee': ['prawn noodles'],
  'mee pok tah': ['bak chor mee dry', 'fishball noodles dry'],
  'bak chor mee': ['minced pork noodles'],
  'fishball noodles': ['fish ball noodles'],
  'fish ball': ['fishball'],
  'fish ball noodle': ['fishball noodles'],
  'fish ball noodles': ['fishball noodles'],
  meepok: ['mee pok'],
  'prata telur': ['roti prata egg'],
  'soya bean milk': ['soy milk'],
  'soya milk': ['soy milk'],
  'soy bean milk': ['soy milk'],
  'tau huey': ['tau huay'],
  'dou hua': ['tau huay'],
  'teh tarik kurang manis': ['teh siew dai'],
  'kopi si kosong': ['kopi c kosong'],
  'teh si siew dai': ['teh c siew dai'],
  'kaya toast': ['kaya butter toast'],
  'chendol': ['cendol'],
  'bandung drink': ['bandung rose milk'],

  'char kway teow': ['ckt', 'char koay teow'],
  'char koay teow': ['ckt', 'char kway teow'],
  'cai png': ['cai fan', 'economy rice', 'mixed rice'],
  'cai fan': ['cai png', 'economy rice', 'mixed rice'],
  'economy rice': ['cai png', 'cai fan', 'mixed rice'],
  'mixed veg rice': ['economy rice'],
};

export function normalizeFoodSearch(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function rankFoodCandidates<T extends FoodRankingCandidate>(
  candidates: T[],
  query: string,
  limit = 8,
  now = new Date(),
): T[] {
  const normalizedQuery = normalizeFoodSearch(query);
  return candidates
    .map((candidate) => ({ candidate, score: foodCandidateScore(candidate, normalizedQuery, now) }))
    .filter((ranked) => !normalizedQuery || ranked.score > 0)
    .sort((a, b) => personalFoodPriority(b.candidate) - personalFoodPriority(a.candidate)
      || (b.score + regionalFoodPriority(b.candidate, normalizedQuery)) - (a.score + regionalFoodPriority(a.candidate, normalizedQuery))
      || (b.candidate.lastUsedAt ?? '').localeCompare(a.candidate.lastUsedAt ?? '')
      || a.candidate.name.localeCompare(b.candidate.name))
    .slice(0, Math.max(0, limit))
    .map(({ candidate }) => candidate);
}

function personalFoodPriority(candidate: FoodRankingCandidate): number {
  return candidate.isFromHistory || candidate.source === 'custom' ? 1 : 0;
}

/**
 * JIEN's own foods (Singapore estimates and the starter set) rank above generic provider
 * rows for the same search. Between the two, a Singapore estimate only wins a close call:
 * a starter food whose own name fits the search ("egg" → Whole egg) stays above a dish that
 * merely starts with the word. With no search (Quick add's recent list), the person's own
 * use decides, then the starter staples, so new Singapore dishes never crowd out what they eat.
 */
const JIEN_FOOD_BOOST = 270;
const REGIONAL_TIE_BREAK = 30;

function regionalFoodPriority(candidate: FoodRankingCandidate, query: string): number {
  // With no search and no use yet, the starter staples come before the SG dishes.
  if (!query) return candidate.source === 'starter' ? 1 : 0;
  if (candidate.source === 'sg_estimate') return JIEN_FOOD_BOOST + REGIONAL_TIE_BREAK;
  if (candidate.source === 'starter') return JIEN_FOOD_BOOST;
  return 0;
}

// Food search (issues 70, 84, 98, 110, 136, 137): match at word starts, forgive one
// typo per word, treat UK and US spellings alike, ignore order words ("no egg",
// "less gravy"), and put the plain staple first for a one-word search.
const SPELLINGS: Record<string, string> = {
  yoghurt: 'yogurt', yoghurts: 'yogurt', yogurts: 'yogurt',
  flavour: 'flavor', flavoured: 'flavored', flavours: 'flavor',
  colour: 'color', fibre: 'fiber', wholemeal: 'wholewheat',
  oatmeal: 'oats', oat: 'oats', porridge_oats: 'oats',
  chilli: 'chili', chillies: 'chili', tomatoes: 'tomato', potatoes: 'potato',
  eggs: 'egg', noodle: 'noodles', biscuits: 'biscuit', prawns: 'prawn',
};
// Words people add to say how they ordered. They narrow the dish but don't name it.
const ORDER_WORDS = new Set(['no', 'less', 'extra', 'more', 'with', 'without', 'add', 'kosong']);
const NEGATIONS = new Set(['no', 'without']);
// The plain food most people mean by a one-word search.
const STAPLES: Record<string, string> = { rice: 'white rice', egg: 'whole egg', chicken: 'chicken breast' };

function canonicalWords(value: string): string[] {
  return normalizeFoodSearch(value).split(' ').filter(Boolean).map((word) => SPELLINGS[word] ?? word);
}

/** Words a food really contains: "Mee siam, no egg" doesn't contain egg. */
function containedWords(words: string[]): string[] {
  return words.filter((word, index) => !NEGATIONS.has(word) && !NEGATIONS.has(words[index - 1] ?? ''));
}

function coreQueryWords(words: string[]): string[] {
  if (words[0] === 'kopi' || words[0] === 'teh') return words;
  const firstOrderWord = words.findIndex((word) => ORDER_WORDS.has(word));
  const core = firstOrderWord > 0 ? words.slice(0, firstOrderWord) : words.filter((word) => !ORDER_WORDS.has(word));
  return core.length ? core : words;
}

function typoAllowance(term: string): number {
  return term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0;
}

type TermMatch = 'exact' | 'prefix' | 'fuzzy' | null;

function matchTerm(term: string, words: string[]): TermMatch {
  if (words.includes(term)) return 'exact';
  if (term.length >= 2 && words.some((word) => word.startsWith(term))) return 'prefix';
  const allowance = typoAllowance(term);
  if (allowance === 0) return null;
  if (words.some((word) => editDistanceWithin(word, term, allowance))) return 'fuzzy';
  // A typo of a word with a known spelling or synonym ("oatmel" for oatmeal → oats).
  for (const [variant, canonical] of Object.entries(SPELLINGS)) {
    if (words.includes(canonical) && editDistanceWithin(variant, term, allowance)) return 'fuzzy';
  }
  return null;
}

function foodCandidateScore(candidate: FoodRankingCandidate, query: string, now: Date): number {
  const historyBoost = candidate.isFromHistory ? 180 : candidate.source === 'custom' ? 100 : 0;
  const frequencyBoost = Math.min(candidate.usageCount ?? 0, 30) * 8;
  const timeBoost = Math.min(candidate.timeOfDayUsageCount ?? 0, 20) * 18;
  const recencyBoost = recencyScore(candidate.lastUsedAt, now);
  if (!query) return historyBoost + frequencyBoost + timeBoost + recencyBoost;

  const nameWords = canonicalWords(candidate.name);
  const brandWords = canonicalWords(candidate.brand ?? '');
  const fullName = nameWords.join(' ');
  const fullText = [...nameWords, ...brandWords].join(' ');
  const contained = containedWords([...nameWords, ...brandWords]);
  const containedText = contained.join(' ');
  const queryWords = canonicalWords(query);
  const core = coreQueryWords(queryWords);
  const phrases = new Set([queryWords.join(' '), core.join(' '), ...(LOCAL_SEARCH_ALIASES[query] ?? []).map((alias) => canonicalWords(alias).join(' '))]);

  let match = 0;
  for (const phrase of phrases) {
    if (!phrase) continue;
    if (fullName === phrase || fullText === phrase) match = Math.max(match, 1_000);
    else if (containedText.startsWith(phrase)) match = Math.max(match, 820);
    else if (` ${containedText}`.includes(` ${phrase}`)) match = Math.max(match, 700);
  }
  if (acronym(fullText) === query.replace(/\s/g, '') && query.length >= 2) match = Math.max(match, 720);
  if (!match) {
    const termMatches = core.map((term) => matchTerm(term, contained));
    if (termMatches.every(Boolean)) match = termMatches.includes('fuzzy') ? 430 : 560;
  }
  if (!match) return 0;

  if (core.length === 1) {
    const term = core[0]!;
    const headWords = containedWords(canonicalWords(candidate.name.split(',')[0] ?? ''));
    const withIndex = headWords.indexOf('with');
    const beforeWith = withIndex >= 0 ? headWords.slice(0, withIndex) : headWords;
    if (beforeWith.at(-1) === term) match += 200;
    else if (withIndex >= 0 && headWords.slice(withIndex + 1).includes(term) && !beforeWith.includes(term)) match -= 100;
    const staple = STAPLES[term];
    if (staple && headWords.join(' ') === staple) match += 400;
  }
  return match + historyBoost + frequencyBoost + timeBoost + recencyBoost;
}

function acronym(value: string): string {
  return value.split(' ').filter(Boolean).map((word) => word[0]).join('');
}

function editDistanceWithin(left: string, right: string, maximum: number): boolean {
  if (Math.abs(left.length - right.length) > maximum) return false;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    const current = [leftIndex];
    let rowMinimum = current[0]!;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1]! + (left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1);
      const value = Math.min(previous[rightIndex]! + 1, current[rightIndex - 1]! + 1, substitution);
      current.push(value);
      rowMinimum = Math.min(rowMinimum, value);
    }
    if (rowMinimum > maximum) return false;
    previous = current;
  }
  return previous[right.length]! <= maximum;
}

function recencyScore(value: string | null | undefined, now: Date): number {
  if (!value) return 0;
  const usedAt = new Date(value).getTime();
  if (!Number.isFinite(usedAt)) return 0;
  const ageDays = Math.max(0, (now.getTime() - usedAt) / 86_400_000);
  return Math.max(0, 90 - Math.floor(ageDays));
}
