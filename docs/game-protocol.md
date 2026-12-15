# Game Protocol

The schemas in `packages/shared-contracts` are the source of truth. This page is a map of them.
Every inbound payload is validated with Zod on the host. Strict objects reject unknown fields.

## HTTP (JSON only)

Errors use the shape `{ "error": { "code": ErrorCode, "message": string } }`, with these codes:
`bad_request` 400, `unauthenticated` 401, `forbidden` 403, `not_found` 404,
`conflict` / `game_full` / `invalid_state` 409, `rate_limited` 429, `internal` 500.

| Method & path | Auth | Body → Response |
|---|---|---|
| `GET /api/health` | none | `{ ok }` |
| `GET /api/auth/config` | none | `{ devAuthEnabled, adminOnlyCreate }` |
| `POST /api/auth/dev-login` | none (dev only) | `{ displayName }` → `Me`, sets `cc_session`. 403 for the admin's name |
| `POST /api/auth/admin-login` | none | `{ name, password }` → `Me` (`isAdmin: true`), sets `cc_session`; 401 if wrong |
| `GET /api/admin/status` / `POST /api/admin/password` | cookie, admin | `AdminStatus` `{ name, isDefault }` / `{ current, next }` (8+ characters) → `AdminStatus`; 403 if the current password is wrong |
| `GET /api/auth/me` | cookie | `Me` `{ id, displayName, isAdmin }` |
| `POST /api/auth/logout` | cookie | `{ ok }` |
| `POST /api/games` | cookie (admin, when `adminOnlyCreate`) | `{ name, maxPlayers? }` → `GameSummary` (201); 403 for players when only the admin creates |
| `GET /api/games` | cookie | Open lobby games plus every game you belong to, past ones (`finished`, `closed`) included; the home page shows those under **Past games**. The admin gets every game. Removed games never appear |
| `DELETE /api/games/:id` | cookie, admin | Removes any game, whoever created it. A game still open or in play is closed first (`game.closed {reason: 'removed-by-admin'}`, open agent tasks cancelled). Then `removed_at` is set and `game.removed` appended: the game leaves every list, and its page and actions give 404. Its history stays in the database → `{ ok }` |
| `GET /api/games/:id` | cookie | `GameSummary` |
| `POST /api/games/:id/join` / `leave` / `start` | cookie | `GameSummary` / `{ ok }` / `GameSummary` |
| `GET /api/events` / `POST /api/events` | cookie (creating: admin, when `adminOnlyCreate`) | Events ([events-plan.md](events-plan.md)): open and your own (the admin: every event; removed ones never) / `{ name, gameType, crewSize?, hostPlays? }` → `EventView` (201) |
| `DELETE /api/events/:id` | cookie, admin | Removes any event with all its crews' games (each removed as above; a running event is closed first) → `{ ok }` |
| `GET /api/events/:id` | cookie | `EventView`: members, crews (with each crew's game and live `standing`, `rank`), your crew and game |
| `POST /api/events/:id/join` / `leave` | cookie | Before the start; up to 40 people → `EventView` |
| `POST /api/events/:id/split` / `move` / `start` / `end` | cookie, event host | Split: random balanced crews within the game's limits. Move `{ userId, crew }`. Start: one game per crew, same seed, all started (409 if someone has no crew or a crew is too small or big). End: closes every crew game → `EventView` |
| `POST /api/games/:id/close` | cookie, host | Ends a game that is open or in play: status `closed`, event `game.closed {reason: 'ended-by-host'}`, open agent tasks cancelled, later actions and briefings get 409. 409 if it is already over → `GameSummary` |
| `GET /api/bridges/status` | cookie | Your own agent's `AgentStatusSummary`, outside any game (the home page's "Your field agent") |
| `POST /api/bridges/pairing-codes` | cookie | `{ code: "ABCD-2345", expiresAt }` (201) |
| `POST /api/bridges/pair` | pairing code | `{ code, bridgeName }` → `{ bridgeId, token, displayName }` (201) |
| `GET /api/bridges` | cookie | `BridgeInfo[]` (own, unrevoked) |
| `DELETE /api/bridges/:id` | cookie | `{ ok }`, and disconnects the bridge |
| `POST /api/games/:id/survey` | cookie, host | `{ batchId, taskCount }` (201) |
| `GET /api/games/:id/tasks/mine` | cookie, member | `PlayerTaskView[]` (own tasks only) |
| `POST /api/games/:id/tasks/:taskId/manual` | cookie, owner | `SiteSurveyResult` → `PlayerTaskView` |
| `POST /api/games/:id/tasks/:taskId/share` | cookie, owner | `SharedFinding` (idempotent) |
| `GET /api/games/:id/findings` | cookie, member | `SharedFinding[]` |
| `GET /api/games/:id/ai-usage` | cookie, member | `GameAiUsage`: total, OMEGA's seat(s), each player's own agent (tokens, estimated USD) |
| `GET /api/games/:id/state` | cookie, member | `{ crew: CrewView, me: PrivateView }`; 404 before launch |
| `POST /api/games/:id/actions` | cookie, member | `GameAction` → `{ outcome: 'applied' \| 'duplicate', crew: CrewView }` |
| `POST /api/games/:id/agent/briefing` | cookie, member, agent ready | `{ question? }` → `PlayerTaskView` (201). 409 without a ready agent or while one is running; 429 after 3 per day |
| `GET /api/games/:id/summary` | cookie, member | `GameSummaryView` (result, days, decisions, story, per-player contributions) |
| `POST /api/games/:id/feedback` | cookie, member | `{ fun, difficulty, collaboration: 1–5, comment? }` (upsert per player) |

