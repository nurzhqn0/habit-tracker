# 52: Every tap shows and saves what it means

Covers stages 52 and 54, and the gap that stage 51 left for two taps on one day.

## Goal
A tap on a day shows at once the state the server will save, on every page where a person marks days. No tap is lost when the app closes.

## Scope
- In: the Habits page (table, cards, calendar), the habit page's history, and the next state of a tap in rooms.
- Out: how rooms handle quick, failed or late edits. Number values. Any change to the toggle rule, scores or streaks.

## Design
- **Next state (54)**: the browser gets the same rule as `next_toggle_value` in `app/domain/models/entry.py`, as one pure function that reads "Skip days" and "Question marks" from the cached preferences. `stores/habits.ts` and `stores/room.ts` use it. The server still decides, and its answer still wins. A tap waits for the preferences when they have not loaded yet. Not covered: a day that other done days fill in by themselves shows "not done" first and "done automatically" once the server answers, because only the engine on the server knows that.
- **Habit page (52)**: its edits go through the habits store, so they show at once, survive quick taps and late answers, and show what the server has after a failure. The store handles a habit that is only on its own page, because that page can be opened directly. Once the edits of a habit are saved, the page asks for its charts once, also when the edit was made on the Habits page.
- **Two taps on one day**: the second waits for the first, so the server gets them in order. It is sent as the value the person sees, not as another toggle, so sending it twice does no harm. When the page is hidden, a copy goes out at once with `keepalive`, and the edit is still sent in its turn if the app stays open. Signing out sends the copy and waits for the answers. A tap that ends on "no entry" stays a toggle and gets no copy, because saving that value deletes the note of the day.
- No new package, endpoint, setting or migration.

## Done check
The new tests in `frontend/e2e/quick-edits.spec.ts`. Red before the change.

## Verification
- `bash scripts/check.sh` ends with `== GATE PASSED`.
- `/verify`: with Skip days on, tap one day through done, skipped and not done on the Habits page, in a room and on the habit page, with slow answers. No state shows that is not saved.

## Deploy notes
None. Not a risky deploy.
