# Design Review: HabitFlow, every screen

Reviewed against: DESIGN_BRIEF.md
Philosophy: Quiet utility
Date: 2026-12-22, commit `41ebb3f`

## Screenshots Captured

35 views (pages, dialogs, tabs and scrolled ends), each at 375x812, 768x1024 and 1280x800, in light and dark. 210 files named `review-<view>-[dark-mode-]<breakpoint>.png` in `screenshots/`. They are git-ignored because of their size.

The same run collected axe-core 4 results, text sizes, touch target sizes, sideways overflow and page errors for every view except the signed-out page. The numbers below come from it, except the palette and column figures, which were computed and measured apart. The data was seeded.

## Summary

The app holds together. No view overflows or throws an error, and every page of the app follows the chosen theme except the 404 page. The biggest finding is on the main screen: a measurable habit with four-digit values pushes its numbers out from under their dates, so a value reads as another day's. After that comes text that is too faint or too small, mostly in charts, and controls that a screen reader cannot name.

## Must Fix

1. **Measured values drift off their dates**: number cells grow with their text while the date header does not. "Drink water" ends 23px off in the week view and 105px, more than two days, in the month view. All four grids share the cell. See `screenshots/review-habits-desktop-1280.png`. _Fix: fixed cell width, short form for long numbers, full value in the cell's name (`NumberCell.vue`)._
2. **Day cells have no name**: a yes/no cell is an icon in a button. A screen reader says "button" for every day of every habit. axe: critical. _Fix: habit, date and state in `aria-label` (`CheckmarkCell.vue`, `NumberCell.vue`, `HistoryHeatmap.vue`). History cells are named by a bare date such as 2026-12-07 while showing 7, which axe also reports, so the new name keeps the day as its own word._
3. **Chart period menus and the invite link field have no name**: axe: critical. _Fix: `aria-label`._
4. **Habit names and percentages are hard to read**: they use the raw habit color as text. 13 of the 20 colors miss 4.5:1 in light and 12 miss it in dark, down to 1.90 and 1.74. See `screenshots/review-habits-dark-mode-mobile-375.png`. _Fix: for text only, mix the color toward `--ui-text-highlighted` in oklab. A 60% mix clears 4.5:1 for all 20 in both themes, and 55% also clears it on raised surfaces. Mixing toward `--ui-text` or in srgb does not. Rings, dots, bars and checkmarks keep the raw color._

## Should Fix

1. **Faint text**: below-target values, streak dates, chart axes and note dates use the dimmed token, 2.49:1 in light and 3.65:1 in dark. _Fix: the muted token._
2. **Text on colored cells**: history day numbers go down to 1.9:1 and streak counts to 3.05:1. History uses white on solid cells, the habit color on its own pale tint for skipped days and values under half the target, and the dimmed token on empty cells. Streak counts are always white. _Fix: normal text on pale cells, black or white on solid ones, whichever reads better._
3. **9px and 10px text**: chart labels, weekday headers, "(Room)", and the small badges for roles, member counts and requests. _Fix: 11px, the size of the bottom bar._
4. **The 404 page is not part of the app**: Nuxt's default, which follows the phone's or computer's theme and not the one chosen in the app, with the same sentence twice. Its grey line is 4.17:1 in dark. See `screenshots/review-notfound-dark-mode-mobile-375.png`. _Fix: `app/error.vue` with Nuxt UI's `UError`._
5. **Broken photo on Profile and in the sidebar**: a user without a Telegram photo gets the browser's broken image after a page load. Stage 34. See `screenshots/review-profile-mobile-375.png`. _Fix: set the photo after mount, so the fallback initials can take over._
6. **No `main` landmark, two pages with wrong headings**: the admin room page jumps from level 1 to 3, and the invalid invite page has no heading. _Fix: one `main` in the layout, correct heading levels._
7. **Charts that scroll sideways cannot be scrolled by keyboard**: _Fix: make the scroller focusable and name it._

## Could Improve

1. **Few days on a phone**: names take 224 of 343px, so the week view shows two and a half days. _Suggestion: a narrower name column. It costs name length, so it is the owner's choice._
2. **Touch targets**: most buttons are 32px high, room row menus and weekday toggles 24px. That passes WCAG AA and misses 44px. The toast's Close button is 20px and fails AA. Switches (36x20), checkboxes and radios (16x16) are small too, though axe accepts them for their spacing or label. _Suggestion: larger sizes on touch screens for the main actions first._
3. **Pinch zoom is off**: `maximum-scale=1` in `nuxt.config.ts`. _Suggestion: remove it. A deploy that touches this file waits for approval._
4. **Frequency chart starts on Sunday** while the other charts start on Monday and Settings has a first-day choice. _Suggestion: follow the setting. Check uHabits first._
5. **Toasts cover the bottom bar on phones** until they close. _Suggestion: place them above it._
6. **Five figures in two columns** leave "current streak" alone on a third row on phones. _Suggestion: let strength take the full first row._

## What Works Well

- Neutral surfaces let the habit colors do the work. The history grid reads at a glance.
- Friend, member and own habit pages share the same charts, so nothing has to be learned twice.
- Empty, failed and invalid states say what happened and offer one next step.
- Delete dialogs name the habit and say what is lost.
- Dark mode is a real theme with its own accents.
