# Valley Clock v1.4.0 — deterministic in-world clock for SillyTavern

A small, dependency-free SillyTavern extension: a fixed in-world clock
(date + 24h time) that the AI cannot argue with. The model only writes
the story — the clock, the date and the rules are owned by code.

**Zero model calls. Zero network. Zero tokens.** Time advances in code
only: X minutes per user message, plus an optional real-time tick.

## Files

| File | What it is |
|---|---|
| `preview.html` | Standalone theme preview — open it in any browser. Shows the clock bar exactly as it looks in SillyTavern (the bar CSS is copied verbatim from `style.css`), with a live demo: Send advances +30 min, the clock icon pauses/resumes, the gear opens the controls. |
| `ValleyClock/` | The extension itself (installable). |
| `ValleyClock-v1.4.zip` | Zip of `ValleyClock/` — ready to install. |
| `tests/clock.test.mjs` | 117 automated checks for the clock math, the set-applies chain, smart-year detection and the shipped UI wiring (run: `node tests/clock.test.mjs`). Weekday expectations verified independently with the system calendar. |

## New in v1.4 (2026-12-07) — bar fixed, set actually applies, typed year, smart year

- **The bar shows only date + time + sun/moon + gear.** The pause/clock icon and the ×1 speed pill are gone from the bar (pause/resume and speed still live in the gear popover and the settings panel) — they crowded the bar and cut the day off with "...". The pill now shrink-wraps its content, so the full date **"Mon · Y0001, M 01, D 01 · 08:35"** always renders completely, never truncated. The **sun/moon icon stays and works**: sun 06:00–18:00, moon otherwise, driven by the clock's own time.
- **BUG FIX — setting the date/time now actually applies.** In v1.3 the gear popover's Apply button carried BOTH the `aqclock-pop-apply` and `aqclock-pop-reset` classes, so the reset handler bound to it too — every Apply was instantly undone by a reset to the start date, and the real Reset button had no handler at all. Fixed: Apply and Reset are separate buttons with separate handlers. Hardened at the same time: the in-memory clock is now the single source of truth for the session (stored metadata can no longer shadow a fresh set), blank fields keep their current value (a blank used to read as 0 and reset the year to 1), and the set path is covered by a regression test that sets a date/time through the same code the UI uses and asserts the new values appear in the read-back clock and in the injected prompt text.
- **Typed year — no more scrolling from year 1 to 2026.** The year is a plain text field with a numeric keyboard in both the settings panel and the gear popover: type 2026 (or 800) directly. Month/day/hour/minute are typed the same way. Values are still clamped (Feb 30 becomes Feb 28/29, month 13 becomes 12, year 0 becomes 1).
- **Smart year.** A new chat whose start year was never set takes its year from the active character card when the card states one explicitly — "year 800", "in the year 800", "800 AD", "800 CE", "سنة 800" — so an old roleplay starts at 800 without scrolling anywhere. Tight patterns only: "800 years ago", counts ("800 soldiers") and bare numbers never match. Typing a year always overrides the prefill, and a year already set for a chat is never overwritten. A start year typed in settings always wins over detection.
- **Nothing else changed.** Same labeled Y/M/D format with weekday, same deterministic clock, same injection. The stats layer comes next, after the date is proven correct in live play.

## New in v1.3 (2026-12-07) — labeled Y/M/D date format

- **The date is now explicit, everywhere.** Bar, prompt injection and settings all use the same labeled form — **Y2026, M 09, D 11** — with the weekday beside it: the bar shows **"Mon · Y2026, M 09, D 11 · 09:30"** and the prompt says **"Today is Monday — Y2026, M 09, D 11, 09:30"**, followed by the spelled-out rule **"Y = year, M = month, D = day"** so the model can never confuse which number is the month and which is the day. The year is zero-padded to 4 digits (Year 1 = Y0001), month and day to 2 digits.
- **No month names anywhere** in the clock display or the injected prompt — the old "7 December 2026" / "Mon · 7 Dec 2026" forms are gone entirely.
- **Nothing else changed.** Same set-current controls (settings panel + gear popover, same clamping), same slim pill bar (the date type is 1px smaller so the longer label still fits), same deterministic clock. The stats layer comes next, after the date is proven correct in live play.

