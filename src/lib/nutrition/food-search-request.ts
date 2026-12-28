/**
 * Keeps Add food's search results tied to the query on screen.
 *
 * An online food lookup can take seconds on a slow connection. If someone clears the box
 * and searches for something else before it answers, the old answer must not replace the
 * new list (#220). Every search takes a ticket; typing, adding a food or starting a newer
 * search makes older tickets stale, and a stale search drops its results.
 */
export type FoodSearchGate = {
  /** Starts a search and returns its ticket. Any earlier ticket becomes stale. */
  begin: () => number;
  /** Makes every ticket handed out so far stale, for example when the query changes. */
  invalidate: () => void;
  /** True while this ticket belongs to the newest search and nothing has changed since. */
  isCurrent: (ticket: number) => boolean;
};

export function createFoodSearchGate(): FoodSearchGate {
  let latest = 0;
  return {
    begin: () => {
      latest += 1;
      return latest;
    },
    invalidate: () => {
      latest += 1;
    },
    isCurrent: (ticket) => ticket === latest,
  };
}

/** A search's summary line ("Found 4 matches…"), remembered with the query it describes. */
export type FoodSearchStatus = { query: string; message: string };

/** The summary to show for the query currently in the box, or null once the query has moved on. */
export function foodSearchStatusFor(status: FoodSearchStatus | null, query: string): string | null {
  if (!status) return null;
  return normaliseFoodSearchQuery(status.query) === normaliseFoodSearchQuery(query) ? status.message : null;
}

function normaliseFoodSearchQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}
