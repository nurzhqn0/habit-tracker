---
name: verify-session
description: Model-check HabitFlow's sign-in session (refresh-token rotation, the 60 second grace window, two tabs, logout) with TLA+. Use when a change touches refresh_session, logout, TokenRepo, the /auth/refresh or /auth/logout routes, apiFetch, tryRefresh, doRefresh, useAuthTokens, or the auth store, or when someone is signed out for no reason or signed in after logging out.
---

# Verify the sign-in session

**Promise:** you stay signed in until you log out, and once you log out the session is over.

**Harm if it breaks:** people are thrown out of the app, or the next person at the same browser sees someone else's habits.

`model/Session.tla` describes the steps of the server and of each tab. TLC runs them in every order and checks the promise after each step. TLC never reads the Python or TypeScript, so a pass means something only while the model matches the code.

## 1. Does my change matter here

It does if it changes any row of this table, or adds code that writes `hf_access`, `hf_refresh` or a `refresh_tokens` row.

| Step in the model | Code |
| --- | --- |
| `ServerSignsIn` | `telegram_login`, `telegram_miniapp_login`, `_issue_tokens` in `backend/app/application/use_cases/auth.py` |
| `BrowserSignsIn` | `_applyTokens` in `frontend/app/stores/auth.ts` |
| `TabSendsRefresh` | `tryRefresh`, then `doRefresh` up to the POST, in `frontend/app/services/api/client.ts` |
| `ServerLooksUpToken` | `refresh_session` up to the `ForbiddenError`, with `TokenRepo.get_valid` in `backend/app/infrastructure/repositories/token_repo.py` |
| `ServerRotatesToken` | `refresh_session` from `TokenRepo.retire` to `commit` |
| `AppliesAnswer` | `doRefresh`, the two comparisons of the stored token with `sent`, and `latest`, which reads the stored token again |
| `TabStoresNewToken` | `doRefresh`, the two assignments after the POST |
| `TabDropsTokens` | `doRefresh` catch, status 401 or 403 |
| `TabKeepsTokensOnError`, `AnswerIsLost` | `doRefresh` catch, any other failure |
| `PersonPressesLogout`, `BrowserLogsOut` | `logout` in `frontend/app/stores/auth.ts`, before and after the POST |
| `ServerLooksUpLogout`, `ServerRevokesToken` | `logout` in `use_cases/auth.py`, `TokenRepo.revoke` |
| the variable `stored` | `useAuthTokens` in `client.ts`: the cookie, or localStorage when there is no cookie. The browser writes both. A page load writes only the cookie, so localStorage can hold an older token. If your change can leave the older one in the cookie, that is a bug |
| every server step | `/refresh`, `/logout` and the sign-in routes in `backend/app/api/routers/auth.py`, which only call the use cases |

The lookup and the write are separate steps because another request can commit between them. `stored` is the refresh token in the cookie and localStorage, which all tabs share. A page rendered on the server skips the shared `refreshing` promise and refreshes on its own, so it counts as one more tab. `PageLoads` names the tabs that are such a page. They compare with the cookie that came with their own request, so they never notice a change in the browser.

## 2. Run it

```
sh .claude/skills/verify-session/check.sh
```

It needs Java 11 or later and takes about 15 seconds. The first run downloads TLC 1.7.4 to `~/.cache/habitflow-tla/` and checks its sha256.

| Exit | Meaning | Do |
| --- | --- | --- |
| 0 | Results match this page, covered files are unchanged | Nothing |
| 1 | `BROKEN`: a promise that held now fails. `FIXED?`: a finding no longer fails | Step 4, or "When a finding is fixed" |
| 2 | Results match, but a covered file changed | Step 3. The results still describe the old code |
| 3 | TLC could not run, or the model has an error | Read the message |

## 3. Bring the model in line with your change

1. Run the `git diff` command that each `CHANGED` line prints, and find the changed code in the table.
2. If the change touches no function named in the table, go to 4.
3. Edit the matching step in `Session.tla` so it does what the new code does. One step is code that nothing else can interrupt: up to an `await` that leaves the function, or one database commit. A new `await` between two effects means two steps. `Grace = 2` stands for `grace_seconds=60`, so one tick is 30 seconds. Write the step from the code, not from the result you want.
4. Run the check again. Exit 2 is now the best result you can get. Exit 1 goes to step 4 below.
5. When the model matches the code, replace the hashes in `covered.txt` with `git hash-object <file>`, and set the sync commit below to the last commit on `main` that your change builds on. Do both only after you compared every changed row. The check then exits 0.

Never change a property to get a pass. Change one only when the promise itself changed on purpose, and say so in the PR.

## 4. Read a failure

Start with `BROKEN` lines, and ignore `FIXED?` until they are gone. `BROKEN` prints the shortest list of steps that leads to the failure. If the pstack plugin is installed, its `/statechart` skill turns the path into plain words. If it cannot find TLC, give it the jar in `~/.cache/habitflow-tla/`. The TLC output that the check names shows the values after each step, such as which tab acted. Then check each step against the code in the table.