State-changing requests that carry the session cookie must send an allowed `Origin` header.

## Socket.IO `/play` (browsers)

The handshake requires the `cc_session` cookie and an allowed `Origin`. On connect, the socket joins
`user:<id>`.

| Direction | Event | Payload |
|---|---|---|
| C→S | `lobby:watch` | `{ gameId }`, ack `Ack<LobbySnapshot>`. Members only. Joins room `game:<id>` and marks presence. |
| C→S | `lobby:unwatch` | `{ gameId }` |
| S→C | `lobby:state` | `LobbySnapshot`, the full state on every change |
| S→C | `games:changed` | none. Refetch `GET /api/games`. |
| S→C | `task:update` | `PlayerTaskView`, sent **only** to the owner (`user:<id>`) |
| S→C | `finding:shared` | `SharedFinding`, sent to `game:<id>` |
| S→C | `ai:usage` | `GameAiUsage`, sent to `game:<id>` whenever a task's usage is recorded |
| S→C | `game:state` | `CrewView` after every applied game action (clients ignore lower `version`s) |

Clients re-send `lobby:watch` after every reconnect and receive a fresh snapshot.

## Socket.IO `/bridge` (agent bridges)

The handshake requires `auth: { token }` (the bearer token from pairing). Connect errors:
`unauthenticated`. Each player has one live bridge; a newer connection supersedes the older one.

| Direction | Event | Payload |
|---|---|---|
| S→C | `bridge:welcome` | `{ bridgeId, displayName }` |
| C→S | `bridge:status` | `AgentStatus { providerId, available, detail }`. Tasks are delivered only while `available`. |
| S→C | `task:assign` | `AgentTask` |
| S→C | `task:cancel` | `{ taskId, reason }` |
| C→S | `task:result` | `AgentResult` (optional `usage`: `AgentUsage` {model, input/output/cache read/cache write tokens, costUsd, costBasis}, strict and bounded), ack `{ outcome: 'accepted' \| 'duplicate' \| 'rejected', reason? }`. Usage is stored once per task, even for a late, duplicate or invalid answer. |
| S→C | `bridge:closing` | `{ reason: 'revoked' \| 'superseded' }` |

### Task lifecycle

```text
pending ──deliver──► assigned ──valid result──► completed (final)
   │                    │ ├─invalid/failed result──► failed ──manual──► completed
   │                    │ └─deadline+5s──► timed_out ──late valid result / manual──► completed
   └──────────────manual answer──────────────────────────────────────► completed
```

* `deadline` = first delivery + 45 s. Re-deliveries keep the original deadline.
* Results are applied with a conditional update (`status NOT IN (completed, cancelled)`), so
  duplicates and late arrivals can never create a second contribution.
* Results must match the task type's schema (`site-survey`: `summary` ≤ 600 chars, 1–5 `findings`
  ≤ 200 chars each, `confidence` low/medium/high; no extra fields) and be ≤ 8 KB as JSON.

## Game actions (Phase 3)

Every action carries a client-generated `actionId` (UUID). A repeated `actionId` returns
`duplicate` and changes nothing.

| `type` | Fields | Rules |
|---|---|---|
| `share-clue` | `clueId` | Must be one of your role's clues for the current challenge, not already shared |
| `propose` | `choices: { slotId: optionId }` | One valid option for every decision slot, no extra keys. Replaces your previous proposal and drops its votes. The `actionId` becomes the `proposalId`. |
| `vote` | `proposalId` | Only once the intel requirement is met (enough survivors, including the required roles, have shared). One vote per survivor; you can change it. A majority (`floor(n/2)+1`) resolves the challenge. |
| `ready` | — | Only in `debrief`. When a majority is ready, night falls (upkeep) and the next day's challenge starts. |

