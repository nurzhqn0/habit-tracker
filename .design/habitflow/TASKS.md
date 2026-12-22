# Build Tasks: HabitFlow review fixes

Generated from: .design/habitflow/DESIGN_BRIEF.md and DESIGN_REVIEW.md
Date: 2026-12-22

One pull request per section. "Must", "Should" and "Could" refer to the review.

## Broken rendering

- [ ] **Number cells keep their column**: every value sits under its own date in all four grids, week and month (Must 1). _Modifies: `NumberCell.vue`._
- [ ] **Initials instead of a broken photo**: a page load with no Telegram photo shows initials on Profile and in the sidebar (Should 5, stage 34). _Modifies: `layouts/dashboard.vue`, `pages/app/profile.vue`._

## Readable and named

- [ ] **Names for day cells, chart menus and the invite link**: no control is without a name on any screen (Must 2, Must 3). _Modifies: `CheckmarkCell.vue`, `NumberCell.vue`, `HistoryHeatmap.vue` and the pages that use them._
- [ ] **Readable habit colors**: habit names, percentages and values reach 4.5:1 for all 20 colors in both themes (Must 4). _Modifies: `usePalette.ts` and its text uses._
- [ ] **Readable chart and cell text**: no dimmed text that carries data, dark or light text chosen from the cell color, nothing below 11px (Should 1 to 3, stage 36). _Modifies: `components/charts/`, `NumberCell.vue`, grid headers._
- [ ] **Landmark, headings, keyboard scroll**: (Should 6, Should 7). _Modifies: `layouts/dashboard.vue`, charts, admin room page, invalid invite pages._
- [ ] **Error page in the app's theme**: (Should 4). _New: `app/error.vue` on `UError`._

## Waiting for the owner

The "Could Improve" items are on the stage board as ideas.

## Review

- [ ] **Design review**: repeat the capture and compare the numbers with DESIGN_REVIEW.md.
