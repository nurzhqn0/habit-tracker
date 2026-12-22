------------------------------ MODULE Session ------------------------------
\* HabitFlow sign-in session: refresh-token rotation, two tabs, and logout.
\* Each action below is one indivisible step in the code it names.
EXTENDS Naturals, FiniteSets

CONSTANTS
  Tabs,           \* pages of one browser
  PageLoads,      \* the Tabs that are a page being rendered on the server, where doRefresh cannot see the browser's tokens change
  MaxToken,       \* how many refresh tokens may be issued
  MaxLogin,       \* how many times someone signs in; each sign-in may be a different person
  MaxNow,         \* how many ticks the clock may advance
  Grace,          \* retire(grace_seconds=60), in ticks
  RefreshOverlapsLogout, \* a refresh may be in flight while someone logs out
  SlowNetwork     \* a refresh may outlast the grace window, or its answer may be lost

None == 0
Forever == MaxNow + Grace + 1
Tokens == 1..MaxToken
Logins == 1..MaxLogin

VARIABLES
  now,
  issued,         \* tokens 1..issued exist in the refresh_tokens table
  expiresAt,      \* RefreshTokenRow.expires_at
  revoked,        \* RefreshTokenRow.revoked
  loginOf,        \* the sign-in a token descends from
  rotatedAt,      \* when a token was first exchanged for a new one
  stored,         \* hf_refresh, shared by every tab: the cookie, or localStorage when there is no cookie
  tab,            \* the doRefresh call of each tab
  login,          \* the token of a login the server committed and the page has not stored yet
  logins,         \* sign-ins so far
  person,         \* the sign-in the person believes is active, None once logged out
  logout,         \* the logout() call
  loggedOut,      \* sign-ins that ended with a logout
  loggedOutTokens \* tokens the browser held when logout was pressed

server == <<issued, expiresAt, revoked, loginOf, rotatedAt>>
people == <<logins, person, loggedOut, loggedOutTokens>>
vars == <<now, server, stored, tab, login, logout, people>>

IdleTab == [phase |-> "idle", sent |-> None, rowExpiry |-> 0, answer |-> None]
IdleLogout == [phase |-> "idle", sent |-> None]
NoRefresh == \A t \in Tabs : tab[t].phase = "idle"

\* doRefresh applies an answer only if the stored token is still the one it sent.
\* A page load compares with the cookie its request carried, so it always applies the answer
AppliesAnswer(t) == t \in PageLoads \/ stored = tab[t].sent

\* TokenRepo.get_valid
Accepted(token) == ~revoked[token] /\ expiresAt[token] > now

Init ==
  /\ now = 0
  /\ issued = 0
  /\ expiresAt = [k \in Tokens |-> 0]
  /\ revoked = [k \in Tokens |-> FALSE]
  /\ loginOf = [k \in Tokens |-> None]
  /\ rotatedAt = [k \in Tokens |-> Forever]
  /\ stored = None
  /\ tab = [t \in Tabs |-> IdleTab]
  /\ login = None
  /\ logins = 0
  /\ person = None
  /\ logout = IdleLogout
  /\ loggedOut = {}
  /\ loggedOutTokens = {}

\* telegram_login, telegram_miniapp_login, telegram_code_login: _issue_tokens, then commit
ServerSignsIn ==
  /\ person = None /\ login = None /\ logout.phase = "idle"
  /\ logins < MaxLogin /\ issued < MaxToken
  /\ issued' = issued + 1
  /\ logins' = logins + 1
  /\ login' = issued'
  /\ expiresAt' = [expiresAt EXCEPT ![issued'] = Forever]
  /\ loginOf' = [loginOf EXCEPT ![issued'] = logins']
  /\ UNCHANGED <<now, revoked, rotatedAt, stored, tab, person, logout, loggedOut, loggedOutTokens>>

\* auth.ts _applyTokens
BrowserSignsIn ==
  /\ login # None
  /\ stored' = login
  /\ person' = loginOf[login]
  /\ login' = None
  /\ UNCHANGED <<now, server, tab, logins, logout, loggedOut, loggedOutTokens>>

\* client.ts tryRefresh and doRefresh, up to the POST. One refresh per tab: `refreshing ??=`
TabSendsRefresh(t) ==
  /\ tab[t].phase = "idle" /\ stored # None
  /\ RefreshOverlapsLogout \/ logout.phase = "idle"
  /\ tab' = [tab EXCEPT ![t] = [IdleTab EXCEPT !.phase = "sent", !.sent = stored]]
  /\ UNCHANGED <<now, server, stored, login, logout, people>>

\* refresh_session: get_valid finds the row, or raises ForbiddenError (403)
ServerLooksUpToken(t) ==
  /\ tab[t].phase = "sent"
  /\ IF Accepted(tab[t].sent)
       THEN tab' = [tab EXCEPT ![t].phase = "valid", ![t].rowExpiry = expiresAt[tab[t].sent]]
       ELSE tab' = [tab EXCEPT ![t].phase = "refused"]
  /\ UNCHANGED <<now, server, stored, login, logout, people>>