## New in v1.2 (2026-12-07) — set the current clock + slimmer bar

- **Set the current clock, from settings.** Two ways, both applied immediately and saved with the current chat (not just the start date for new chats):
  - Extensions drawer → Valley Clock → **Current clock (this chat)**: year/month/day/hour/minute fields + a **Set current chat clock** button.
  - The gear icon on the bar → **Set date / Set time** native pickers + **Apply date & time**.
  - Values are clamped to a real date (Feb 30 becomes Feb 28/29, month 13 becomes 12, hour 25 becomes 23); a blank field keeps its current value. The prompt injection and the bar update the moment you apply.
- **Slimmer bar.** The bar is now a compact centred pill: max 420px wide with side margins, slim height, slightly smaller date/time type. The two icon buttons keep their 44px touch targets, and the bar is still pinned to the top of the chat area.
- **No other changes.** Same deterministic clock, same weekday math, same injection. The stats layer comes next, after the date is proven correct in live play.

## New in v1.1 (2026-12-07) — weekday + real date

- **Weekday, computed from the date.** The bar and the injected prompt show the day of the week (in v1.3 form: "Monday — Y2026, M 12, D 07" in the prompt, "Mon · Y2026, M 12, D 07" on the bar). It is pure date math (Rata Die: 1 January, Year 1 was a Monday), so it can never drift from the date — verified against the real calendar (2026-01-01 Thursday, 2000-01-01 Saturday, 2024-02-29 Thursday, 1900-03-01 Thursday, 2000-02-29 Tuesday). Existing chats get the weekday automatically — it is computed, not stored.
- **Real year.** The date is now a plain year number ("12 January 2026") instead of "Year 1" style. The year is the roleplay's own year: set it in the Extensions drawer → Valley Clock → Clock start → Year (with month/day/hour/minute), then Reset the chat clock. If the roleplay's year is unknown, ask Amani — it can be worked out from the character and setting; if the story has no fixed year, pick one yourself.
- **No other changes.** Same deterministic clock, same injection, same HUD. The stats layer comes next, after the date is proven correct in live play.

## What v1.4 does

- **Deterministic clock, per chat.** Each chat has its own clock (year / month / day / hour / minute), stored in the chat's metadata, so it survives reloads and rerolls. Default start: Monday — Y0001, M 01, D 01, 08:00 — unless the character card states an explicit year (smart year) or the user set a start year.
- **Correct date rollover.** Real month lengths and the full Gregorian leap-year rule (÷4, not ÷100 unless ÷400). Verified by 117 automated checks (Feb 29 on leap years, 1900 vs 2000, year rollover, negative minutes, 30-day jumps, weekday on 7 known dates, set-current clamping, labeled Y/M/D formats, set-applies regression, smart-year detection, shipped UI wiring).
- **Two ways time moves** (both user-controlled):
  - *Minutes per message* (default 30): added every time you send a message.
  - *Real-time tick* (off by default): every 5 real seconds the clock advances by the speed you pick — ×1 / ×2 / ×4 / ×8 game-minutes per tick.
- **Prompt injection at depth 0.** On every generation the current date/time is injected as a system message, with hard-rule wording: the time is for event logic only (what NPCs do, what is open, what can happen); the character does **not** know the exact time unless the scene makes it knowable (a visible clock, sunlight, bells).
- **"No clock here" mode (per chat).** When on, the time *value* is withheld from the character ("The character cannot know the time here") while the clock keeps advancing silently for event logic. For dungeons, windowless rooms, anywhere time should be unknowable.
- **HUD bar.** A compact centred pill pinned to the top of the chat area (above the first message, stays while scrolling): weekday + date + time + sun/moon day-night indicator + gear icon. The pill shrink-wraps its content, so the full date never truncates. **Gear icon** = small popover (speed incl. pause, minutes/message, set date & time by typing, "No clock here", reset). Dark, gold-accent theme. All CSS is namespaced (`aqclock-` prefix only) — no global selectors, no `!important`, nothing of SillyTavern's CSS is touched. Touch targets are 44px (mobile-first).
- **Settings panel** (Extensions drawer): enable/disable, minutes per message, tick on/off + speed, start date/time (year typed in), smart-year prefill from the character card, set the current chat's date/time by typing, "new chats start in No clock here", reset current chat clock.

