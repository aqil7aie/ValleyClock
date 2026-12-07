/**
 * Valley Clock v1.3.0 — deterministic in-world clock for SillyTavern.
 *
 * What it does:
 *  - Keeps an in-world clock (date + weekday + 24h time) PER CHAT, stored
 *    in chatMetadata. The weekday is computed from the date itself, so it
 *    can never drift; the year is the roleplay's own year, set by the user
 *    in the Clock start settings (new chats and Reset use it).
 *  - The date is shown and injected in labeled form — "Y2026, M 09, D 11"
 *    (Y = year, M = month, D = day) — so the model can never confuse the
 *    month and the day. No month names anywhere in the display or the
 *    prompt.
 *  - Set the CURRENT clock directly: the Extensions drawer has a
 *    "Current clock (this chat)" section, and the gear popover has
 *    date/time pickers with an Apply button. Either one writes the new
 *    date/time into this chat's metadata immediately (clamped to a valid
 *    date — Feb 30 becomes Feb 28/29, month 13 becomes 12, and so on).
 *  - Time advances in code only: X minutes per user message, plus an
 *    optional real-time tick. ZERO model calls, ZERO network, ZERO tokens.
 *  - Injects the current date/time into the prompt at depth 0 as a system
 *    message, with hard-rule wording (event logic only; the character does
 *    not know the time unless the scene makes it knowable).
 *  - "No clock here" mode: the time value is withheld from the character
 *    while the clock keeps advancing silently for event logic.
 *  - A compact centred-pill HUD bar pinned at the top of the chat area
 *    (max 420px wide, side margins, slim 44px height, 44px touch targets).
 *
 * Written from the SillyTavern extension docs only (manifest.json fields,
 * setExtensionPrompt API, eventSource/event_types, settings via $.get into
 * #extensions_settings2). No code copied from any other extension.
 */

import { extension_settings, getContext } from '../../../extensions.js';
import {
    eventSource,
    event_types,
    setExtensionPrompt,
    extension_prompt_types,
    extension_prompt_roles,
    saveChatConditional,
    saveSettingsDebounced,
} from '../../../../script.js';
import {
    normalizeState,
    advanceClock,
    formatTime,
    formatDateLong,
    formatDateShort,
    daypart,
} from './clock.js';

const extensionName = 'ValleyClock';
const extensionFolderPath = `scripts/extensions/third-party/${extensionName}`;
const PROMPT_KEY = 'valley_clock_time';
const CHAT_META_KEY = 'valley_clock';
const TICK_INTERVAL_MS = 5000; // real-time tick: every 5 seconds

/* ------------------------------------------------------------------ */
/* Settings (global, account-wide)                                     */
/* ------------------------------------------------------------------ */

const defaultSettings = {
    enabled: true,
    minutesPerMessage: 30, // game-minutes added per user message (0-240)
    tickEnabled: false,    // real-time tick on/off
    speed: 1,              // game-minutes per tick (1/2/4/8); shown as x1/x2/x4/x8
    startYear: 1,
    startMonth: 1,
    startDay: 1,
    startHour: 8,
    startMinute: 0,
    noClockHereDefault: false,
};

function settings() {
    return extension_settings[extensionName];
}

function loadSettings() {
    extension_settings[extensionName] = extension_settings[extensionName] || {};
    if (Object.keys(extension_settings[extensionName]).length === 0) {
        Object.assign(extension_settings[extensionName], defaultSettings);
    }
    // Fill in any keys missing from older saves.
    for (const [key, value] of Object.entries(defaultSettings)) {
        if (settings()[key] === undefined) settings()[key] = value;
    }
}

function saveSettings() {
    try {
        // saveSettingsDebounced lives in script.js; call it if present.
        if (typeof saveSettingsDebounced === 'function') saveSettingsDebounced();
    } catch (e) { /* settings still live in memory; ST saves on its own cycle */ }
}

/* ------------------------------------------------------------------ */
/* Per-chat clock state (stored in chatMetadata, so each chat has its  */
/* own clock that survives reloads)                                    */
/* ------------------------------------------------------------------ */