- A step that the code cannot take in that order is a modeling error. Fix the step.
- If the code can take every step, it is a bug. Report the steps in the code's words. Do not commit the change.

To replay a path on the real app, start it with the `verify` skill and use Playwright's `page.route("**/auth/refresh", ...)` to hold, answer or abort the refresh at the step the path names. Set `hf_access` to a wrong value, in the cookie and in localStorage, to force a refresh.

## What holds today

`holds-calm.cfg`, when no refresh is in flight during a logout and every refresh is answered at once (no tick passes while one is in flight):

- `StaysSignedIn`: two tabs that refresh at once, or a failed request, never remove the stored token. What the page shows is another matter, see finding 6.
- `StaysSignedOut`: after a logout the browser holds no token until someone signs in.
- `OwnSession`: the stored token belongs to the sign-in that is active.

`holds-tabs.cfg`, with refreshes from open tabs in flight during a logout: the same three. `frontend/e2e/session.spec.ts` checks them on the real app.

`holds-always.cfg`, with overlapping requests, slow requests and lost answers:

- `OldTokenDies`: an exchanged token stops working 60 seconds after its first exchange, however often it is used again. When two refreshes overlap, add the time between their two commits: the second one writes a deadline from the row it loaded earlier.
- `LoggedOutTokenDies`: the token the browser held when logout was pressed never works again.

## What is broken today

No screen has a logout button today: only the store action `logout` exists. Findings 1 and 4 need one, or another caller of it. Findings 2 and 3 can happen without: the Mini App signs in each time it opens, also over an existing session, and a page load can carry a token that is already dead, for example after finding 5.

All six were reproduced on the real code at the sync commit. Findings 1 to 5 each have a `finding-*.cfg` that must keep failing until the code is fixed. Finding 6 is outside the model.

1. **A page load undoes a logout** (`StaysSignedOut`). A page is loading in one tab and the server refreshes the token for it. The person logs out in another tab and the browser clears its tokens. The page arrives and its `Set-Cookie` stores the new token. The person is signed in again.
2. **The previous person comes back** (`OwnSession`). As in 1, but someone else signs in before the answer arrives. The browser switches to the first person's account.
3. **A page load wipes a new sign-in** (`StaysSignedIn`). As in 2, but the refresh reaches the API after the logout and gets a 403. The page arrives and deletes the new cookie. The new token is still in localStorage, but the server renders the signed-out page, also after a reload.
4. **An older token outlives the logout** (`LogoutEndsSession`). `logout` revokes only the token it is sent. The one before it still works for up to 60 seconds and buys a new 30 day token. When two tabs refresh at once, the token that lost the race works for 30 days after the logout.
5. **A lost answer signs you out** (`StaysSignedIn`). The server rotates the token but the answer is lost. The tab keeps the old token, and a retry more than 60 seconds later gets a 403.

6. **A failed refresh shows the signed-out page.** The access token has expired and `/auth/refresh` fails with a network error, 429 or 5xx. `doRefresh` keeps the tokens, but `apiFetch` throws the first 401 again, so `restore` in `auth.ts` sets the user to null and `ready` to true. The person looks signed out until they reload.

Findings 1, 2 and 3 share one cause: the server refreshes a token whose cookie the browser may change before the page arrives. Refreshing only in the browser would end all three: with `PageLoads = {}` they pass in the model.

### When a finding is fixed

`FIXED?` after you modeled a product fix is the goal. Delete that `finding-*.cfg`. Move its property to a `holds-*.cfg` whose `RefreshOverlapsLogout` and `SlowNetwork` match the deleted file, or create one. Remove the entry above. If you did not fix anything, the model lost a behavior. Undo your edit to it.

## Scope

Bounds: 2 tabs, 2 sign-ins, 4 ticks of 30 seconds, and 4 tokens (5 in `holds-calm`). Finding 5 uses 1 tab.

Assumed: the lookup and commit of one refresh fall in the same tick. The logout request always reaches the server. A tab sees a token another tab stored at once.

Not covered:

- A logout whose request fails. The browser forgets the token, and the server keeps it for up to 30 days.
- Access tokens. One that was copied works until it expires, up to 15 minutes, also after a logout.
- `restore` and what the page shows, as opposed to which token is stored.
- The 30 day expiry, and a stolen token used within the grace window.
- A Mini App login on top of an existing session. It leaves the older token working, and it can take the place of the logout in finding 2.
- Which account a repeated request lands in. `apiFetch` compares the user in the access token before it repeats one, and `session.spec.ts` checks that.
- Checking Telegram's signatures.
- A change that makes a known finding worse without making a new property fail.

## Record

Sync commit: `4ffc699ad6433737ee128976cdf681520fa44413`

`covered.txt` holds the hash of each covered file as it was when the model was last confirmed. Hashes survive a squash merge, and the sync commit tells the pstack plugin's `/maintain-formal-verification-skill` where to start reading.