## What v1.4 deliberately does NOT do (yet)

- No seasons or weather — date only.
- No automatic event triggers (no World Info entries are generated). The clock *informs* the model; it does not fire events by itself. That is the next layer.
- No per-character clocks — one clock per chat.
- No advance on AI replies — time moves on your messages and on the tick only.
- No special group-chat handling — a group chat shares one clock like any chat.

## Install

**Option A — SillyTavern server (Termux / PC):** unzip `ValleyClock-v1.4.zip`,
copy the `ValleyClock` folder into your extensions directory, then restart
SillyTavern:

```
data/<your-user-handle>/extensions/ValleyClock/
```

(or `public/scripts/extensions/third-party/ValleyClock/` on older layouts).
Then enable it under **Extensions → Manage extensions** — it appears as
"Valley Clock".

**Option B — SillyTavern Android app:** the app's **Extensions → Install
extension** takes a URL — paste your repo URL and it installs straight
from GitHub:

```
https://github.com/aqil7aie/ValleyClock
```

Updating the extension afterwards pulls the new version from the same
URL. (Or host the zip somewhere direct-downloadable, or copy the folder
into the app's extensions directory with a file manager and restart
the app.)

After install, open any chat: the bar appears at the top of the chat
area. Set your start date and speed in the Extensions drawer
(Valley Clock panel) or from the bar's gear icon.

## Neconyan compatibility — finding

Researched from platberlitz's own docs (neconyan site + handbook,
"Making extensions"):

- **Neconyan keeps "much of SillyTavern's extension format"** and gives
  extension code a compatibility context (SillyTavern compat version
  **1.18.1**). So the extension *format*, `getContext`, events and prompt
  injection are expected to be available.
- **BUT the author warns explicitly:** "extensions that depend on
  SillyTavern's page layout might not work" and the compat number "doesn't
  prove that every old extension's selectors, prompt interception or layout
  will work."
- **Valley Clock's verdict:** the *core* (clock math, prompt injection,
  events) should load on Neconyan. The *HUD bar* is the risk: it anchors
  to SillyTavern's `#chat` element, and Neconyan's layout differs. The
  extension handles this with a fallback — if `#chat` is not found it
  renders as a fixed strip at the top of the viewport instead of a
  sticky in-chat bar. **This is unproven on a real Neconyan install and
  needs a live test on 1.6.1** (install it, open a chat, check the bar
  is at the top; if it floats instead of sticking, that is the fallback
  doing its job — report it and the bar gets a Neconyan-specific anchor).

## Assumptions (flagged, not hidden)

1. `setExtensionPrompt(key, text, IN_PROMPT, 0, false, SYSTEM)` — signature
   and `extension_prompt_types` (`IN_PROMPT: 0, IN_CHAT: 1, BEFORE_PROMPT: 2`)
   verified from current SillyTavern source (npc-memory commit, SillyNPC)
   and the official extension docs. ST's docs warn script.js imports can
   change; this uses the documented import pattern.
2. `GENERATE_BEFORE_COMBINE_PROMPTS` event — used by other current
   extensions (Campaign Studio); the code checks it exists before
   subscribing, so older cores just skip that hook.
3. Per-chat state lives in `chatMetadata` (saved with the chat file) with
   `saveChatConditional()` called after writes; guarded, so if the API is
   absent the clock still works in-memory for the session.
4. HUD anchors to `#chat` (stable SillyTavern layout id); Neconyan
   fallback is a fixed top strip (see above).
5. Settings panel is appended to `#extensions_settings2` (the Extensions
   drawer's right/UI column, per the official example's own guidance).
6. Nothing in this extension was copied from ST Module Engine (proprietary,
   all rights reserved) or any other extension — written from the ST API
   docs only.
