# 51: Habit cards, a second look for the Habits page

## Goal
People can see each habit as a card with half a year of dots, mark today with one tap, and open a month calendar to fix older days. They choose between this and the current table, and the app asks them once.

## Scope
- In: the own Habits page. A Table/Cards switch in its toolbar, a first-time chooser, the cards, the month calendar, and a saved preference.
- Out: rooms, friends, room members and admin pages, which keep the table. Habit icons. Reordering by drag in the card view. Any change to entry values, scores or streaks.

## Design
Decided with the user on 2026-12-26.

- `user_preferences.habits_view`: nullable text, `"table"` or `"cards"`. Null means the person was never asked, so the chooser needs no second flag. `GET` and `PATCH /me/preferences` carry it, and any other value is a 422. Migration `0009` adds the column and leaves everyone at null.
- **Chooser**: a dialog on the Habits page while the loaded preference is null, for existing and new accounts. The table is behind it. Picking a view saves it. Closing it any other way saves `table`, so it does not come back. If preferences could not be loaded, it does not open. A failed save says so and does not trap the person in the dialog.
- **Switch**: one button in the Habits toolbar, "Switch to cards" or "Switch to table".
- **Card**: strength ring where HabitKit has an icon, name (links to the habit page), description, streak, target and room badge as in the table, a Today button, and 26 weeks of dots, one column a week, newest at the right.
- **Today button**: a yes/no habit runs the same toggle as the table. A number habit opens the same number field.
- **Dots**: yes/no states as in the habit page history. A number habit is shaded by how near the value is to the target. The dots together are one button that opens the calendar, because a single dot is too small to tap.
- **Calendar**: a month at a time, any past month, weeks starting on the user's first weekday, future days disabled. A tap toggles the day or opens the number field.
- The Period picker shows only in the table view. Sort works in both.
- Both views load the same 26 weeks, so switching or changing the period asks for nothing. Older days load when the calendar reaches them.
- Each edit is sent at once, and only a second edit of the same day waits for the first. Until a habit's edits are answered its days show what the person did, and if they overlapped or one failed the habit is read again from `GET /habits/{id}/stats/all`.
- "Today" is read again when the app comes back to the front, because the Today button shows no date.
- One column of cards on a phone, two or three on wider screens.
- No new package or endpoint. `GET /habits/overview` and `GET /habits/{id}/entries` already take any date range.

## Done check
`frontend/e2e/habit-cards.spec.ts`, and `test_preferences_habits_view` and `test_migration_0009.py` in the backend. All red before the change.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify`: sign in on a fresh database, see the chooser, pick Cards, mark today, open the calendar and mark a day last month, switch to the table and back, reload. Do it at 375px and 1280px, light and dark.

## Deploy notes
Migration `0009` adds one nullable column. The deploy is classed risky, so it waits in `production-approval`, and a failed deploy with a migration is not rolled back automatically.
