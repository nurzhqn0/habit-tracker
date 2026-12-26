# Design Brief: HabitFlow

Written from the code and the running app on 2026-12-22, not from an interview. Lines marked (assumed) need the owner's word. `CLAUDE.md` and the theme files win over this brief where they differ.

## Problem

People who keep habits want to log a day in a few seconds and see whether they are holding on. They are on a phone, often inside Telegram, and often between two other things. Some of them do it with friends and want to see each other's progress.

## Solution

Open the app, tap today's cell, close it. One tap further shows how the habit is going over months. Rooms and friends show other people's progress in the same visual language.

## Experience Principles

1. Logging before analysis. Today's cells come first and work with one tap. Charts wait on the habit page.
2. The data is the decoration. A habit's own color carries identity. Everything else stays neutral.
3. Same meaning, same look. A day, a streak or a score looks the same on your page, a friend's page and a room.
4. The person who logs every day comes first. Clarity for a new person decides only on empty states and first-open screens. (owner, 2026-12-26)

## Aesthetic Direction

- **Philosophy**: Quiet utility. Flat surfaces, hairline borders, one accent. (assumed)
- **Tone**: Calm and factual. No praise, no guilt. True progress only, such as "3 of 5 this week". (owner, 2026-12-26)
- **Reference points**: Loop Habit Tracker, which the engine and charts come from, and Telegram's own settings screens. (Telegram is assumed)
- **Anti-references**: Marketing pages, gamified trackers with badges and confetti, dashboards made of stat cards. (assumed)

## Existing Patterns

- Typography: system font stack. The Content Security Policy blocks font hosts, so no web fonts.
- Colors: Nuxt UI tokens, primary emerald, neutral stone, with darker light-mode accents in `frontend/app/assets/css/main.css`. Habit colors are the 20 uHabits colors in `usePalette.ts`.
- Spacing: Tailwind scale and Nuxt UI defaults.
- Components: Nuxt UI v4 for controls, own SVG and HTML charts in `components/charts/`, icons from Lucide.

## Component Inventory

| Component | Status | Notes |
| --- | --- | --- |
| Habit grid (own, room, member, admin) | Modify | Number columns, cell names |
| Charts | Modify | Text size, text contrast, keyboard scroll |
| Dashboard layout | Modify | No `main` landmark |
| Error page | New | The app shows Nuxt's own 404 today |
| Forms, dialogs, menus, navigation | Exists | Nuxt UI |

## Key Interactions

- Tap a yes/no cell: it changes at once, with haptic feedback inside Telegram. A failed save shows a toast.
- Tap a number cell: a small popover with one field. Enter saves.
- Tap a habit name: its page, with score, history, streaks and notes.
- Drag the handle to reorder, only in manual order.

## Responsive Behavior

- Below 1024px the sidebar becomes a bottom bar with four tabs, and Admin moves into Settings.
- The habit grid keeps names fixed and scrolls the days sideways, newest day first.
- Charts scroll sideways and start at the newest end.

## Accessibility Requirements

- Text contrast of at least 4.5:1 in both themes, habit colors included.
- Every control has a name. A day cell says which habit, which day and what is recorded.
- Everything works with a keyboard, including sideways chart scrolling.
- No text below 11px.
- Touch targets of at least 24px (WCAG 2.2 AA). 44px is the goal for the main actions.

## Out of Scope

New features, a new visual identity, and anything that changes scores, streaks or entry values.
