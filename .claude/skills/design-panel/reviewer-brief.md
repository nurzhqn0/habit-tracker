# Brief for every design reviewer

You review HabitFlow, a habit tracker used mostly on a phone inside Telegram. Do not edit files, start servers, commit, or post anything. Return findings as text.

## Read first

1. `.design/habitflow/DESIGN_BRIEF.md`, the design intent.
2. The rules in `CLAUDE.md`.
3. `docs/stages/README.md`, the known problems. Do not report one again unless a user report is about it.

The brief and `CLAUDE.md` win over every skill. Skills written for marketing pages ask for things this app must not have: web fonts (the CSP blocks them), textures, asymmetry, large display type, extra motion, a new visual identity. React advice does not apply to Vue.

## Evidence

- Open the screenshots. Names are `<screen>-<theme>-<width>.png`.
- The 390px screens stand for Telegram fullscreen on an iPhone. Telegram draws Close or Back at the top left and a menu at the top right, down to 85px, and the screenshots leave that strip empty. Set the same `--tg-*` variables, listed in `scripts/capture.mjs`, when you measure a phone screen yourself.
- `scan-<screen>-<theme>.json` holds the automatic results at 390px. They miss most problems. Do not repeat them as your own.
- To measure or click, write a Playwright script in your own new folder under `/tmp`, with your own browser context, against the URL you were given. Resolve Playwright through `frontend/package.json`, as the `verify` skill shows. Do not change stored data. Other reviewers share it.
- After a click, move the mouse to a corner before you measure color. A hovered button has another color.

## Work order

1. Each user report (`U1`, `U2` and so on): does it reproduce, on which screen and width, what in the code causes it, what is the smallest fix, and does the same fault show anywhere else.
2. Then your own findings, at most eight, worst first. Zero is a valid result.

## Format of a finding

```
[U1 or F1] <Must | Should | Could> <title>
Where: <screen, theme, width>, <file:line>
Evidence: <screenshot name, or the command and what it printed>
Cause: <the wrong decision in the code>
Fix: <the smallest change, using Nuxt UI and existing tokens>
Rule: <the brief line, WCAG criterion or skill rule it breaks>
```

- Must: people cannot do the task, read the wrong thing, or WCAG AA fails.
- Should: it works with friction, or the same thing looks different in two places.
- Could: polish.

Leave out anything you did not see or measure, and matters of taste with no rule behind them. End with one line that names what you did not check.
