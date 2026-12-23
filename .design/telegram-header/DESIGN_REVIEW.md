# Design Review: the app inside Telegram on an iPhone

Reviewed against: `.design/habitflow/DESIGN_BRIEF.md`
Philosophy: Quiet utility
Date: 2026-12-23, commit `f6dbb73`

The owner sent five photos (Habits, a room, Settings, Rooms, Profile) from an iPhone, 390x844, Telegram fullscreen. Reports: "Slipped buttons to the line, and other UI bugs".

Reviewers: UX, visual, accessibility and Gemini seats of the `design-panel` skill. They worked apart. Numbers come from Chromium with Telegram's insets set (47 + 46px top, 34px bottom), and match the photos. Nobody checked a real iPhone.

## Must Fix

1. **Header buttons sit on the divider line** (owner's report, all four seats): 0px between the buttons and the line. The line is at 126px on pages with buttons and 118px on Profile and Settings, so it jumps on a tab switch. The header's 64px minimum includes the 93px inset, so the minimum does nothing. _Fix: add the inset to the minimum in `app.config.ts`. The header becomes 157px, 31px taller on Habits._
2. **Tall dialogs open under Telegram's buttons** (visual, accessibility, Gemini): New habit with Measurable selected puts Close at y 47 to 79, inside Telegram's menu at y 55 to 85. Dialogs are centered on the whole screen. _Fix: center them between the insets._

## Should Fix

1. **Two Back buttons on nested pages** (all four): Telegram's and the app's arrow, one above the other. `isMiniApp` cannot decide which to show, because it is true in every browser. The same fault hides the light/dark button in the desktop sidebar. _Fix: set it only when Telegram sent sign-in data, then hide the arrow._
2. **The active room tab has no underline** (visual, accessibility, Gemini): the tab list clips it. _Fix: `indicator: 'bottom-0'`._
3. **Only the text line of the Admin panel card is a link** (UX): 24 of 56px. _Fix: link the whole card._
4. **Sort is in the page header on Habits and in the grid in a room** (UX). _Fix: the grid, in both._
5. **"Week" shows exactly three days at 390px** (UX): no cut-off column hints at the other four. Owner's choice, stage 42.
6. **Delete room is a permanent red icon 6px from Room settings** (UX): a dialog still asks first. Owner's choice, stage 48.
7. **A day with no entry is almost invisible** (accessibility, Gemini): its cross is 1.39:1. Owner's choice, stage 49.
8. **A switch that is off is hard to see** (Gemini): track against card 1.21:1 in light, 1.76:1 in dark. Nuxt UI's default, on every switch. Stage 50.

## Could Improve

1. **Export and Invite are 40px wide beside 32px icons** (UX, visual, Gemini), and the Week select is 28px high beside 32px buttons (all four).
2. **Grey smudge under switches** (visual, accessibility): the thumb's shadow is larger than the track.
3. **A long habit name is cut mid-letter with no "..."** in the habit page header (visual, accessibility).
4. **The invite link button looks like refresh and says "Rotate"** (UX). _Fix: "Reset link"._
5. **Six-digit totals in Best days are wider than their column** (visual).

## Dropped

Gemini asked for equal widths on the three Settings selects. No rule asks for it, and the timezone names need the wider one.

## Not checked

A real iPhone, Android, landscape, 200% text size, VoiceOver, and the friend, member and admin pages.
