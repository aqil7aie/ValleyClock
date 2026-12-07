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

/**
 * Smart year: find an EXPLICIT year in a character card's text, or null.
 * Tight patterns only — the earliest explicit match in the text wins:
 *  - "year 800", "in the year 800", "the year is 800" (case-insensitive)
 *  - "800 AD", "800 CE" (with optional dots: "800 A.D.")
 *  - "سنة 800" / "عام 800"
 * Never matches: "800 years ago" (the lookahead rejects a number followed
 * by "years"), counts ("800 soldiers", "300 gold"), or bare numbers
 * ("it happened in 800"). Deterministic pure text scan — no model calls.
 */
export function detectYearFromText(text) {
    if (!text || typeof text !== 'string') return null;
    const patterns = [
        // \b + (?!\d): the number must be whole — "year 800 years ago"
        // must not backtrack into matching "year 80", and "18000 AD"
        // must not match as "8000".
        /\byear\s+(?:is\s+)?(\d{1,4})(?!\d)(?!\s*years\b)/i,
        /\b(\d{1,4})(?!\d)\s*(?:A\.?D\.?|C\.?E\.?)(?![A-Za-z])/i,
        /(?:سنة|عام)\s+(\d{1,4})(?!\d)/,
    ];
    let best = null;
    for (const re of patterns) {
        const m = text.match(re);
        if (!m) continue;
        const y = Number(m[1]);
        if (!Number.isFinite(y) || y < 1 || y > 9999) continue;
        const idx = (typeof m.index === 'number') ? m.index : 0;
        if (best === null || idx < best.index) best = { year: y, index: idx };
    }
    return best ? best.year : null;
}

/**
 * Parse raw date/time field values (strings from typed inputs) into a new
 * clock state, keeping the current value for anything blank or unparseable.
 * This is the exact code path the settings panel and the gear popover use:
 * the user types "2026" into the year field, the rest stay untouched, and
 * the result is normalised (clamped to a valid date) by normalizeState.
 * Blank is NOT zero: Number('') is 0, and 0 would wrongly reset the year
 * to 1 — so blanks fall back to the current value before normalising.
 */
export function parseClockFields(raw, current) {
    const c = normalizeState(current);
    const pick = (value, fallback) => {
        if (value === undefined || value === null) return fallback;
        const text = String(value).trim();
        if (text === '') return fallback;
        const n = Number(text);
        return Number.isFinite(n) ? n : fallback;
    };
    return normalizeState({
        year: pick(raw?.year, c.year),
        month: pick(raw?.month, c.month),
        day: pick(raw?.day, c.day),
        hour: pick(raw?.hour, c.hour),
        minute: pick(raw?.minute, c.minute),
    });
}

/**
 * The exact system prompt injected at depth 0, built purely from a clock
 * state (no DOM, no ST imports — so the set-applies chain is unit-testable:
 * parseClockFields() -> buildPromptText() must show the new values).
 * The label rule is spelled out in the prompt itself so the model can
 * never confuse which number is the month and which is the day.
 */
export function buildPromptText(clock, noClockHere) {
    const s = normalizeState(clock);
    if (noClockHere) {
        return [
            '[Valley Clock — in-world time]',
            'The character is somewhere with no way to tell the time — no clock, no sunlight, no bells. The character cannot know the time here. Do NOT state or guess the time or date.',
            '(The in-world clock keeps advancing silently for event logic; the character simply cannot know it.)',
        ].join('\n');
    }
    return [
        '[Valley Clock — in-world time]',
        `Today is ${formatDateLong(s)}, ${formatTime(s)} (${daypart(s)}).`,
        'Date format: Y = year, M = month, D = day. So "Y2026, M 09, D 11" means year 2026, month 9, day 11.',
        'Use this ONLY to decide what NPCs are doing, which places are open, and which events can happen. Do not announce the time unless asked.',
        'The character does NOT know the exact time unless the scene makes it knowable (a visible clock, sunlight, church bells, or similar). Never have the character state the time or date unless they could plausibly know it.',
    ].join('\n');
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
