import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function readWebPreference(): boolean {
  if (Platform.OS !== 'web' || typeof globalThis.matchMedia !== 'function') return false;
  return globalThis.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/**
 * Whether the system asks for reduced motion. On the web the answer is known
 * on first render, so nothing animates before the preference is read.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(readWebPreference);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => { if (active) setReduced(value); })
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => setReduced(value));
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}