Phases: `challenge` → `debrief` → (ready) → next day's `challenge` … → `victory` or `defeat`.
Defeat happens when health, oxygen, food or water reaches 0 (after an outcome or overnight), or when
the day-7 escape fails.

### Agent task types

| `taskType` | Created by | Result schema | Notes |
|---|---|---|---|
| `site-survey` | host's "Send scanners out" | `FieldReport` `{summary, findings[1-5], confidence}` | manual fallback allowed |
| `role-briefing` | player's "Ask my agent" | `FieldReport` | context = today's challenge + **only that player's clues** (+ optional question) |
| `narrate-event` | World Director, after each day | `NarrationResult` `{narrative ≤ 600}` | sent to one ready player's agent (rotating daily). Text only: on failure or timeout the built-in text stays. |

Errors: `400` for a malformed or illegal action, `403` for a non-member, `409` when the phase or
intel rules forbid it (voting locked, challenge over), and `409 conflict` on a concurrent write
(retry).

`CrewView` is safe for everyone: resources, crew with roles, slots, shared clues, proposals and
votes, intel progress, and the outcome. `PrivateView` (your role and **all** your clues, shared or
not) is only returned to its owner.

## OMEGA (`gameType: "omega"`)

Create with `POST /api/games {name, gameType: "omega"}`. The same `/state`, `/actions` and `/summary`
routes apply. `GET /state` returns `{view: OmegaView, me: OmegaPrivateView}`, and changes are pushed
as `omega:state` (`OmegaView`) on `/play`. `OmegaView.version` increases with every change, so
clients drop pushes older than what they already have. `OmegaView.omega.theme` is the look OMEGA
picked (`ice`, `neon`, `jungle`, `deep-sea`, `desert`, `orbital`; a required field of
`OmegaScenario`, `neon` for games written before themes existed). It is visual only. For OMEGA games the lobby snapshot also
carries `omegaLink`: `{userId, displayName, simulated}` (`simulated` = the `mock` provider, no AI) of the agent that would play OMEGA right now, or
`null` when none can (the built-in scenario will be used).

| `type` | Fields | Rules |
|---|---|---|
| `decide` | `step`, `text` (3–300 chars) | Only in `investigation` while OMEGA's link is up (`freeTextAllowed`). Moves to `deliberation` until OMEGA answers. |
| `choose` | `step`, `optionId` `a`/`b`/`c` | Only when `freeTextAllowed` is false (no AI). Resolves at once with the option's secret tier. |
| `confront` | `step`, `candidateId` `a`/`b`/`c` | Only in `confrontation`. The core wins; a decoy costs +3 and leaves one more try. |
| `share-intel` | — | Pins your role's intel for this round to the team board, once per round. |

`step` is `OmegaView.step` as the player saw it (the number of team decisions so far). If someone
decided first, a stale `step` gets `409` instead of landing on a challenge its sender never saw.

