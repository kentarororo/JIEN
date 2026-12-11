import type { Exercise } from '@/lib/db/types';
import { MUSCLE_GROUP_OPTIONS, muscleGroupLabel, normalizeMuscleGroupKey } from '@/lib/progression';

export const EXERCISE_EQUIPMENT_FILTERS = [
  { value: 'barbell', label: 'Barbell' },
  { value: 'dumbbell', label: 'Dumbbell' },
  { value: 'cable', label: 'Cable' },
  { value: 'machine', label: 'Machine' },
  { value: 'bodyweight', label: 'Bodyweight' },
  { value: 'kettlebell', label: 'Kettlebell' },
] as const;

export type ExerciseEquipmentFilter = typeof EXERCISE_EQUIPMENT_FILTERS[number]['value'];
export type ExerciseMuscleSection = typeof MUSCLE_GROUP_OPTIONS[number]['section'];

export function filterExerciseCatalog(
  exercises: Exercise[],
  options: {
    query?: string;
    muscleSection?: ExerciseMuscleSection | null;
    equipment?: ExerciseEquipmentFilter | null;
  } = {},
): Exercise[] {
  const terms = searchTerms(options.query ?? '');
  const filtered = exercises.filter((exercise) => {
    if (options.muscleSection && !exerciseMuscleSections(exercise).has(options.muscleSection)) return false;
    if (options.equipment && exerciseEquipmentFamily(exercise.equipment) !== options.equipment) return false;
    return true;
  });
  if (!terms.length) return filtered;
  const exact = filtered.filter((exercise) => {
    const searchText = exerciseSearchText(exercise);
    return terms.every((term) => searchText.includes(term));
  });
  if (exact.length) return rankByName(exact, terms);
  return closeExerciseMatches(filtered, terms);
}

// Issue 128: gym names that differ from the library's. "pushdown", "RDL" or "db row"
// used to find nothing, so people added a duplicate custom exercise with no muscle
// mapping. Short forms typed as a whole word are spelled out before searching...
const QUERY_SHORT_FORMS: Record<string, string> = {
  db: 'dumbbell',
  dbs: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
  rdl: 'romanian deadlift',
  rdls: 'romanian deadlift',
  ohp: 'overhead press',
  pushup: 'push up',
  pushups: 'push up',
  pressup: 'push up',
  pressups: 'push up',
  pullup: 'pull up',
  pullups: 'pull up',
  chinup: 'chin up',
  chinups: 'chin up',
  skullcrusher: 'skull crusher',
  skullcrushers: 'skull crusher',
  flye: 'fly',
  flyes: 'fly',
  flys: 'fly',
  flies: 'fly',
};

// ...and each library name also answers to its other common names. These sit in the
// search text, so a slip in the other name ("rope pushdwn") still finds it.
const NAME_ALIASES: Array<[string, string]> = [
  ['pressdown', 'pushdown'],
  ['skull crusher', 'lying triceps extension'],
  ['overhead press', 'military press'],
  ['push up', 'press up'],
  ['hanging knee raise', 'hanging leg raise'],
  ['one arm', 'single arm'],
  ['single arm', 'one arm'],
  ['pec deck', 'pec fly machine fly'],
  ['cable fly', 'cable crossover'],
  ['leg curl', 'hamstring curl'],
  ['leg extension', 'quad extension'],
  ['ab wheel', 'ab roller'],
];

function searchTerms(query: string): string[] {
  return normalizeSearch(query)
    .split(' ')
    .filter(Boolean)
    .flatMap((word) => (QUERY_SHORT_FORMS[word] ?? word).split(' '))
    // "curls", "rows", "face pulls": search by the singular, which the plural contains.
    .map((word) => word.length >= 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);
}

/**
 * Every match stays, but the ones whose own name (or other name) says what was typed come
 * first: "push up" puts Push-up above presses that only match on "push" and "upper chest".
 */
function rankByName(exercises: Exercise[], terms: string[]): Exercise[] {
  const phrase = terms.join(' ');
  return exercises
    .map((exercise, index) => {
      const nameText = normalizeSearch([exercise.name, ...nameAliases(exercise.name)].join(' '));
      const nameHits = terms.filter((term) => nameText.includes(term)).length;
      // A name that starts with what was typed beats one that only contains it:
      // Pull-up before Assisted Pull-up.
      const phraseScore = nameText.startsWith(phrase) ? 2 : nameText.includes(phrase) ? 1 : 0;
      return { exercise, index, phrase: phraseScore, nameHits };
    })
    .sort((left, right) => right.phrase - left.phrase
      || right.nameHits - left.nameHits
      || left.index - right.index)
    .map((item) => item.exercise);
}

