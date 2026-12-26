# 52: Every tap shows and saves what it means

Covers stages 52 and 54, and the gap that stage 51 left for two taps on one day.

## Goal
A tap on a day shows at once the state the server will save, on every page where a person marks days. No tap is lost when the app closes.

## Scope
- In: the Habits page (table, cards, calendar), the habit page's history, and the next state of a tap in rooms.
- Out: how rooms handle quick, failed or late edits. Number values. Any change to the toggle rule, scores or streaks.

## Design
- **Next state (54)**: the browser gets the same rule as `next_toggle_value` in `app/domain/models/entry.py`, as one pure function that reads "Skip days" and "Question marks" from the cached preferences. `stores/habits.ts` and `stores/room.ts` use it. The server still decides, and its answer still wins.
- **Habit page (52)**: its edits go through the habits store, so they show at once, survive quick taps and late answers, and show what the server has after a failure. The store handles a habit that is only on its own page, because that page can be opened directly. After an edit the page still asks for its charts once.
- **Two taps on one day**: the second waits for the first, so the server gets them in order. When the page is hidden or the person signs out, what waits is sent at once, with `keepalive`.
- No new package, endpoint, setting or migration.

## Done check
The new tests in `frontend/e2e/quick-edits.spec.ts`. Red before the change.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify`: with Skip days on, tap one day through done, skipped and not done on the Habits page, in a room and on the habit page, with slow answers. No state shows that is not saved.

## Deploy notes
None. Not a risky deploy.
