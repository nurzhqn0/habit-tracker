---
name: design-panel
description: Review HabitFlow's UI and UX with several independent read-only reviewers, then fix what they prove. Use when the user reports UI or UX bugs, sends a screenshot of something that looks wrong, or asks for a design review by more than one agent. For a single-reviewer pass use design-review.
---

# Design panel

The main session captures evidence once. Reviewers read it and report. Nobody but the main session starts servers, writes files or edits code.

## Seats

| Seat | Looks at | Skills it reads |
| --- | --- | --- |
| `design-ux-reviewer` | Task flow, hierarchy, wording, feedback, states | `impeccable` critique rubric, `ui-ux-pro-max`, `bencium-controlled-ux-designer` |
| `design-visual-reviewer` | Spacing, alignment, type, color, both themes, breakpoints | `impeccable` craft floor, `redesign-existing-projects`, `nuxt-ui` |
| `design-a11y-reviewer` | Keyboard, names and roles, contrast, zoom, target size | `accessibility-inspect`, `web-design-guidelines` |
| Gemini, through `agy` | Everything above, from another vendor's model | `reviewer-brief.md` only |
| `impeccable-motion-reviewer` | Animation. Only when a report or a change concerns motion | its own file |

The `interrogate reviewers` line in `~/.claude/rules/pstack-models.md` sets the models. It wins over the `model` in an agent file. Drop the Gemini seat when `agy` is missing, and say so.

`impeccable-finish-reviewer` and the other `impeccable-*` agents serve impeccable's own build flow. They are not seats.

## Steps

1. **Frame.** Number the user's reports `U1`, `U2` and so on, in their words. Name the screens and widths each one concerns. A report that has two readings gets both written down, not a question, unless the two lead to different fixes.
2. **Capture.** Build and start the app on ports 8311 and 3311, which the gate does not use:
   ```bash
   (cd frontend && npm run build)
   rm -f backend/data/panel.db*
   (cd backend && ENVIRONMENT=development DATABASE_URL=sqlite+aiosqlite:///./data/panel.db TEST_MODE=1 ADMIN_USERNAME=testuser \
     FRONTEND_ORIGIN=http://localhost:3311 uv run sh -c 'alembic upgrade head && uvicorn app.main:app --port 8311')
   (cd frontend && NUXT_PUBLIC_API_BASE=http://localhost:8311/api/v1 NUXT_PUBLIC_ADMIN_USERNAME=testuser PORT=3311 node .output/server/index.mjs)
   node .claude/skills/design-panel/scripts/capture.mjs .design/<slug>/screenshots
   ```
   Run the two servers in the background. On Apple silicon put `arch -arm64` before `uv`. The script seeds an empty database, takes light and dark screenshots of the main screens at 390, 768 and 1280px, and saves what `impeccable detect` and AccessLint find at 390px. It exits 1 and names each screen or scan that failed. The 390px screens carry the insets of Telegram fullscreen on an iPhone, where Telegram draws its own buttons over the top 93px. Name screens after the folder to capture only those. Add a screen to its `ALL_SCREENS` list when a report concerns one it does not open. Friend pages need the mocks in `frontend/e2e/screens.spec.ts`.
3. **Fan out.** Start every seat in one message. Each gets the same prompt: the goal, the numbered reports, the screenshot folder, the URL `http://localhost:3311`, and `Read .claude/skills/design-panel/reviewer-brief.md first.` Seats do not see each other's findings. If the seat's type is not found, start an `Explore` agent and tell it to follow the seat's file in `.claude/agents/`. The Gemini seat runs from the repo root:
   ```bash
   agy --model <slug> --sandbox --print-timeout 0 -p "<prompt>"
   ```
4. **Verify.** Run `git status` first. Reviewers keep Bash, and `agy` can write files, so read-only is a rule and not a lock. Open the screenshot or rerun the command behind each finding. Drop what you cannot see, what breaks the design brief, and what `docs/stages/README.md` already lists, unless a report asks for it. Merge findings that share a cause. A user report is never dropped. When it does not reproduce, say what you tried.
5. **Report.** Write `.design/<slug>/DESIGN_REVIEW.md` in the format of the `design-review` skill, with the user's reports first and the seats that found each item. Stop the servers.
6. **Fix.** One PR per cause, by the workflow in `CLAUDE.md`. Capture the same screens again and compare before calling a report fixed.