\* refresh_session: retire, _issue_tokens, commit. retire compares the expiry loaded by get_valid
ServerRotatesToken(t) ==
  /\ tab[t].phase = "valid" /\ issued < MaxToken
  /\ LET old == tab[t].sent
         new == issued + 1
         deadline == now + Grace
     IN /\ issued' = new
        /\ expiresAt' = [expiresAt EXCEPT
             ![old] = IF tab[t].rowExpiry > deadline THEN deadline ELSE @,
             ![new] = Forever]
        /\ rotatedAt' = [rotatedAt EXCEPT ![old] = IF @ = Forever THEN now ELSE @]
        /\ loginOf' = [loginOf EXCEPT ![new] = loginOf[old]]
        /\ tab' = [tab EXCEPT ![t].phase = "granted", ![t].answer = new]
  /\ UNCHANGED <<now, revoked, stored, login, logout, people>>

\* doRefresh: the answer is 200, both tokens are stored
TabStoresNewToken(t) ==
  /\ tab[t].phase = "granted"
  /\ stored' = IF AppliesAnswer(t) THEN tab[t].answer ELSE stored
  /\ tab' = [tab EXCEPT ![t] = IdleTab]
  /\ UNCHANGED <<now, server, login, logout, people>>

\* doRefresh catch: 401 or 403 clears both tokens
TabDropsTokens(t) ==
  /\ tab[t].phase = "refused"
  /\ stored' = IF AppliesAnswer(t) THEN None ELSE stored
  /\ tab' = [tab EXCEPT ![t] = IdleTab]
  /\ UNCHANGED <<now, server, login, logout, people>>

\* doRefresh catch: network error, 429 or 5xx before the server changed anything. Tokens stay
TabKeepsTokensOnError(t) ==
  /\ tab[t].phase = "sent"
  /\ tab' = [tab EXCEPT ![t] = IdleTab]
  /\ UNCHANGED <<now, server, stored, login, logout, people>>

\* doRefresh catch: the server rotated the token but the answer never arrived. Tokens stay
AnswerIsLost(t) ==
  /\ SlowNetwork
  /\ tab[t].phase = "granted"
  /\ tab' = [tab EXCEPT ![t] = IdleTab]
  /\ UNCHANGED <<now, server, stored, login, logout, people>>

\* auth.ts logout, up to the POST
PersonPressesLogout ==
  /\ person # None /\ stored # None /\ logout.phase = "idle"
  /\ RefreshOverlapsLogout \/ NoRefresh
  /\ logout' = [phase |-> "sent", sent |-> stored]
  /\ UNCHANGED <<now, server, stored, tab, login, people>>

\* use case logout: get_valid. A token that is not valid is left alone and the answer is still 204
ServerLooksUpLogout ==
  /\ logout.phase = "sent"
  /\ logout' = [logout EXCEPT !.phase = IF Accepted(logout.sent) THEN "valid" ELSE "answered"]
  /\ UNCHANGED <<now, server, stored, tab, login, people>>

\* use case logout: revoke, commit
ServerRevokesToken ==
  /\ logout.phase = "valid"
  /\ revoked' = [revoked EXCEPT ![logout.sent] = TRUE]
  /\ logout' = [logout EXCEPT !.phase = "answered"]
  /\ UNCHANGED <<now, issued, expiresAt, loginOf, rotatedAt, stored, tab, login, people>>

\* auth.ts logout, after the POST: clear both tokens, _setUser(null)
BrowserLogsOut ==
  /\ logout.phase = "answered"
  /\ stored' = None
  /\ person' = None
  /\ loggedOut' = loggedOut \cup {person}
  /\ loggedOutTokens' = loggedOutTokens \cup {logout.sent}
  /\ logout' = IdleLogout
  /\ UNCHANGED <<now, server, tab, login, logins>>

\* Half a grace window passes, never between get_valid and commit of one refresh
TimePasses ==
  /\ now < MaxNow
  /\ \A t \in Tabs : tab[t].phase # "valid"
  /\ SlowNetwork \/ NoRefresh
  /\ now' = now + 1
  /\ UNCHANGED <<server, stored, tab, login, logout, people>>

Next ==
  \/ ServerSignsIn
  \/ BrowserSignsIn
  \/ \E t \in Tabs : TabSendsRefresh(t)
  \/ \E t \in Tabs : ServerLooksUpToken(t)
  \/ \E t \in Tabs : ServerRotatesToken(t)
  \/ \E t \in Tabs : TabStoresNewToken(t)
  \/ \E t \in Tabs : TabDropsTokens(t)
  \/ \E t \in Tabs : TabKeepsTokensOnError(t)
  \/ \E t \in Tabs : AnswerIsLost(t)
  \/ PersonPressesLogout
  \/ ServerLooksUpLogout
  \/ ServerRevokesToken
  \/ BrowserLogsOut
  \/ TimePasses

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* Signed in until you log out: the browser still holds a token.
StaysSignedIn == person # None /\ logout.phase = "idle" => stored # None

\* Logged out once you do: the browser holds no token until someone signs in.
StaysSignedOut == person = None => stored = None

\* The stored token belongs to the sign-in that is active.
OwnSession == person # None /\ stored # None => loginOf[stored] = person

\* A token that was exchanged stops working when the grace window ends.
OldTokenDies ==
  \A k \in Tokens : rotatedAt[k] # Forever /\ Accepted(k) => now < rotatedAt[k] + Grace

\* The token the browser held when logout was pressed never works again.
LoggedOutTokenDies == \A k \in loggedOutTokens : ~Accepted(k)

\* After a logout no token of that sign-in works.
LogoutEndsSession == \A k \in Tokens : loginOf[k] \in loggedOut => ~Accepted(k)
=============================================================================