let memoryState = null; // in-memory fallback when no chat is open

function defaultChatState() {
    return {
        clock: normalizeState({
            year: settings().startYear,
            month: settings().startMonth,
            day: settings().startDay,
            hour: settings().startHour,
            minute: settings().startMinute,
        }),
        noClockHere: !!settings().noClockHereDefault,
    };
}

function getChatState() {
    try {
        const ctx = getContext();
        const meta = ctx && ctx.chatMetadata;
        if (meta && meta[CHAT_META_KEY]) {
            const stored = meta[CHAT_META_KEY];
            return {
                clock: normalizeState(stored.clock || {}),
                noClockHere: !!stored.noClockHere,
            };
        }
    } catch (e) { /* fall through to memory */ }
    if (!memoryState) memoryState = defaultChatState();
    return memoryState;
}

function setChatState(next) {
    const clean = {
        clock: normalizeState(next.clock),
        noClockHere: !!next.noClockHere,
    };
    memoryState = clean;
    try {
        const ctx = getContext();
        if (ctx && ctx.chatMetadata) {
            ctx.chatMetadata[CHAT_META_KEY] = clean;
            if (typeof saveChatConditional === 'function') saveChatConditional();
        }
    } catch (e) { /* in-memory copy is enough for this session */ }
    return clean;
}

function resetChatClock() {
    const fresh = defaultChatState();
    setChatState(fresh);
    applyPrompt();
    renderHud();
}

/**
 * Set the CURRENT chat's clock to an exact date/time (from the settings
 * panel or the gear popover). The new value is normalised (clamped to a
 * valid date) and saved to this chat's metadata right away; the prompt
 * and HUD update immediately. Blank fields keep their current value —
 * callers pass the current clock for anything the user left untouched.
 */
function setCurrentClock(next) {
    const current = getChatState();
    setChatState({ clock: normalizeState(next), noClockHere: current.noClockHere });
    applyPrompt();
    renderHud();
    syncSettingsPanel();
}

