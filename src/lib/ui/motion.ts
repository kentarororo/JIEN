// Pure motion rules shared by skeletons, animated numbers and screen
// transitions. Kept free of React so they can be unit tested in Node.

export const motionDurations = {
  /** Pressed feedback must land well inside 100 ms. */
  press: 80,
  /** Revealing a screen the user returns to. */
  reveal: 180,
  /** Pushing a new screen or presenting a sheet. */
  push: 240,
  /** Big numbers settling on their new value. Must stay under 300 ms. */
  number: 260,
  /** One full skeleton shimmer cycle. */
  skeleton: 900,
} as const;

/**
 * Whether a big number should animate to its new value. It only animates a
 * real change between two finite values, never on first render, and never
 * when the system asks for reduced motion.
 */
export function shouldAnimateNumber(from: number | null, to: number, reduceMotion: boolean): boolean {
  if (reduceMotion) return false;
  if (from == null || !Number.isFinite(from) || !Number.isFinite(to)) return false;
  return Math.round(from) !== Math.round(to);
}

export type ScreenEntrance = 'none' | 'push' | 'present' | 'reveal';

/**
 * How a stack screen enters when it gains focus on the web, where the stack
 * has no native transition of its own.
 * - First focus of a pushed screen slides in from the trailing edge.
 * - First focus of a modal screen rises from below.
 * - Focus regained after a pushed screen closes slides back from the leading
 *   edge; after a sheet closes the screen underneath stays still, as on iOS.
 * - The first screen of the app, and reduced motion, never animate.
 */
export function screenEntrance({
  firstFocus,
  canGoBack,
  presentation,
  closedPresentation,
  reduceMotion,
}: {
  firstFocus: boolean;
  canGoBack: boolean;
  presentation: 'card' | 'modal';
  closedPresentation: 'card' | 'modal' | null;
  reduceMotion: boolean;
}): ScreenEntrance {
  if (reduceMotion) return 'none';
  if (firstFocus) {
    if (!canGoBack) return 'none';
    return presentation === 'modal' ? 'present' : 'push';
  }
  return closedPresentation === 'card' ? 'reveal' : 'none';
}

/** Start offsets, in points, for each entrance. */
export function entranceOffset(entrance: ScreenEntrance): { x: number; y: number; opacity: number } {
  switch (entrance) {
    case 'push': return { x: 48, y: 0, opacity: 0.6 };
    case 'present': return { x: 0, y: 32, opacity: 0.6 };
    case 'reveal': return { x: -24, y: 0, opacity: 0.85 };
    default: return { x: 0, y: 0, opacity: 1 };
  }
}

export function entranceDuration(entrance: ScreenEntrance): number {
  if (entrance === 'reveal') return motionDurations.reveal;
  if (entrance === 'none') return 0;
  return motionDurations.push;
}
