/**
 * Valley Clock — pure date/time math.
 * No imports, no DOM, no network, no model calls.
 * Used by index.js and unit-tested with plain Node.
 *
 * State shape: { year, month (1-12), day (1-31), hour (0-23), minute (0-59) }
 */

export const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

export const MONTH_NAMES_SHORT = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

/** Gregorian leap year: divisible by 4, not by 100 unless also by 400. */
export function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month for a given year (February depends on leap year). */
export function daysInMonth(year, month) {
    const lengths = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return lengths[month - 1];
}

/** Clamp/normalise a raw state object into a valid clock state. */
export function normalizeState(state) {
    const s = {
        year: Number.isFinite(+state?.year) ? Math.max(1, Math.trunc(+state.year)) : 1,
        month: Number.isFinite(+state?.month) ? Math.min(12, Math.max(1, Math.trunc(+state.month))) : 1,
        day: Number.isFinite(+state?.day) ? Math.max(1, Math.trunc(+state.day)) : 1,
        hour: Number.isFinite(+state?.hour) ? Math.min(23, Math.max(0, Math.trunc(+state.hour))) : 8,
        minute: Number.isFinite(+state?.minute) ? Math.min(59, Math.max(0, Math.trunc(+state.minute))) : 0,
    };
    // Day must fit the month (e.g. Feb 30 -> Feb 28/29).
    s.day = Math.min(s.day, daysInMonth(s.year, s.month));
    return s;
}

/**
 * Advance a clock state by N minutes. Returns a NEW state object.
 * Rollover is exact: minutes -> hours -> days -> months -> years,
 * with real month lengths and leap years. Negative minutes walk back.
 */
export function advanceClock(state, minutes) {
    const s = normalizeState(state);
    let totalMinutes = s.minute + Math.trunc(minutes);

    // Walk hours (handles negative totals too).
    let extraDays = Math.floor(totalMinutes / 60);
    s.minute = ((totalMinutes % 60) + 60) % 60;

    let totalHours = s.hour + extraDays;
    extraDays = Math.floor(totalHours / 24);
    s.hour = ((totalHours % 24) + 24) % 24;

    // Walk days forward/backward across month/year boundaries.
    let day = s.day + extraDays;
    while (day > daysInMonth(s.year, s.month)) {
        day -= daysInMonth(s.year, s.month);
        s.month += 1;
        if (s.month > 12) { s.month = 1; s.year += 1; }
    }
    while (day < 1) {
        s.month -= 1;
        if (s.month < 1) { s.month = 12; s.year -= 1; }
        day += daysInMonth(s.year, s.month);
    }
    s.day = day;
    return s;
}

/** "21:40" — 24-hour, zero-padded. */
export function formatTime(state) {
    const s = normalizeState(state);
    return String(s.hour).padStart(2, '0') + ':' + String(s.minute).padStart(2, '0');
}

/** "12 January, Year 1" — full date for the prompt. */
export function formatDateLong(state) {
    const s = normalizeState(state);
    return `${s.day} ${MONTH_NAMES[s.month - 1]}, Year ${s.year}`;
}

/** "Year 1 · 12 Jan" — compact date for the HUD bar. */
export function formatDateShort(state) {
    const s = normalizeState(state);
    return `Year ${s.year} · ${s.day} ${MONTH_NAMES_SHORT[s.month - 1]}`;
}

/** Day (06:00–17:59) or night (18:00–05:59). */
export function daypart(state) {
    const s = normalizeState(state);
    return (s.hour >= 6 && s.hour < 18) ? 'day' : 'night';
}