/** "2026-12-07" — a clock state as an <input type="date"> value. */
function toDateInputValue(clock) {
    const s = normalizeState(clock);
    return `${String(s.year).padStart(4, '0')}-${String(s.month).padStart(2, '0')}-${String(s.day).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Prompt injection                                                    */
/* ------------------------------------------------------------------ */

function buildPromptText() {
    const { clock, noClockHere } = getChatState();
    if (noClockHere) {
        return [
            '[Valley Clock — in-world time]',
            'The character is somewhere with no way to tell the time — no clock, no sunlight, no bells. The character cannot know the time here. Do NOT state or guess the time or date.',
            '(The in-world clock keeps advancing silently for event logic; the character simply cannot know it.)',
        ].join('\n');
    }
    return [
        '[Valley Clock — in-world time]',
        `Today is ${formatDateLong(clock)}, ${formatTime(clock)} (${daypart(clock)}).`,
        'Date format: Y = year, M = month, D = day. So "Y2026, M 09, D 11" means year 2026, month 9, day 11.',
        'Use this ONLY to decide what NPCs are doing, which places are open, and which events can happen. Do not announce the time unless asked.',
        'The character does NOT know the exact time unless the scene makes it knowable (a visible clock, sunlight, church bells, or similar). Never have the character state the time or date unless they could plausibly know it.',
    ].join('\n');
}

function applyPrompt() {
    try {
        if (!settings().enabled) {
            setExtensionPrompt(PROMPT_KEY, '', extension_prompt_types.IN_PROMPT, 0, false, extension_prompt_roles.SYSTEM);
            return;
        }
        setExtensionPrompt(
            PROMPT_KEY,
            buildPromptText(),
            extension_prompt_types.IN_PROMPT,
            0,
            false,
            extension_prompt_roles.SYSTEM,
        );
    } catch (e) {
        console.warn('[Valley Clock] Could not set extension prompt:', e);
    }
}

/* ------------------------------------------------------------------ */
/* Clock advancing                                                     */
/* ------------------------------------------------------------------ */

function advanceBy(minutes) {
    if (!minutes) return;
    const current = getChatState();
    setChatState({ clock: advanceClock(current.clock, minutes), noClockHere: current.noClockHere });
    applyPrompt();
    renderHud();
}

function onMessageSent() {
    if (!settings().enabled) return;
    advanceBy(Number(settings().minutesPerMessage) || 0);
}

let tickTimer = null;

function startTick() {
    stopTick();
    if (!settings().enabled || !settings().tickEnabled) return;
    tickTimer = setInterval(() => {
        if (!settings().enabled || !settings().tickEnabled) { stopTick(); return; }
        advanceBy(Number(settings().speed) || 1);
    }, TICK_INTERVAL_MS);
}

function stopTick() {
    if (tickTimer !== null) { clearInterval(tickTimer); tickTimer = null; }
}

/* ------------------------------------------------------------------ */
/* HUD bar (pinned at the top of the chat area)                        */
/* ------------------------------------------------------------------ */

const SVG_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const SVG_GEAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
const SVG_SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const SVG_MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

function hudHtml() {
    return `
    <button type="button" class="aqclock-icon aqclock-clock-btn" title="Valley Clock — tap to pause / resume the real-time tick" aria-label="Pause or resume the clock">${SVG_CLOCK}</button>
    <div class="aqclock-readout">
        <span class="aqclock-date"></span>
        <span class="aqclock-time"></span>
        <span class="aqclock-daypart" title=""></span>
    </div>
    <span class="aqclock-speed" title="Real-time tick speed"></span>
    <button type="button" class="aqclock-icon aqclock-gear-btn" title="Valley Clock settings" aria-label="Valley Clock settings">${SVG_GEAR}</button>
    <div class="aqclock-popover" hidden>
        <div class="aqclock-pop-row">
            <span class="aqclock-pop-label">Speed</span>
            <div class="aqclock-pop-btns aqclock-speed-btns">
                <button type="button" class="aqclock-pop-btn" data-aqclock-speed="0" title="Pause the real-time tick">⏸</button>
                <button type="button" class="aqclock-pop-btn" data-aqclock-speed="1">×1</button>
                <button type="button" class="aqclock-pop-btn" data-aqclock-speed="2">×2</button>
                <button type="button" class="aqclock-pop-btn" data-aqclock-speed="4">×4</button>
                <button type="button" class="aqclock-pop-btn" data-aqclock-speed="8">×8</button>
            </div>
        </div>
        <div class="aqclock-pop-row">
            <span class="aqclock-pop-label">Minutes / message</span>
            <div class="aqclock-pop-btns">
                <button type="button" class="aqclock-pop-btn aqclock-min-minus" aria-label="Fewer minutes per message">−</button>
                <span class="aqclock-pop-value aqclock-min-value"></span>
                <button type="button" class="aqclock-pop-btn aqclock-min-plus" aria-label="More minutes per message">+</button>
            </div>
        </div>
        <div class="aqclock-pop-row">
            <span class="aqclock-pop-label">Set date</span>
            <input type="date" class="aqclock-pop-date" aria-label="Set the in-world date" />
        </div>
        <div class="aqclock-pop-row">
            <span class="aqclock-pop-label">Set time</span>
            <input type="time" class="aqclock-pop-time" aria-label="Set the in-world time" />
        </div>
        <button type="button" class="aqclock-pop-reset aqclock-pop-apply">Apply date &amp; time</button>
        <div class="aqclock-pop-row">
            <label class="aqclock-pop-toggle"><input type="checkbox" class="aqclock-noclock" /> No clock here</label>
        </div>
        <button type="button" class="aqclock-pop-reset">Reset clock to start date</button>
    </div>`;
}

function ensureHud() {
    let bar = document.getElementById('aqclock-bar');
    if (bar) return bar;
    const chat = document.getElementById('chat');
    bar = document.createElement('div');
    bar.id = 'aqclock-bar';
    bar.className = 'aqclock-bar';
    bar.innerHTML = hudHtml();
    if (chat) {
        chat.prepend(bar);
    } else {
        // Fallback for frontends without ST's #chat layout (e.g. Neconyan):
        // fixed strip at the top of the viewport instead.
        bar.classList.add('aqclock-fallback');
        document.body.appendChild(bar);
    }
    wireHud(bar);
    return bar;
}

function removeHud() {
    document.getElementById('aqclock-bar')?.remove();
}

let documentClickWired = false;

function wireHud(bar) {
    const popover = bar.querySelector('.aqclock-popover');

    bar.querySelector('.aqclock-gear-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        popover.hidden = !popover.hidden;
        syncPopover(bar);
    });
    bar.querySelector('.aqclock-clock-btn').addEventListener('click', () => {
        settings().tickEnabled = !settings().tickEnabled;
        saveSettings();
        startTick();
        renderHud();
        syncSettingsPanel();
    });
    // One document-level closer for the popover, shared by every bar
    // instance (the bar is rebuilt whenever ST clears #chat).
    if (!documentClickWired) {
        documentClickWired = true;
        document.addEventListener('click', (e) => {
            const openBar = document.getElementById('aqclock-bar');
            const pop = openBar?.querySelector('.aqclock-popover');
            if (pop && !pop.hidden && openBar && !openBar.contains(e.target)) pop.hidden = true;
        });
    }

    bar.querySelectorAll('.aqclock-speed-btns .aqclock-pop-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const v = Number(btn.dataset.aqclockSpeed) || 0;
            settings().tickEnabled = v > 0;
            settings().speed = v > 0 ? v : settings().speed;
            saveSettings();
            startTick();
            renderHud();
            syncPopover(bar);
            syncSettingsPanel();
        });
    });

    bar.querySelector('.aqclock-min-minus').addEventListener('click', () => {
        settings().minutesPerMessage = Math.max(0, (Number(settings().minutesPerMessage) || 0) - 5);
        saveSettings();
        syncPopover(bar);
        syncSettingsPanel();
    });
    bar.querySelector('.aqclock-min-plus').addEventListener('click', () => {
        settings().minutesPerMessage = Math.min(240, (Number(settings().minutesPerMessage) || 0) + 5);
        saveSettings();
        syncPopover(bar);
        syncSettingsPanel();
    });

    bar.querySelector('.aqclock-noclock').addEventListener('change', (e) => {
        const current = getChatState();
        setChatState({ clock: current.clock, noClockHere: e.target.checked });
        applyPrompt();
        renderHud();
    });

    // Set the current clock from the popover's native date/time pickers.
    // A blank field keeps its current value; the result is normalised
    // (clamped to a valid date) by setCurrentClock.
    bar.querySelector('.aqclock-pop-apply').addEventListener('click', () => {
        const current = getChatState().clock;
        const next = { ...current };
        const dateVal = bar.querySelector('.aqclock-pop-date').value;
        const timeVal = bar.querySelector('.aqclock-pop-time').value;
        if (dateVal) {
            const [y, m, d] = dateVal.split('-').map(Number);
            if (Number.isFinite(y) && Number.isFinite(m) && Number.isFinite(d)) {
                next.year = y; next.month = m; next.day = d;
            }
        }
        if (timeVal) {
            const [h, mi] = timeVal.split(':').map(Number);
            if (Number.isFinite(h) && Number.isFinite(mi)) {
                next.hour = h; next.minute = mi;
            }
        }
        setCurrentClock(next);
        syncPopover(bar);
    });

    bar.querySelector('.aqclock-pop-reset').addEventListener('click', () => {
        resetChatClock();
        popover.hidden = true;
    });
}

function syncPopover(bar) {
    if (!bar) bar = document.getElementById('aqclock-bar');
    if (!bar) return;
    const s = settings();
    bar.querySelectorAll('.aqclock-speed-btns .aqclock-pop-btn').forEach((btn) => {
        const v = Number(btn.dataset.aqclockSpeed) || 0;
        const active = (v === 0 && !s.tickEnabled) || (v > 0 && s.tickEnabled && s.speed === v);
        btn.classList.toggle('aqclock-active', active);
    });
    bar.querySelector('.aqclock-min-value').textContent = `${Number(s.minutesPerMessage) || 0} min`;
    bar.querySelector('.aqclock-noclock').checked = getChatState().noClockHere;
    // Date/time pickers show the current clock. Never overwrite a field
    // the user is editing right now (a tick or a received message would
    // otherwise clobber their in-progress input).
    const dateEl = bar.querySelector('.aqclock-pop-date');
    if (dateEl && document.activeElement !== dateEl) dateEl.value = toDateInputValue(getChatState().clock);
    const timeEl = bar.querySelector('.aqclock-pop-time');
    if (timeEl && document.activeElement !== timeEl) timeEl.value = formatTime(getChatState().clock);
}

function renderHud() {
    if (!settings().enabled) { removeHud(); return; }
    const bar = ensureHud();
    const { clock } = getChatState();
    const s = settings();
    bar.querySelector('.aqclock-date').textContent = formatDateShort(clock);
    bar.querySelector('.aqclock-time').textContent = formatTime(clock);
    const part = daypart(clock);
    const daypartEl = bar.querySelector('.aqclock-daypart');
    daypartEl.innerHTML = part === 'day' ? SVG_SUN : SVG_MOON;
    daypartEl.title = part === 'day' ? 'Daytime' : 'Night';
    const speedEl = bar.querySelector('.aqclock-speed');
    if (s.tickEnabled) {
        speedEl.textContent = `×${s.speed}`;
        speedEl.classList.remove('aqclock-speed-off');
        speedEl.title = `Real-time tick on — ${s.speed} game-minutes every 5 seconds`;
    } else {
        speedEl.textContent = '⏸';
        speedEl.classList.add('aqclock-speed-off');
        speedEl.title = 'Real-time tick paused — time moves per message only';
    }
    bar.querySelector('.aqclock-clock-btn').classList.toggle('aqclock-paused', !s.tickEnabled);
    syncPopover(bar);
}

/* ------------------------------------------------------------------ */
/* Settings panel (Extensions drawer)                                  */
/* ------------------------------------------------------------------ */

function syncSettingsPanel() {
    const s = settings();
    const set = (id, value) => { const el = document.getElementById(id); if (el) el.value = value; };
    const check = (id, value) => { const el = document.getElementById(id); if (el) el.checked = !!value; };
    check('aqclock-enabled', s.enabled);
    set('aqclock-minutes-per-message', s.minutesPerMessage);
    check('aqclock-tick-enabled', s.tickEnabled);
    set('aqclock-speed', String(s.speed));
    set('aqclock-start-year', s.startYear);
    set('aqclock-start-month', s.startMonth);
    set('aqclock-start-day', s.startDay);
    set('aqclock-start-hour', s.startHour);
    set('aqclock-start-minute', s.startMinute);
    check('aqclock-noclock-default', s.noClockHereDefault);
    // "Current clock" fields show this chat's clock (not the start date).
    const c = getChatState().clock;
    set('aqclock-now-year', c.year);
    set('aqclock-now-month', c.month);
    set('aqclock-now-day', c.day);
    set('aqclock-now-hour', c.hour);
    set('aqclock-now-minute', c.minute);
}

function wireSettingsPanel() {
    const s = settings();
    const on = (id, event, fn) => { const el = document.getElementById(id); if (el) el.addEventListener(event, fn); };
    const num = (id, fallback) => {
        const el = document.getElementById(id);
        const v = el ? Number(el.value) : NaN;
        return Number.isFinite(v) ? v : fallback;
    };

    on('aqclock-enabled', 'change', (e) => {
        s.enabled = e.target.checked;
        saveSettings();
        if (s.enabled) { startTick(); applyPrompt(); renderHud(); }
        else { stopTick(); applyPrompt(); removeHud(); }
    });
    on('aqclock-minutes-per-message', 'input', (e) => {
        s.minutesPerMessage = Math.min(240, Math.max(0, Number(e.target.value) || 0));
        saveSettings();
        renderHud();
    });
    on('aqclock-tick-enabled', 'change', (e) => {
        s.tickEnabled = e.target.checked;
        saveSettings();
        startTick();
        renderHud();
    });
    on('aqclock-speed', 'change', (e) => {
        s.speed = [1, 2, 4, 8].includes(Number(e.target.value)) ? Number(e.target.value) : 1;
        saveSettings();
        startTick();
        renderHud();
    });
    const startChanged = () => {
        s.startYear = Math.max(1, num('aqclock-start-year', 1));
        s.startMonth = Math.min(12, Math.max(1, num('aqclock-start-month', 1)));
        s.startDay = Math.min(31, Math.max(1, num('aqclock-start-day', 1)));
        s.startHour = Math.min(23, Math.max(0, num('aqclock-start-hour', 8)));
        s.startMinute = Math.min(59, Math.max(0, num('aqclock-start-minute', 0)));
        saveSettings();
    };
    ['aqclock-start-year', 'aqclock-start-month', 'aqclock-start-day', 'aqclock-start-hour', 'aqclock-start-minute']
        .forEach((id) => on(id, 'input', startChanged));
    on('aqclock-noclock-default', 'change', (e) => {
        s.noClockHereDefault = e.target.checked;
        saveSettings();
    });
    // "Set current chat clock": writes the fields above into THIS chat's
    // clock right away. A blank field keeps its current value.
    on('aqclock-set-now-btn', 'click', () => {
        const cur = getChatState().clock;
        setCurrentClock({
            year: num('aqclock-now-year', cur.year),
            month: num('aqclock-now-month', cur.month),
            day: num('aqclock-now-day', cur.day),
            hour: num('aqclock-now-hour', cur.hour),
            minute: num('aqclock-now-minute', cur.minute),
        });
        if (window.toastr) {
            const c = getChatState().clock;
            window.toastr.success(`Valley Clock set to ${formatDateLong(c)} — ${formatTime(c)}.`, 'Valley Clock');
        }
    });
    on('aqclock-reset-btn', 'click', () => {
        resetChatClock();
        if (window.toastr) window.toastr.info('Valley Clock reset to the start date.', 'Valley Clock');
    });
}

/* ------------------------------------------------------------------ */
/* Events + boot                                                       */
/* ------------------------------------------------------------------ */

function onChatChanged() {
    memoryState = null; // new chat: reload its stored clock (or defaults)
    applyPrompt();
    renderHud();
    syncSettingsPanel(); // panel shows the new chat's current clock
}

jQuery(async () => {
    try {
        loadSettings();

        // Settings panel into the Extensions drawer (right column = UI).
        try {
            const settingsHtml = await $.get(`${extensionFolderPath}/settings.html`);
            $('#extensions_settings2').append(settingsHtml);
            wireSettingsPanel();
            syncSettingsPanel();
        } catch (e) {
            console.warn('[Valley Clock] Settings panel could not load:', e);
        }

        // Advance time when the user speaks; refresh the HUD on replies.
        eventSource.on(event_types.MESSAGE_SENT, onMessageSent);
        eventSource.on(event_types.MESSAGE_RECEIVED, () => renderHud());
        eventSource.on(event_types.CHAT_CHANGED, onChatChanged);
        // Re-apply the prompt right before generation (covers regenerations
        // and swipes, where no MESSAGE_SENT fires). Guarded: older cores
        // may not expose this event.
        if (event_types.GENERATE_BEFORE_COMBINE_PROMPTS) {
            eventSource.on(event_types.GENERATE_BEFORE_COMBINE_PROMPTS, applyPrompt);
        }

        startTick();
        applyPrompt();
        renderHud();
    } catch (e) {
        console.error('[Valley Clock] Failed to start:', e);
    }
});
