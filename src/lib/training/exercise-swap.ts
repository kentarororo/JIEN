// Guards an exercise block that already has sets against a stray tap on another
// exercise (issue 143). Pure so the workout logger and its tests share one rule.

export type SwapRow = { load: string; reps: string; rpe: string; completed: boolean };

/** A row counts once anything is typed into it or it has been ticked. */
export function loggedSetCount(rows: readonly SwapRow[]): number {
  return rows.filter((row) => row.completed || Boolean(row.load.trim() || row.reps.trim() || row.rpe.trim())).length;
}

/**
 * Whether the exercise choices show for a block. A planned or template block keeps
 * them behind Change exercise; a free block shows them until the first set is
 * logged, then folds them away the same way.
 */
export function showExerciseChoices(input: { guided: boolean; loggedSets: number; open: boolean }): boolean {
  if (input.open) return true;
  if (input.guided) return false;
  return input.loggedSets === 0;
}

/** The line shown with Undo after logged sets follow a new exercise; null when nothing moved. */
export function exerciseSwapNotice(input: { loggedSets: number; fromId: string; toId: string; toName: string }): string | null {
  if (input.loggedSets === 0 || input.fromId === input.toId) return null;
  return `${input.loggedSets} ${input.loggedSets === 1 ? 'set' : 'sets'} moved to ${input.toName}.`;
}