function nameAliases(name: string): string[] {
  const normalized = normalizeSearch(name);
  return NAME_ALIASES.filter(([pattern]) => normalized.includes(pattern)).map(([, alias]) => alias);
}

// Issue 79: a one-letter slip mid-gym ("goblit", "lat pulldwon", "hak squat") used to
// show nothing, so people retyped or added a duplicate custom exercise. When nothing
// matches as typed, offer the exercises whose words are a typo away, closest first.
// Exact matches still win outright, so close matches never crowd a correct search.
function closeExerciseMatches(exercises: Exercise[], terms: string[]): Exercise[] {
  const scored: { exercise: Exercise; distance: number; index: number }[] = [];
  exercises.forEach((exercise, index) => {
    const searchText = exerciseSearchText(exercise);
    const words = searchText.split(' ');
    let distance = 0;
    for (const term of terms) {
      if (searchText.includes(term)) continue;
      const best = closestWordDistance(term, words);
      if (best == null) return;
      distance += best;
    }
    scored.push({ exercise, distance, index });
  });
  return scored
    .sort((left, right) => left.distance - right.distance || left.index - right.index)
    .map((item) => item.exercise);
}

function typoAllowance(term: string): number {
  return term.length >= 10 ? 2 : term.length >= 3 ? 1 : 0;
}

/** Smallest typo distance from the term to a word, or to the start of a word being typed. */
function closestWordDistance(term: string, words: string[]): number | null {
  const allowance = typoAllowance(term);
  if (!allowance) return null;
  let best: number | null = null;
  for (const word of words) {
    // Short terms only match words that start the same way, so "row" can't become "pec".
    if (term.length < 4 && word[0] !== term[0]) continue;
    const candidates = new Set([word, word.slice(0, term.length), word.slice(0, term.length + 1)]);
    for (const candidate of candidates) {
      if (candidate.length < 3) continue;
      const distance = typoDistance(term, candidate, allowance);
      if (distance != null && (best == null || distance < best)) best = distance;
    }
  }
  return best;
}

/**
 * Edits needed to turn one word into the other, counting a swapped pair of
 * neighbouring letters ("sqaut") as one slip. Null when it's more than the allowance.
 */
function typoDistance(left: string, right: string, maximum: number): number | null {
  if (Math.abs(left.length - right.length) > maximum) return null;
  const rows: number[][] = [Array.from({ length: right.length + 1 }, (_, index) => index)];
  for (let i = 1; i <= left.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      let value = Math.min(rows[i - 1]![j]! + 1, row[j - 1]! + 1, rows[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        value = Math.min(value, rows[i - 2]![j - 2]! + 1);
      }
      row.push(value);
    }
    rows.push(row);
  }
  const distance = rows[left.length]![right.length]!;
  return distance <= maximum ? distance : null;
}

export function exerciseEquipmentFamily(value: string | null | undefined): ExerciseEquipmentFilter | 'other' {
  if (!value) return 'bodyweight';
  if (value === 'smith_machine' || value === 'machine') return 'machine';
  if (EXERCISE_EQUIPMENT_FILTERS.some((option) => option.value === value)) {
    return value as ExerciseEquipmentFilter;
  }
  return 'other';
}

export function exerciseEquipmentLabel(value: string | null | undefined): string {
  const family = exerciseEquipmentFamily(value);
  if (value === 'smith_machine') return 'Smith machine';
  return EXERCISE_EQUIPMENT_FILTERS.find((option) => option.value === family)?.label ?? 'Other';
}

function exerciseSearchText(exercise: Exercise): string {
  const muscleGroups = [exercise.primaryMuscleGroup, ...exercise.secondaryMuscleGroups];
  const muscleTerms = muscleGroups.flatMap((group) => {
    const normalized = normalizeMuscleGroupKey(group);
    const option = MUSCLE_GROUP_OPTIONS.find((item) => item.value === normalized);
    return [normalized, muscleGroupLabel(normalized), option?.section ?? ''];
  });
  return normalizeSearch([
    exercise.name,
    ...nameAliases(exercise.name),
    exercise.movementPattern,
    exercise.equipment ?? 'bodyweight',
    exerciseEquipmentLabel(exercise.equipment),
    ...muscleTerms,
  ].join(' '));
}

function exerciseMuscleSections(exercise: Exercise): Set<ExerciseMuscleSection> {
  const sections = [exercise.primaryMuscleGroup, ...exercise.secondaryMuscleGroups]
    .map((group) => MUSCLE_GROUP_OPTIONS.find((option) => option.value === normalizeMuscleGroupKey(group))?.section)
    .filter((section): section is ExerciseMuscleSection => Boolean(section));
  return new Set(sections);
}

function normalizeSearch(value: string): string {
  return value.toLocaleLowerCase().replaceAll(/[^a-z0-9]+/g, ' ').trim();
}
