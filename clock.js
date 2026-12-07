/**
 * Valley Clock — pure date/time math.
 * No imports, no DOM, no network, no model calls.
 * Used by index.js and unit-tested with plain Node.
 *
 * State shape: { year, month (1-12), day (1-31), hour (0-23), minute (0-59) }
 */

export const WEEKDAY_NAMES = [
    'Sunday', 'Monday', 'Tuesday', 'Wednesday',
    'Thursday', 'Friday', 'Saturday',
];

export const WEEKDAY_NAMES_SHORT = [
    'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat',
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

/**
 * Days before 1 January of the given year (proleptic Gregorian).
 * Year 1 contributes 0; every later year adds 365 or 366 days.
 */
export function daysBeforeYear(year) {
    const y = Math.max(1, Math.trunc(year)) - 1;
    return 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400);
}

/**
 * Weekday of a date, 0 = Sunday … 6 = Saturday.
 * Deterministic pure math (Rata Die): day 0 — 1 January, Year 1 — was a
 * Monday, so weekday = (1 + days since then) mod 7. Verified against the
 * real calendar: 2026-01-01 Thursday, 2000-01-01 Saturday,
 * 2024-02-29 Thursday, 1900-03-01 Thursday, 2000-02-29 Tuesday.
 */
export function weekday(state) {
    const s = normalizeState(state);
    let days = daysBeforeYear(s.year);
    for (let m = 1; m < s.month; m++) days += daysInMonth(s.year, m);
    days += s.day - 1;
    return (1 + days) % 7;
}

/** "Monday" — full weekday name for a date. */
export function weekdayName(state) {
    return WEEKDAY_NAMES[weekday(state)];
}

/** "Mon" — short weekday name for a date. */
export function weekdayShort(state) {
    return WEEKDAY_NAMES_SHORT[weekday(state)];
}

/**
 * "Y2026, M 09, D 11" — the date with explicit labels so it can never be
 * misread: Y = year (4 digits, zero-padded), M = month (2 digits, 01-12),
 * D = day (2 digits, 01-31). No month names anywhere — a model can never
 * confuse which number is the month and which is the day.
 */
export function formatDateLabeled(state) {
    const s = normalizeState(state);
    const y = String(s.year).padStart(4, '0');
    const m = String(s.month).padStart(2, '0');
    const d = String(s.day).padStart(2, '0');
    return `Y${y}, M ${m}, D ${d}`;
}

/** "Monday — Y2026, M 09, D 11" — full date with weekday, for the prompt. */
export function formatDateLong(state) {
    const s = normalizeState(state);
    return `${weekdayName(s)} — ${formatDateLabeled(s)}`;
}

/** "Mon · Y2026, M 09, D 11" — compact date with weekday, for the HUD bar. */
export function formatDateShort(state) {
    const s = normalizeState(state);
    return `${weekdayShort(s)} · ${formatDateLabeled(s)}`;
}

/** Day (06:00–17:59) or night (18:00–05:59). */
export function daypart(state) {
    const s = normalizeState(state);
    return (s.hour >= 6 && s.hour < 18) ? 'day' : 'night';
}
