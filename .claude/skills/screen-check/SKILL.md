---
name: screen-check
description: Check a HabitFlow screen against the 30 Laws of UX, fix what is proven and measure again. Run it after building or changing any screen, dialog, card or control a person can see, before the gate. For a bug the user reports, use design-panel.
---

# Screen check

One session, one screen, evidence first. It covers how people decide, see, touch and stay. `design-panel` covers user reports with several reviewers, and `screens.spec.ts` already tests contrast, names and headings.

## Who wins

1. `CLAUDE.md`, then `.design/habitflow/DESIGN_BRIEF.md`, then these skills.
2. The person who logs every day wins over the person who is new. First-use clarity decides only on an empty state or a first-open screen.
3. Facts only. The app states progress and never praises, warns about a loss or pretends.

A law is a reason to look, not a finding. "Breaks Hick's law" is not a fault. "Two solid buttons, and the person has to read both to log a day" is.

## Steps

1. **Frame.** Write one line each: the screen and how to reach it, the task a person opens it for, the one main action, and what this change did to it.
2. **Start and capture.** Follow step 2 of `.claude/skills/design-panel/SKILL.md`. Capture also seeds the database, so run it before you measure. Name only the screens you need after the folder. Add the new screen to `ALL_SCREENS` in `capture.mjs` when it is not there.
3. **Measure.** Pass the path, the clicks that open the screen, the fields a form needs, and each main action. Selectors are Playwright's.
   ```bash
   node .claude/skills/screen-check/scripts/measure.mjs /app --tap '[data-testid=check-cell]'
   node .claude/skills/screen-check/scripts/measure.mjs /app --open 'role=button[name="New habit"]' \
     --fill '[placeholder="e.g. Meditate"] => Read' --tap 'role=button[name="Create"]'
   ```
   It taps for real and saves data, so point it only at the local database of step 2. Without `--open` it also holds and fails the page's own data. Runs without `--tap` can go in parallel. Runs with it share one user, so do them one after another.
4. **Read the lenses that apply.** Skip one only for the reason in its row, and name it in the report.

   | Lens | Skip when |
   | --- | --- |
   | `../law-choices/SKILL.md` | The change adds no control, field, option, label or step |
   | `../law-layout/SKILL.md` | Never |
   | `../law-touch/SKILL.md` | Nothing on the screen can be tapped |
   | `../law-motivation/SKILL.md` | The screen shows no progress, streak, score, ranking, reminder, empty state or result of an action |

5. **Prove.** Each finding needs a screenshot you opened, a line from `measure.mjs`, or a file and line. Drop it when you cannot show it, when the brief asks for what you are about to fault, or when `docs/stages/README.md` on `main` lists it and this change did not make it worse.
6. **Fix.** Fix every Must and Should in what this change built, smallest edit first. Prefer removing to adding. A fault that was there before goes in the PR body, and on the stage board if worth doing. A Could is listed, not fixed.
7. **Review the fix.** Rebuild the frontend, restart its server, capture into a second folder and measure again. Compare before with after, on this screen and on one other screen that uses the same component. A fix that moves a fault elsewhere is undone. Stop after two rounds and list what is left.
8. **Report** in the PR body, then stop the servers. Findings never block the merge.

```
Screen check: <screen>. Lenses: <read>. Skipped: <lens, reason>.
- <Must | Should | Could> <what a person runs into>. <evidence>. <fixed: before -> after | left: why>
```

**Must**: the person cannot finish, does the wrong thing, or is told something false. **Should**: they hesitate, wait or miss something. **Could**: it only looks better. Zero findings is a valid result.