Phases: `genesis` (OMEGA writing) → `investigation` ⇄ `deliberation` (OMEGA judging) … →
`confrontation` → `victory` or `defeat`. Meter, tiers and the opportunity round:
[omega-plan.md](omega-plan.md#rules-deterministic).

`OmegaView` never contains OMEGA's objective, strategy, core, unfound weaknesses, criteria,
solutions or option tiers; `dossier` reveals them once the game is over. `OmegaPrivateView` holds
your role, your partners (5–8 players) and this round's intel.

### OMEGA task types

| `taskType` | Sent to | Result | Limits |
|---|---|---|---|
| `omega-genesis` | a bridge on the server's machine (only) | `OmegaScenario`, then the fairness contract | 180 s, 24 KB |
| `omega-turn` | a bridge on the server's machine (only) | `OmegaTurnResult` `{criteriaMet, assessment, reaction, adaptation, nextChallenge}` | 90 s, 12 KB |

Each request carries OMEGA's complete stored state, so a retry or a restart continues the same
OMEGA. OMEGA tasks never appear in their bridge owner's task list or `task:update` events. An
invalid answer counts as a failed attempt: one retry on the same bridge, then the fallback.

In OMEGA, `POST /api/games/:id/agent/briefing {question?}` sends a `role-briefing` task to the
player's **own** bridge with the round's public challenge text, their own intel, the team board
and the weaknesses found. Two per player per round (`429` after that), one at a time (`409`).
The title is `Briefing: Round <n> · <challenge title>`; a shared report arrives as
`finding:shared` and shows on the team board.

## Engine Room Panic (`gameType: "engine-room"`)

Rules and plan: [engine-room-plan.md](engine-room-plan.md). Same `/state`, `/actions` and `/summary`
routes as the other games.

* `GET /api/games/:id/state` → `{ view: EngineView, me: EnginePrivateView }`. `me` is your own panel
  and your current order, and nobody else's.
* `POST /api/games/:id/actions` takes an `EngineAction` and returns `{ outcome, view, me }`:
  * `{type:'set', controlId, value}` sets a control on your own panel (a button press is `1`);
  * `{type:'ready'}` before the first shift;
  * `{type:'vote', repair: 'patch' | 'clocks' | 'spare'}` between later shifts (the workshop).
    Voting counts as ready; `ready` without a vote gets 409 there;
  * `{type:'pause'}` and `{type:'resume'}` (anyone).
  Every action carries an `actionId`, so a retry is applied once. 400 for a control that isn't
  yours or a value it can't take. 409 outside a running shift or while paused.
* `POST /api/games/:id/agent/briefing` returns 409: there is no agent help in this game.
* **The voyage task.** At start the host sends one `engine-voyage` task (150 s, 16 KB) to a bridge
  on the server's own machine; the result must pass `EngineAiVoyage`. One retry on an invalid
  answer; the built-in voyage if it fails again or shift 1 ends first. Hidden from the bridge
  owner's task list, counted in the AI usage panel as the host's AI.
* Socket pushes:
  * `engine:state` (`EngineView`) goes to the game room. It holds hull, progress, crew timers
    without order texts, the captain's line, the workshop vote (`workshop`), the emergency
    (`emergency`: alarm text, time left, fixed / total), repairs in force (`boosts`) and where
    the voyage comes from (`design`: `waiting`, `designing`, `ai` or `library`, plus whose seat).
  * `engine:me` (`{gameId, version, serverNow, me}`) goes only to that player's own sockets. Its
    order has a `kind` (`normal`, `two-hander`, `static`); `emergencyLeft` counts the player's own
    controls still to fix during an emergency.
* **Timers** are sent as `remainingMs` and `totalMs`, and count down on each laptop from the moment
  they arrive, so laptop clocks don't matter. While paused, they stand still.
* **Events**: `engine.world.created`, `engine.panels.dealt`, `engine.ready`,
  `engine.countdown.started`, `engine.shift.started`, `engine.order.issued` / `done` / `missed` /
  `withdrawn`, `engine.control.set`, `engine.stray`, `engine.shift.cleared`, `engine.paused`,
  `engine.resumed`, `engine.voyage.requested` / `installed` / `failed`, `engine.vote`, `engine.repair.applied`,
  `engine.spare.used`, `engine.emergency.started` / `handled` / `failed`, `engine.ended`.

## The Interrogation (`gameType: "interrogation"`)

Plan: [interrogation-plan.md](interrogation-plan.md). Same `/state`, `/actions` and `/summary` routes.

* `GET /api/games/:id/state` → `{ view: InterrogationView, me: InterrogationPrivateView }`. `me.hand`
  is your own evidence cards; the view only shows how many cards each player holds. The truth
  (culprit, motive, secrets, solution) is only in `view.outcome`, after the accusation.
  `view.phase` is `case` while the host's AI writes the case; `view.caseSource` (`ai` or
  `library`), `view.aiMode` (typed questions on) and `view.aiSeat` (whose AI) say who plays.
