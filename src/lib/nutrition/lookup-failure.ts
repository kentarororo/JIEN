/**
 * Plain copy for failed online food lookups (barcode and database search).
 *
 * Browsers report a dropped connection as a bare TypeError ("Failed to fetch" on
 * Chromium, "Load failed" on WebKit, "NetworkError…" on Firefox, "Network request
 * failed" in React Native). Shown raw, that reads like "this food does not exist",
 * so a user re-types a product that a lookup a minute later would have found.
 */

export type FoodLookupFailure = {
  /** True when the lookup failed because there was no connection. */
  offline: boolean;
  message: string;
};

const CONNECTION_ERROR_PATTERNS = [
  /failed to fetch/i,
  /load failed/i,
  /networkerror/i,
  /network request failed/i,
  /network error/i,
  /internet connection appears to be offline/i,
  /err_internet_disconnected/i,
];

/**
 * `online` is the device's own reading (navigator.onLine on web), or null when unknown.
 * Input errors (an invalid barcode, say) stay input errors even while offline.
 */
export function isConnectionFailure(cause: unknown, online: boolean | null): boolean {
  const message = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '';
  if (CONNECTION_ERROR_PATTERNS.some((pattern) => pattern.test(message))) return true;
  if (online !== false) return false;
  return cause instanceof TypeError || /took too long|timed out/i.test(message);
}

function readableMessage(cause: unknown, fallback: string): string {
  if (!(cause instanceof Error)) return fallback;
  const message = cause.message.trim();
  // Never show a raw transport error, even when the device still claims to be online.
  if (!message || CONNECTION_ERROR_PATTERNS.some((pattern) => pattern.test(message))) return fallback;
  return message;
}

export function barcodeLookupFailure(
  cause: unknown,
  options: { online: boolean | null; retriesWhenOnline: boolean },
): FoodLookupFailure {
  if (isConnectionFailure(cause, options.online)) {
    return {
      offline: true,
      message: options.retriesWhenOnline
        ? "You're offline, so this barcode wasn't looked up. The number stays here and is looked up again when you're back online. To log it now, enter the food yourself."
        : "You're offline, so this barcode wasn't looked up. The number stays here: tap Look up barcode again when you have signal, or enter the food yourself.",
    };
  }
  return { offline: false, message: readableMessage(cause, 'Could not look up that barcode. Try again.') };
}

export function foodSearchFailure(
  cause: unknown,
  options: { online: boolean | null; retriesWhenOnline: boolean; localMatches: number },
): FoodLookupFailure {
  const { localMatches } = options;
  if (isConnectionFailure(cause, options.online)) {
    const again = options.retriesWhenOnline
      ? "The online search runs again when you're back online."
      : 'Search again when you have signal.';
    return {
      offline: true,
      message: localMatches
        ? `You're offline, so only your saved foods are shown (${localMatches}). ${again}`
        : `You're offline, so the online food database wasn't searched. ${again} To log it now, tap Enter food manually.`,
    };
  }
  const message = readableMessage(cause, 'Online food search is unavailable right now.');
  return {
    offline: false,
    message: localMatches
      ? `${message} ${localMatches} saved ${localMatches === 1 ? 'match is' : 'matches are'} shown.`
      : `${message} You can still create a private food below.`,
  };
}
