export function toLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function shiftLocalDateKey(dateKey: string, days: number): string {
  if (!Number.isInteger(days)) throw new Error('Date movement must use whole days.');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new Error('Choose a valid calendar date.');
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  if (toLocalDateKey(date) !== dateKey) throw new Error('Choose a valid calendar date.');
  date.setDate(date.getDate() + days);
  return toLocalDateKey(date);
}

export function historicalDateKey(value: string | undefined, today = toLocalDateKey()): string {
  if (!value || value > today) return today;
  try {
    return shiftLocalDateKey(value, 0);
  } catch {
    return today;
  }
}

export function localTimestampForDate(dateKey: string, clock: Date = new Date()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new Error('Choose a valid calendar date.');
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    clock.getHours(),
    clock.getMinutes(),
    clock.getSeconds(),
    clock.getMilliseconds(),
  );
  if (toLocalDateKey(date) !== dateKey) throw new Error('Choose a valid calendar date.');
  return date.toISOString();
}

/** Before this hour, food logged for "today" was most likely eaten the evening before. */
export const LAST_NIGHT_CUTOFF_HOUR = 4;

/**
 * In the small hours (00:00–03:59), the day a late supper most likely belongs to:
 * yesterday's key. Null the rest of the day, so Add food only offers "last night" when
 * it is a real question. A supper logged at 00:20 went silently onto the new day (#88).
 */
export function lastNightDateKey(clock: Date = new Date()): string | null {
  if (clock.getHours() >= LAST_NIGHT_CUTOFF_HOUR) return null;
  return shiftLocalDateKey(toLocalDateKey(clock), -1);
}

/**
 * The last-night day Add food offers, if any. Add food opened for today, either with no
 * date or with today's date (as the Food tab sends it), offers last night during the small
 * hours. A screen opened for any other day offers nothing.
 */
export function lastNightOfferDate(
  logDate: string | undefined,
  today: string,
  lastNightKey: string | null,
): string | null {
  if (!lastNightKey) return null;
  return !logDate || logDate === today ? lastNightKey : null;
}

/**
 * When a meal for `dateKey` is saved at `clock`. Usually the clock time on that day, but
 * a meal back-filled onto last night during the small hours is stamped 23:59 that night,
 * so it sorts as the last food of the evening rather than the first food of the day
 * (00:20 on yesterday read as an early breakfast).
 */
export function mealTimestampForDate(dateKey: string, clock: Date = new Date()): string {
  if (lastNightDateKey(clock) === dateKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 0, 0).toISOString();
    }
  }
  return localTimestampForDate(dateKey, clock);
}

export function localTimestampForDateAndTime(dateKey: string, time: string): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!dateMatch || !timeMatch) throw new Error('Use a valid date and 24-hour time, such as 18:30.');
  const hours = Number(timeMatch[1]);
  const minutes = Number(timeMatch[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error('Use a valid 24-hour time, such as 18:30.');
  }
  const date = new Date(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    hours,
    minutes,
    0,
    0,
  );
  if (toLocalDateKey(date) !== dateKey) throw new Error('Choose a valid calendar date.');
  return date.toISOString();
}

export function startOfIsoWeek(date: Date = new Date()): Date {
  const result = new Date(date);
  result.setHours(0, 0, 0, 0);
  const day = result.getDay() || 7;
  result.setDate(result.getDate() - day + 1);
  return result;
}

export function formatShortDate(value: string): string {
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(
    new Date(value),
  );
}

export function formatTime(value: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(
    new Date(value),
  );
}

/**
 * Route params for a day view (Food, Today's food link). Today is left out of the URL
 * so the view follows the clock across midnight; only a day the user actually chose
 * stays pinned. A pinned "today" became yesterday after a reload next morning, and
 * breakfast was logged onto the previous day (#146).
 */
export function dayRouteParams(dateKey: string, today: string = toLocalDateKey()): { date?: string } {
  return dateKey === today ? {} : { date: dateKey };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Thu 17 Dec" for a date key, or null if the key isn't a real calendar date. */
export function weekdayDateLabel(dateKey: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const day = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
  if (toLocalDateKey(day) !== dateKey) return null;
  return `${WEEKDAYS[day.getDay()]} ${day.getDate()} ${MONTHS[day.getMonth()]}`;
}

/**
 * How Add food names the day a meal will land on, when it isn't today:
 * "yesterday, Sun 8 Nov" or "Fri 6 Nov". Returns null for today (or no date), so the
 * screen keeps its usual wording. A neutral "Logging for 8 Nov" was easy to miss, and
 * meals landed on yesterday after a glance at Previous day (#113).
 */
export function loggingDayLabel(dateKey: string | undefined, today: string = toLocalDateKey()): string | null {
  if (!dateKey || dateKey === today) return null;
  const label = weekdayDateLabel(dateKey);
  if (!label) return null;
  let yesterday: string | null = null;
  try {
    yesterday = shiftLocalDateKey(today, -1);
  } catch {
    yesterday = null;
  }
  return dateKey === yesterday ? `yesterday, ${label}` : label;
}