* `POST /api/games/:id/actions` takes an `InterrogationAction`:
  * `{type:'ask', suspectId, topic | question, evidenceId?}`: a topic (`alibi`, `incident`,
    `others`, answered at once with pre-written lines) or, while `aiMode`, a typed question (the
    host's AI answers; `answer` is null until then, one question at a time); optionally show one
    of your cards or a board card. Uses one of the round's questions (2 per player, pooled).
  * `{type:'share', evidenceId}`: from your hand to the team board.
  * `{type:'end-round', round}`: anyone; the round number guards against double clicks. After
    round 3: the accusation.
  * `{type:'propose', suspectId, motiveId, evidenceIds: [a, b]}` and `{type:'confirm', proposalId}`:
    half the crew (rounded up) must agree; then the server judges (0–3 stars). Also allowed during
    the interviews ("accuse now"): agreement ends them. Refused while a question waits for its
    answer. A new proposal replaces the old one and its agreements.
* Socket pushes: `interrogation:state` (shared view) to the game room; `interrogation:me` (your
  cards) to your own sockets only.
* Events: `interrogation.world.created`, `case.requested` / `rejected` / `installed`,
  `question.asked` / `requested` / `answered` / `dropped`, `evidence.shared`, `round.ended`,
  `accusation.proposed` / `confirmed`, `mode.topics`, `ended` (all prefixed `interrogation.`).
* Host-AI tasks (only to a bridge on the server's machine, hidden from its owner):
  `interrogation-case` (180 s, 24 KB, result `InterrogationCase`, then `caseProblems`) and
  `interrogation-answer` (45 s, 4 KB, result `SuspectAnswer`). See the plan for the context each
  one gets.

## Launch Night (`gameType: "launch-night"`)

Plan: [launch-night-plan.md](launch-night-plan.md). Same `/state`, `/actions` and `/summary`
routes, and the same shape as Engine Room Panic.

* `GET /api/games/:id/state` → `{ view: LaunchView, me: LaunchPrivateView }`. `me` is yours only:
  your `role`, your `panel` (controls with `kind` `button`, `switch` (a flag, OFF/ON), `dial`
  (replicas 0–4), `lever` (a slider, LOW/MID/HIGH) or `selector`, and their `labels`), your
  `order` (`kind` `normal` or `merge`, its text, `remainingMs`, `totalMs`) and `stormLeft`. The
  view never holds control names or order texts. `view.product` is `null` during Act 1 (the code
  freeze) and is revealed at the first stand-up; `view.speaker` is the on-call lead, then the
  product's CTO. Phases: `between` → `countdown` → `running` → … → `victory` or `defeat`.
* `POST /api/games/:id/actions` takes a `LaunchAction`, each with an `actionId` (a retry is
  applied once):
  * `{type:'set', controlId, value}`: a control on your own panel (a button press is value 1). A
    change no order or pager storm wants costs 1 uptime.
  * `{type:'ready'}`: before Act 1.
  * `{type:'vote', option}`: at a stand-up (before acts 2–4), `hotfix`, `pushback` or `intern`.
    Voting means you're ready; when everyone online is ready the most votes win.
  * `{type:'pause'}` / `{type:'resume'}`.
* Socket pushes: `launch:state` (the view) to the game room; `launch:me` (`{gameId, version,
  serverNow, me}`) to each player's own room only.
* `view.incident` appears when the Act 3 incident starts: `status` (`active`, `resolved`),
  `title`, `symptom`, `openMs`, the latest `hint`, the code-freeze `changeLog` (`{who, flag,
  value}`) and, once resolved, the `cause`. `view.design` is where acts 2–4 come from (`waiting`,
  `designing`, `ai`, `library`). `view.postmortem` appears at the end: the template at once
  (`source: 'template'`, `writing: true` while the host's AI works on it), then the AI's version.
* Host-AI tasks (only a bridge on the server machine): `launch-product` (150 s, 24 KB; result
  `LaunchAiProduct`) and `launch-postmortem` (45 s, 6 KB; result `LaunchPostmortem`).

## 3 AM Incident (`gameType: "incident"`)

Plan: [incident-plan.md](incident-plan.md). Same `/state`, `/actions` and `/summary` routes.

* `GET /api/games/:id/state` → `{ view: IncidentView, me: IncidentPrivateView }`. `me` has your
  roles and tonight's clues for them (with `shared`), and the fix or finding you back. In the
  view, `current` is tonight: the symptom, the change log (time, author, what), `startedAt` and
  `penalty` (the browser counts users affected on with `usersAffected(now - startedAt) +
  penalty`), the fixes on the table, the clues shared to the board and the pages left. The
  `transcript` holds every question of the week. After each night `nightsDone[]` reveals the
  cause and the odd detail; `weekBoard` lists what the post-mortem can cite. Phases: `week` →
  `page` → `night` → `debrief` → `page` (night 2) … → `postmortem` → `done`.
* `POST /api/games/:id/actions` takes an `IncidentAction`, each with an `actionId` and the 1-based
  `night`:
  * `{type:'ready'}`: at the page (everyone ready starts the counter; otherwise after 45 s) and
    the debrief (everyone ready, or 60 s).
  * `{type:'share', clue}`: one of your clues onto the board.
  * `{type:'ask', staff, topic:'tonight'|'clue', clue?, question?}`: page a member of staff (2
    pages per player per night, pooled). A clue must be yours or on the board; if it catches them
    out they admit something (`admitted`), otherwise they shrug. With the host's AI
    (`view.aiAnswers`) the page may carry a typed `question` (2–200 characters): it waits in
    `view.pending` (`{staff, askedBy}`; one at a time per crew) until the AI answers as that
    member of staff; the exchange then has the `question`. Whether it counts as an admission is
    the game's rule, not the AI's. If the AI can't answer (one retry), the pre-written answer is
    used and `aiAnswers` turns off for the rest of the week.
  * `{type:'skip'}` (night 1): the game's creator only, while `phase` is `week`: stop waiting for
    the host's AI and play a built-in week.
  * `{type:'propose', system, action, change|null}`: a fix; `{type:'agree', proposal}` backs one.
    Half the crew (rounded up) applies it: the right system and action end the night (the right
    change too: 80% of the users), anything else adds 6,000 users; a third wrong fix or 10
    minutes and the CTO fixes it.
  * `{type:'find', culprit, motive, evidence:[id, id]}` in the post-mortem (evidence from
    `weekBoard`), backed with `agree` like a fix. The server judges it.
* The week: in phase `week` the host's AI is writing it (`view.writing`, `view.aiSeat` is whose
  seat); `view.deadline` is when the wait ends (3 minutes) and a built-in week comes in.
  `view.source` is `ai` or `library`. In an event only the lead crew asks; the other crews wait
  (`writing` false) and take the lead crew's week, AI-written or built-in; only the lead crew's
  creator can skip.
* Host AI tasks (to the bridge on the server's machine only, hidden from its owner):
  `incident-week` (170 s, 40 KB, result `IncidentWeek`, which must also pass `weekProblems`;
  context: a product idea, the roles, actions and motives, `avoidCompanies`) and
  `incident-answer` (40 s, 4 KB, result `IncidentStaffAnswer` = `{answer}`; context: the company,
  the systems, tonight's symptom and change log, the member of staff (name, job, personality,
  `story`, and only for the culprit `secret`), colleagues' names and jobs, their own last answers,
  the clue shown, `admission` when that clue catches them out, and `crewQuestion`).
* Socket pushes: `incident:state` (the view) to the game room; `incident:me` to each player's own
  room only.

## Ship It (`gameType: "ship-it"`)

Plan: [ship-it-plan.md](ship-it-plan.md). Same `/state`, `/actions` and `/summary` routes.

* `GET /api/games/:id/state` → `{ view: ShipItView, me: ShipItPrivateView }`. The view has the
  startup, the five `meters`, `target`, this sprint's `capacity` and `used`, the `event` (with its
  `effects`, a dilemma's `yes`/`no` and `votes`), the `board` (each card's `cost`, the `effects` it
  claims, its `shortcut` cost and what it skips, `defuses` for refactors, `extra` for an
  opportunity's card), the `plan`, who pressed `ship`, the `wall` of sticky notes (titles only),
  the `last` sprint's result (every change with its reason, notes that went off or were defused,
  a check-in), the `history` of meters, and the `outcome`. `me` holds what your roles see: `cards`
  (the true numbers of cards on the board for your roles), and for the CEO `nextCheckin` and
  `forecast`, the CTO `notes` (with `inSprints`), Growth `nextEvent`, Support `trouble`; the rest
  are null. Phases: `startup` → `news` → `plan` → `result` → `news` (next sprint) … → `done`.
* `POST /api/games/:id/actions` takes a `ShipItAction`, each with an `actionId` and the 1-based
  `sprint`:
  * `{type:'ready'}`: at the news (everyone ready, or 30 s) and the result (everyone, or 30 s).
  * `{type:'vote', choice:'yes'|'no'}`: a dilemma in the news; most votes win, a tie is a no.
  * `{type:'plan', card, mode:'proper'|'shortcut'|null}`: put a card in the sprint or take it
    out; refused over capacity or for a card that can't be shortcut. Any change releases
    everyone's Ship it.
  * `{type:'ship', on}`: half the crew (rounded up) pressing it ships the sprint; otherwise the
    2-minute timer does.
  * `{type:'skip'}` (sprint 1): the game's creator only, while `phase` is `startup`: stop waiting
    for the host's AI and play a built-in startup.
* The startup: in phase `startup` the host's AI is founding it (`view.writing`, `view.aiSeat`);
  `view.deadline` is when the wait ends (3 minutes) and a built-in one comes in. `view.source` is
  `ai` or `library`. In an event only the lead crew asks; the other crews wait and take the lead
  crew's startup; only the lead crew's creator can skip. At the end `view.epilogue` is the Demo Day story (`headline`, `story`,
  `whereNow`, `source` `ai` or `template`); it is null while the host's AI is still writing it.
* Host AI tasks (to the bridge on the server's machine only, hidden from its owner):
  `shipit-startup` (170 s, 32 KB, result `ShipItStartup`, which must also pass `startupProblems`;
  context: a product idea, `avoidCompanies`) and `shipit-epilogue` (45 s, 6 KB, quick model, result
  `ShipItEpilogue`; context: the game's facts, no player names).
* Socket pushes: `shipit:state` (the view) to the game room; `shipit:me` to each player's own
  room only.

## Spec Telephone (`gameType: "spec-telephone"`)

Plan: [spec-telephone-plan.md](spec-telephone-plan.md). Same `/state`, `/actions` and `/summary`
routes.

* `GET /api/games/:id/state` → `{ view: SpecView, me: SpecPrivateView }`. `me.job` is your job in
  the current step, yours only: `step` (`spec`, `design`, `build`, `qa`), `screen`, `title`, and
  only what that step may see: `request` (PM and QA), `spec` (Designer), `sketch` (Developer),
  `built` (QA), plus `before` (the screen as it stood before this sprint), `specMaxChars`, `fixes`
  and `submitted`. During the steps `view.screens[]` says only who works on what and `done`. At the
  demo `view.reveals[]` holds each shown screen's whole chain (request, spec, sketch, build, fixes,
  `checks`, scores, the client's `reaction`); finished sprints are in `view.history[]`. Phases:
  `client` → `kickoff` → `spec` → `design` → `build` → `qa` → `demo` → `retro` → `kickoff` (sprint
  2) … → `demo` (sprint 3) → `done`.
* `POST /api/games/:id/actions` takes a `SpecAction`, each with an `actionId` and the 1-based
  `sprint` (stale clicks are refused):
  * `{type:'ready'}`: at the kickoff; everyone ready starts the PM step.
  * `{type:'spec', screen, text}` (at most 200 characters, 400 with the *Longer specs* boost),
    `{type:'sketch', screen, strokes}` (at most 150 strokes and 2,400 points; a stroke is `{c:
    colour 0–7, w: 0–1, p: [x, y, …]}` inside the 240 × 420 frame), `{type:'build', screen,
    widgets}` (at most 6, top to bottom: `{kind, color, icon|null, label}`), `{type:'fix', screen,
    fixes}` (at most 2, or 3 with the boost: `kind`, `color`, `icon`, `label`, `move` to
    `top`/`bottom`, `remove`, each on a `widget` index, applied in order). Only for the screen
    that is yours in that step, once. Everyone in → the next step; at the deadline missing work
    becomes an empty spec, a blank sketch, the screen unchanged or no fixes.
  * `{type:'next', screen}`: at the demo, on to the next screen (the screen showing, so a double
    click moves once). Each screen also moves on after 25 s.
  * `{type:'vote', option}`: at the retro (`whiteboard`, `pairing`, `qa`, `specs`; three are on
    the board). Voting again changes your vote; all in, or 45 s, and the most votes win (a tie
    goes to the first option on the board).
  * `{type:'veil', screen}`: the game's creator only, a sketch that has been shown.
  * `{type:'skip'}` (sprint 1): the game's creator only, while `phase` is `client`: stop waiting
    for the host's AI and bring in a built-in client. In an event only the lead crew can skip;
    the other crews wait for the lead's client (409 otherwise).
* The client: in phase `client` the host's AI is writing it (`view.writing`, `view.aiSeat` is whose
  seat); `view.deadline` is when the wait ends (90 s) and a built-in client walks in.
  `view.source` is `ai` or `library`. `view.aiLines` is true when this sprint's notes and email
  came from the host's AI.
* Host AI tasks (to the bridge on the server's machine only, hidden from its owner):
  `spec-client` (85 s, 24 KB, result `SpecClient` with a screen per player; context: a business
  idea, `screens`, `kindWords`, `avoidCompanies`) and `spec-sprint` (60 s, 12 KB, result
  `SpecAiSprint` = `{email, lines: [{screen, req, line}]}`; asked when each demo of sprints 1 and
  2 starts; context: the client, `voiceSamples`, `lastDemo` scores, and per screen the `items` the
  game planned: `{req, what: unmet|changed|new, requirement, old?, mustMention, kindWords}`).
  Notes that arrive after the next sprint's PM step has started are too late.
* Socket pushes: `spec:state` (the view) to the game room; `spec:me` (`{gameId, version, me}`) to
  each player's own room only.
* Scoring is the game's: each requirement is paired with at most one widget (the best pairing),
  scores the share of its attributes matched, and unpaired widgets count half a requirement each.
  The client's mood per sprint is the average screen score; stars from the average mood (90 %,
  75 %, 55 %); one or more stars is a win.

## Creature Lab (`gameType: "creature-lab"`)

Plan: [creature-lab-plan.md](creature-lab-plan.md). Same `/state`, `/actions` and `/summary` routes.

* `GET /api/games/:id/state` → `{ view: CreatureView, me: CreaturePrivateView }`. `me` has your
  part, your secret word and the drawing you handed in. In the view, drawings are `null` until
  the decode starts, and the decode list (`options`: real words and decoys, shuffled) doesn't say
  which word is whose; a part's word appears in `parts[].result` once it is decoded.
  `view.deadline` (with `view.serverNow` to correct the client's clock) is when the drawing time,
  the current spotlight stage or the finale's stage ends. Phases: `commission` → `drawing` →
  `decode` → `review` → `drawing` (creature 2, `round: 'hybrid'`, `hybrid: "pirate"`) → `decode`
  → `interview` → `done`. `history[]` holds each decoded creature with its `guide`;
  `outcome.verdict` holds the interview's letter.
* `GET /api/creature-lab/gallery` → `CreatureGalleryItem[]`: creatures from Creature Lab games
  you played in, newest first.
* `POST /api/games/:id/actions` takes a `CreatureAction` (each with `creature`, the 1-based
  creature number, which guards against stale clicks):
  * `{type:'draw', strokes}`: hand in your part once. A drawing is at most 120 strokes and 2,000
    points; each stroke is `{c: colour 0–7, w: width 0–1, p: [x, y, …]}` with whole numbers from 0
    to 300. All in → the decode starts; at the deadline missing parts become empty stumps.
  * `{type:'pin', part, optionId}`: only for the part in the spotlight, never your own. The same
    word again means you agree; another word replaces it. Half the non-artists (rounded up) lock
    it; at the deadline the pinned word (or nothing) counts. The answer shows for 4 s, then the
    next part.
  * `{type:'react', part, reaction}`: the artist of the spotlight part only (`warmer`, `colder`,
    `agony`), at most one every 1.2 s.
  * `{type:'next'}`: after a creature is decoded, on to the next one.
  * Finale (`phase: 'interview'`, `view.interview.stage`): `{type:'apply', pick}` (anyone, the
    first pick counts), `{type:'answer', text}` (once, at most 200 characters; `me.question` is
    yours), `{type:'vote', userId}` (not your own answer with three or more players; voting again
    changes your vote). Answers are in `view.interview.answers` only during the vote.
  * `{type:'veil', part}` (with the creature's number): the game's creator only (`view.hostId`).
* Stars: 0–3 from the share of parts decoded (85 %, 60 %, 35 %); one or more stars is a win.
* Socket pushes: `creature:state` (shared view) to the game room; `creature:me` (your word and
  drawing) to your own sockets only.
* Events: `creature.world.created`, `commission.installed` / `rejected`, `drawing.started` /
  `submitted`, `decode.started`, `spotlight.started`, `word.pinned`, `part.decoded`,
  `part.veiled`, `reaction`, `finished`, `interview.started` / `applied` / `answered` /
  `voting` / `voted`, `verdict.written`, `resumed` (after a host restart), `ended` (all
  prefixed `creature.`), plus `commission.requested` / `skipped`, `guide.requested`,
  `verdict.requested`.
* `{type:'skip'}` (creature 1, while `view.writing`): stop waiting for the host's AI; a built-in
  commission is used. Not in the follower crews of an event (they take the lead crew's).
* Host-AI tasks (only to a bridge on the server's machine, hidden from its owner):
  `creature-commission` (85 s, 12 KB, result `CreatureCommission`, then `commissionProblems`;
  one retry), `creature-guide` (45 s, 4 KB, `CreatureAiGuide`) and `creature-verdict` (45 s,
  4 KB, `CreatureAiVerdict`). Guides and letters replace the template text when they arrive; a
  bad one is dropped. The AI never gets drawings.

## Events on the socket

* `event:watch` / `event:unwatch` `{ eventId }`: follow an event (anyone signed in).
* `event:changed` `{ eventId }`: something changed (members, crews, start, end, a crew game
  started or finished); refetch `GET /api/events/:id`. While crews play, the page also refetches
  every 5 s for the standings.
* Crew games are ordinary games with `eventId` set in their `GameSummary`.

## Event log

`game_events(game_id, seq)` is append-only. `seq` is gap-free per game and is written in the same
transaction as the state change. Current types: `game.created`, `player.joined`, `player.left`,
`host.changed`, `game.started`, `game.closed`, `game.finished`, `survey.dispatched`, `task.completed`,
`task.failed`, `finding.shared`, `briefing.requested`, `narration.requested`, `feedback.given`, and the
engine's `world.started` (roles and seed), `clue.shared`, `plan.proposed`, `vote.cast`,
`challenge.resolved` (tier, delta, flags), `director.event`, `narration.applied`, `player.ready`,
`day.advanced` (with upkeep) and `game.ended`. Engine events carry
the `actionId`. Together with the seed, they are enough to replay a game.

OMEGA adds `omega.world.created`, `omega.scenario.installed` (source, library id, codename),
`omega.requested`, `omega.link.lost`, `omega.intel.shared`,
`omega.decision.submitted`, `omega.round.resolved` (tier, protocol before and after),
`omega.weakness.found`, `omega.confrontation.started`, `omega.confronted` and `game.ended`. A replay
needs the seed plus OMEGA's stored answers (in `agent_tasks`), because AI output can't be
regenerated from a seed.
