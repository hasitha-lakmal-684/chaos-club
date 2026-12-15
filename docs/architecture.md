# Chaos Club — Architecture

Status: Phases 0–5 complete, and the Phase 6 pilot kit is ready (the pilot itself needs real
players). The Claude provider is in (§2.4), and the seven-day campaign with World Director and field
agents is playable (§6.4, §6.6).
Last reviewed: 2026-11-14.

## 1. What we are building

Chaos Club is a LAN-hosted, cooperative, multiplayer game platform for employees. One employee
runs the **game host** on their laptop. Everyone else opens the web client in a browser and runs a
small **agent bridge** process on their own laptop. The bridge does AI work for that player using
that player's own approved AI runtime, so the host never handles anyone's AI credentials.

The first game is **Alien Survival**: 4–8 crash survivors with different roles and private
information have to pool what they know to survive seven in-game days.

## 2. Anthropic integration: compliance findings (blocking)

CLAUDE.md treats compliance as a blocking requirement, so this was checked before any Claude code
was written. Sources were read on 2026-11-14.

### 2.1 The proposed design

Each player's bridge runs that player's locally logged-in Claude Code CLI in headless mode
(`claude -p …`). It uses the player's own Claude Free/Pro/Max subscription, or their Team or
Enterprise seat, to complete game tasks that our host assigns.

### 2.2 What the official documentation says

**Claude Code: Legal and compliance**, section *Authentication and credential use*
(<https://code.claude.com/docs/en/legal-and-compliance>):

> "OAuth authentication is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra,
> Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code
> and other native Anthropic applications."

> "Developers building products or services that interact with Claude's capabilities, including
> those using the Agent SDK, should use API key authentication through Claude Console or a
> supported cloud provider. Anthropic does not permit third-party developers to offer Claude.ai
> login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan
> credentials on behalf of their users. Moreover, developers may not collect, store, or
> intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete
> through Anthropic's own flow."

> "Advertised usage limits for Pro, Max, and Ultra plans assume ordinary, individual usage of
> Claude Code and the Agent SDK."

**Agent SDK overview** (<https://code.claude.com/docs/en/agent-sdk/overview>, which
platform.claude.com/docs/en/agent-sdk/overview redirects to):

> "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai
> login or rate limits for their products, including agents built on the Claude Agent SDK. Use the
> API key authentication methods described in the Quickstart instead."

**Consumer Terms of Service** (effective 8 Oct 2025, <https://www.anthropic.com/legal/consumer-terms>),
section 3, which governs Free/Pro/Max/Ultra users. It prohibits:

> "Except when you are accessing our Services via an Anthropic API Key or where we otherwise
> explicitly permit it, to access the Services through automated or non-human means, whether
> through a bot, script, or otherwise."

**Claude Code headless mode** (<https://code.claude.com/docs/en/headless>): `--bare` "is the
recommended mode for scripted and SDK calls", and "bare mode doesn't use your subscription login".
The recommended scripted path is designed around API keys.

Team and Enterprise seats fall under the Commercial Terms
(<https://www.anthropic.com/legal/commercial-terms>). The routing prohibition quoted above names
Free/Pro/Max/Ultra explicitly. The Agent SDK restriction ("claude.ai login or rate limits for their
products") and the "ordinary use … native Anthropic applications" scope of OAuth are not limited by
plan, and no document explicitly permits a third-party app to drive a Team or Enterprise seat.

Press coverage confirms the policy has been enforced since early 2026
([The Register, 2026-02-20](https://www.theregister.com/2026/02/20/anthropic_clarifies_ban_third_party_claude_access)).
That coverage is context only; the documentation above is what we rely on.

The same legal page also carves out the case where a customer runs the unmodified Claude Code for
its own users:

> "Nor does it prevent an end user from signing in to the unmodified Claude Code binary with their
> own Claude subscription, including where a platform hosts Claude Code as described under *Can
> customers offer Claude Code in their products?* above."

> "The Claude Code binary must not be modified. … Customers may not pay for, resell, or
> intermediate Claude usage on their end users' behalf. Each end user must authenticate with their
> own Anthropic API key, Claude subscription plan credentials, or 3P inference provider credential"

### 2.3 Initial conclusion (Phase 0)

| Integration | Verdict |
|---|---|
| Bridge drives the player's Claude Code with a **Free/Pro/Max/Ultra** login | **Not permitted.** This is "rout[ing] requests through … plan credentials on behalf of their users", and the Consumer Terms forbid automated access except by API key. |
| Same, with a **Team/Enterprise** seat | **Not verifiable from public docs alone.** Depends on the organization's agreement with Anthropic. |
| Reading or copying `~/.claude` credentials, OAuth tokens, `claude setup-token` output | **Forbidden** in every case: "may not collect, store, or intermediate Claude.ai credentials or session tokens". |

### 2.4 Decision: the player's own Claude Code, with its own sign-in

The bridge runs each player's installed, unmodified Claude Code through the Claude Agent SDK, with
whatever sign-in that Claude Code already has. It does not restrict the plan or organization:
**which plan may be used for this kind of automation is between each player and Anthropic.** Read
§2.2–2.3 before you choose. An Anthropic API key (§2.5, option 1) or an organization seat whose
agreement covers it are the safe choices; the Consumer Terms do not allow automated use of personal
Free/Pro/Max plans.

The bridge's `claude` provider (`apps/agent-bridge/src/providers/claude-code-provider.ts`) enforces
the rest:

| Rule | How |
|---|---|
| Unmodified Claude Code, Anthropic's own sign-in | Uses the installed `claude` binary (`pathToClaudeCodeExecutable`). The player signs in with `/login` (or configures Claude Code with an API key or cloud provider). The bridge never reads, copies or sends credentials. |
| Signed in | Checks `claude auth status --json` for `loggedIn`. The status line names the kind of sign-in (for example "Claude Code · Pro plan" or "Claude Code · API key"). |
| Minimal capability | `tools: []`, `strictMcpConfig` with no servers, `settingSources: []` (no user/project settings or CLAUDE.md), `persistSession: false`, an empty working directory, `maxTurns: 3`, and JSON-schema structured output. |
| The host never sees credentials | The bridge sends only validated JSON results and the status line (no email). |

One survey task takes about 11 s end to end and passes the result schema.

### 2.5 Alternatives (not used)

1. **One Anthropic API key per employee** (Claude Console). The bridge's `anthropic` provider reads
   `ANTHROPIC_API_KEY` from the player's own environment and calls the Messages API (or the Agent
   SDK). The key stays on the laptop and the host never sees it. Keys can be issued under a
   company Console organisation with per-key spend limits. The legal page explicitly allows
   "configuring an API key … for use by the customer's own authorized users". Cost is per token.
   A short task is roughly 1–2k tokens.
2. **Per-employee cloud-provider credentials** (Amazon Bedrock, Google Vertex / Agent Platform,
   Microsoft Foundry) where the company already has an agreement. The architecture is the same.
3. **Written approval from Anthropic** (via sales or the account team) for a Team/Enterprise-seat
   based integration. If approval is granted, a `claude-code` provider can be added behind the same
   interface.
4. **Human relay (no automation):** the bridge or web UI shows the player a briefing. The player
   can paste it into their own Claude.ai chat, the way a person normally uses Claude, and paste back
   the answer, or just answer it themselves. This is fully compliant and works today. It is the
   manual fallback already required by CLAUDE.md §13.

5. **GitHub Copilot through the VS Code Language Model API.** A small
   VS Code extension on each player's laptop calls `vscode.lm.selectChatModels()` /
   `sendRequest()` with that player's own Copilot seat. Copilot can offer Claude models. The bridge
   talks to that extension locally. Anthropic's subscription rules don't apply here, because
   GitHub is the provider and Copilot terms govern use. Status, checked 2026-11-14:
   * VS Code docs (<https://code.visualstudio.com/api/extension-guides/ai/language-model>): the
     first use requires a consent dialog, `selectChatModels` "should be called as part of a
     user-initiated action", and VS Code shows the user each extension's usage against their
     quota.
   * GitHub Generative AI Services Terms, March 2026
     (<https://github.com/customer-terms/github-generative-ai-services-terms>): no prohibition on
     automated, outside-IDE or non-development use. The terms defer to GitHub's Acceptable Use
     Policies and AI Code of Conduct, and "you are solely responsible for any application or agent
     you create". Nothing explicitly permits using the LM API as a backend either.
   * Open: the Acceptable Use Policies, and the terms that apply if the company buys Copilot
     through Microsoft (Microsoft Product Terms). Needs confirmation from the Copilot licence owner.

The provider abstraction (§6.3) is the seam for any of these. Game logic never depends on which
provider is used.

### 2.5a AI usage and cost

Each Claude Code call ends with a result message carrying per-model token counts and Claude Code's
own cost estimate (`modelUsage`, priced at list prices or the organization's managed rates). The
bridge sums them over a task's attempts and sends them with the result (`AgentUsage`). The host
stores them on the task once (`agent_tasks.usage_*`, migration `0004_ai_usage`), and
`AiUsageService` totals them per game: OMEGA's seat, each player's own agent, the whole game. The
web shows that as the **AI usage** panel (pushed as `ai:usage`) and a line in OMEGA's file; the
pilot report adds it up per task type and per game. On a Team/Enterprise seat the dollar figure
measures usage; it is not a bill. There is deliberately no budget cap.

### 2.6 One seat writing for the whole team (OMEGA): confirmed

In OMEGA ([omega-plan.md](omega-plan.md)) the villain runs on the agent of the player hosting the
game server. That player's Claude seat writes the scenario and judges every team decision, and
4–8 other players read the output. Whether one person's Claude plan may produce content for a
group depends on that plan's terms, so the host decides; OMEGA stays fully playable without it.

**Design:** the live AI villain runs on the host's own Claude Code. So:

* The bridge's `claude` provider runs `omega-*` tasks with the same isolation as every other task
  (no tools, no MCP, no settings, nothing saved). A bridge owner can opt out
  with `CHAOS_BRIDGE_OMEGA=false`.
* The server sends OMEGA tasks **only to a bridge connected from its own machine** (decided from
  the TCP peer address: loopback or one of the machine's own interface addresses), so it is always
  the host's seat. `CHAOS_OMEGA_LIVE_AI=false` is a kill switch (simulated OMEGA or library only).
* Without such an agent, OMEGA games use the built-in scenario library. They stay fully playable
  without any AI.
* **Events** (docs/events-plan.md): the event host's bridge does the host AI work for every crew
  game, also crews the host isn't in. One design request per event (for the lead crew); the
  other crews take the same result.
* **Engine Room Panic voyages follow the same rule** (`engine-voyage` tasks): one request per game,
  only to a bridge on the server's own machine, the game creator's first, hidden from the bridge's
  owner. `CHAOS_ENGINE_LIVE_AI=false` is its kill switch. Without such an agent, or if the answer
  is invalid twice or not back by the end of shift 1, a built-in voyage is used.
* **The Interrogation follows it too** (`interrogation-case`, `interrogation-answer`): one case
  request when the case is opened and one request per typed question, to the same seat.
  `CHAOS_INTERROGATION_LIVE_AI=false` is its kill switch. A case that fails the checks twice
  means a built-in case; an answer that fails twice switches the game to topics (pre-written
  answers).
* **So does Creature Lab** (`creature-commission`, `creature-guide`, `creature-verdict`): one
  commission request when the lab opens (the team waits at most 90 s, or skips), then a field
  guide per decoded creature and the verdict letter, all flavour text that replaces a template
  version when it arrives. `CHAOS_CREATURE_LIVE_AI=false` is its kill switch.
  `HOST_AI_TASK_TYPES` in the shared contracts lists these whole-game tasks.

## 3. System overview

```text
                           Company LAN / VPN
  ┌───────────────────────────┐          ┌───────────────────────────┐
  │ Employee laptop           │          │ Employee laptop           │
  │  Browser ── Angular SPA ──┼──https──►│  …same…                   │
  │  Agent Bridge (Node) ─────┼──wss────►│                           │
  │   └─ AgentProvider        │          └───────────────────────────┘
  │      (mock | approved AI) │
  └─────────────┬─────────────┘
                │ outbound only (browser: cookie session, bridge: bearer token)
        ┌───────▼─────────────────────────────────────────────┐
        │ GAME HOST (one Node.js process)                     │
        │  Fastify HTTP API  ── serves built Angular app      │
        │  Socket.IO  /play (browsers)   /bridge (bridges)    │
        │  auth · lobby · multiplayer · agent-tasks · pairing │
        │  game-engine (Phase 3) · world-director (Phase 4)   │
        │  SQLite (WAL) via Drizzle ORM                       │
        └─────────────────────────────────────────────────────┘
```

Key properties:

* **Modular monolith.** One host process, with separated modules. No Redis, queues or cloud.
* **Server-authoritative.** Browsers and bridges send *intents* and *results*. Only server modules
  write game state, inside SQLite transactions.
* **Outbound-only clients.** Bridges dial the host, and the host never connects to laptops.
* **Untrusted inputs everywhere.** Every HTTP body, socket payload and agent result passes a Zod
  schema at the boundary, and agent results are re-validated on the host even though the bridge
  already validated them.

## 4. Repository layout

```text
apps/
  web/            Angular SPA (standalone components, signals)
  game-server/    Fastify + Socket.IO host
    src/auth/           session cookies, dev login, auth provider seam for OIDC
    src/lobby/          game creation, join/leave, start
    src/multiplayer/    Socket.IO namespaces, presence tracking, broadcast
    src/agents/         bridge pairing, bridge registry, task dispatch & results
    src/persistence/    Drizzle schema, migrations, DB bootstrap
    src/game-engine/    GameModule interface, GameService (routes by games.game_type), HTTP routes
    src/games/alien-survival/  content loader, pure engine (campaign, Director), views, module
    src/games/omega/    pure engine, fairness validator, library loader, prompts, views, module (OMEGA link)
    src/pilot/          metrics recorder and pilot report
    src/tools/          pilot-report CLI
  agent-bridge/   Local bridge CLI
    src/connection/     socket client, reconnect
    src/providers/      AgentProvider interface, claude (Claude Code via Agent SDK), mock
    src/task-executor/  timeouts, cancellation, dedupe, size limits
    src/security/       token storage
packages/
  shared-contracts/  Zod schemas + TS types for HTTP, socket events, agent tasks
games/
  alien-survival/    manifest.json, roles.json, challenges/*.json (validated at host start)
  omega/scenarios/   built-in OMEGA scenarios (fairness-validated at host start)
tests/
  integration/       cross-app milestone test (host + 4 real bridges + 4 browser sockets)
  e2e/               Playwright: 4 browser players against the built host
docs/
```

The Phase 2 survey content (`apps/game-server/src/agents/site-survey.ts`) is a placeholder slice and
moves into `games/alien-survival` when the game engine arrives in Phase 3.

`game-sdk`, `event-protocol` and `validation` from the original plan are folded into
`shared-contracts` for now. A separate package for each would be premature while there is one game
and one protocol. They will be split out when a second consumer appears.

## 5. Identity, sessions and security boundaries

| Actor | Credential | Where stored | Lifetime |
|---|---|---|---|
| Browser | random 256-bit session id in `cc_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` under TLS) | host DB stores **SHA-256 hash** only | 12 h sliding |
| Bridge pairing | 8-char single-use code shown in the player's browser | host DB stores hash | 120 s, single use |
| Bridge | random 256-bit bearer token | bridge: `~/.chaos-club/bridge.json` (user-only perms); host: hash only | until revoked |
| AI runtime | whatever the approved provider needs (e.g. API key env var) | **only on the player's laptop** | n/a |

* **Company SSO.** `AuthProvider` is the seam. Phase 1 ships `DevAuthProvider` (display-name
  login, enabled only when `CHAOS_DEV_AUTH=true`). OIDC Authorization Code + PKCE slots in behind
  the same interface once IdP details are available.
* **CSRF.** All state-changing HTTP routes require `Content-Type: application/json` and an
  `Origin` that matches the allowed origins. Together with `SameSite=Lax` this blocks cross-site
  form posts.
* **Authorization.** Every lobby, socket and task action checks that the session user is a member
  of the game (and is the host, for host-only actions). Bridges can only submit results for tasks
  assigned to their own user.
* **Private information.** Task results are stored per player and emitted only to that player's
  sockets (`user:<id>` room). They reach the team only when the owner explicitly shares them.
* **Bridge sandboxing.** The bridge accepts only typed tasks from a fixed `taskType` enum. It never
  executes shell commands, never touches the filesystem on the server's behalf, and caps result size
  (8 KB) and execution time (45 s).

## 6. Main flows

### 6.1 Lobby and presence (Phase 1)

1. Browser logs in, which sets the session cookie, then connects to Socket.IO `/play`. The cookie is
   validated during the handshake.
2. `lobby:watch {gameId}` subscribes the socket to the game room. The server checks membership.
3. Presence is the set of live sockets per `(gameId, userId)`. Presence is **derived** from
   connections and never stored as truth. A player whose last socket closes goes `offline` after a
   short grace period (5 s), so page reloads don't flicker.
4. Every membership or presence change produces a fresh `lobby:state` snapshot for the room.
   Snapshots rather than deltas keep reconnect logic trivial: a reconnecting client simply receives
   the current snapshot.
5. Membership changes are appended to `game_events` with a per-game sequence number in the same
   transaction as the state change.

### 6.2 Bridge pairing (Phase 2)

```text
Browser ── POST /api/bridges/pairing-codes ──► host: code (hash stored, 120 s TTL)
Player types code into: chaos-bridge pair --host https://host:3000 --code K7QF-2M9X
Bridge  ── POST /api/bridges/pair {code, name, provider} ──► host
host: atomically marks code used, creates bridge row bound to the code's user,
      returns bearer token (hash stored)
Bridge saves token locally ─► chaos-bridge start ─► Socket.IO /bridge (auth: token)
```

### 6.3 Agent tasks (Phase 2)

```ts
interface AgentProvider {
  readonly id: string;
  checkAvailability(): Promise<AgentStatus>;
  executeTask(task: AgentTask, signal: AbortSignal): Promise<unknown>; // raw, untrusted
  dispose(): Promise<void>;
}
```

Cancellation is an `AbortSignal` rather than a `cancelTask(id)` method, because the executor owns
task bookkeeping and the provider only has to respect the signal.

1. The host creates `agent_tasks` rows (status `pending`, deadline `now + 45 s`) and emits
   `task:assign` to the player's bridge. If the bridge is offline the task stays `pending` and is
   delivered when the bridge reconnects.
2. The bridge executor dedupes by `taskId`, runs the provider under a timeout with an
   `AbortController`, validates the output against the task type's result schema and the 8 KB
   cap, and emits `task:result`. It retries once if the provider throws.
3. The host re-validates the result. It accepts it only if the task is still open and owned by
   this bridge's user, then stores it, emits it privately to the player, and appends an event.
   A duplicate submission returns `duplicate` and changes nothing.
4. A sweeper marks overdue tasks `timed_out`. Failed and timed-out tasks can be completed through
   the **manual fallback**: the player types a response in the web UI, which is validated against
   the same schema.

### 6.4 Game engine (Phase 3)

```text
HTTP POST /actions ─► Zod GameAction ─► membership ─► BEGIN
    seen actionId? ─yes─► return current view ("duplicate")
    load world_states row ─► engine.applyAction(state, content, actor, action)   [pure]
        EngineError ─► 400/403/409, ROLLBACK (nothing written)
    UPDATE world_states … WHERE version = read version   (optimistic check)
    INSERT game_actions(actionId) · append engine events · mark game finished if resolved
COMMIT ─► broadcast `game:state` (CrewView) to the room
```

* **Pure engine** (`engine.ts`): no I/O, clock or `Math.random`. Roles come from a seeded PRNG,
  and the seed is stored in the world and in the `world.started` event. The same actions on the
  same seed give the same world (tested).
* **Content is data** (`games/alien-survival`), Zod-validated, with every cross-reference checked
  when the host starts.
* **Views** (`views.ts`): `CrewView` contains only shared clue text. `PrivateView` goes only to its
  owner. Tests serialize every view and check that no unshared clue leaks.
* **Launch is atomic**: `lobby.start` runs world creation in the same transaction, so a game is never
  "active" without a world.
* AI never touches this path. Agent results reach the game only as text that a human chooses to
  share, and the engine decides outcomes.

### 6.6 Distributed AI: briefings and the World Director (Phase 4)

```text
Player "Ask my agent" ─► host builds role-briefing task (today's challenge + ONLY that
    player's clues) ─► that player's bridge ─► their Claude Code ─► FieldReport
    ─► validated twice ─► private to the player ─► optional "share with the crew"

Majority vote resolves day N ─► engine (pure): outcome, flags, then pickEvent()
    (seeded, conditions on day / tier / resources / flags, floor 5) ─► story entry
    {text: built-in, narrationPending: true}
  ─► host: narratorOrder(day) ∩ ready bridges ─► narrate-event task
       ├─ NarrationResult ─► engine.applyNarration: text only, numbers untouched
       └─ none ready / failed / timed out ─► pending cleared, built-in text kept
```

* AI is optional everywhere. With no bridges connected, the game plays identically with built-in
  text; the campaign tests run exactly that way.
* Task completion feeds back into the game through `TaskService.onSettled`. The game state is still
  written only by `GameService` via the engine.
* Pilot instrumentation (Phase 6): `MetricsService` logs browser/bridge connects and disconnects
  and samples host RSS, heap, CPU and sockets each minute. `npm run pilot:report` turns the database
  into the pilot report (`src/pilot/report.ts`).

### 6.7 OMEGA: The Last Protocol (game module, O1)

```text
start ─► engine: deal roles (seeded; 5–8 pair up) ─► phase genesis
      ─► OMEGA link: bridge on the server's machine ─► omega-genesis task ─► OmegaScenario
           └─ validated: strict schema + fairness contract ─► investigation (free text)
      ─► no bridge / all failed ─► built-in library scenario ─► investigation (options)

team decision (free text, step-checked) ─► deliberation ─► omega-turn task (complete stored
      OMEGA state + history + the plan as data) ─► OmegaTurnResult {criteriaMet, reaction,
      adaptation, nextChallenge?}
      ─► engine: tier = all / some / none of the criteria met ─► meter +1/+2/+3 (opportunity
         round +0/+1/+2), weakness found on success/partial, adapted challenge validated
      ─► 3 found ─► confrontation: pick the core among 3 (right: victory; wrong: +3, one retry)
      ─► meter 10 ─► defeat
```

* **One module, the same platform.** OMEGA reuses lobby, presence, bridges, tasks, `world_states`,
  `game_actions` and `game_events`. It needed no schema migration: `games.game_type = 'omega'`
  selects it.
* **The link** (`games/omega/module.ts`). There is one OMEGA request in flight per game, tracked in
  the world snapshot (`link.task`). OMEGA runs **only on a bridge connected from the server's
  own machine** (`onServerMachine`, from the peer address; the game's creator first if several);
  agents on players' laptops never play it. After a failure, timeout or rejected answer it retries once on the host's
  bridge. If the host's agent isn't ready it waits up to `omegaLinkWaitMs`
  (`CHAOS_OMEGA_LINK_WAIT_SECONDS`, 15 s) for it to (re)connect. After that it falls back: the
  library at the start; mid-game, the plan is set aside and the team picks an option.
* **Ask my agent** (OMEGA). A player's own agent gets a `role-briefing` task with only public
  challenge text, that player's intel, the team board and found weaknesses (`briefingContext` in
  `games/omega/prompts.ts`). It is the player's own help, so any ready provider may do it.
* **Secrets.** The scenario's objective, core, weaknesses, criteria, solutions and option tiers
  stay in the snapshot. `games/omega/views.ts` builds the only things players receive, and reveals
  the dossier only after the game ends. OMEGA tasks are hidden from their bridge's owner.
* **Restart.** `recover()` at boot cancels OMEGA requests the snapshot no longer tracks and resumes
  the current one, which is re-delivered when the bridge reconnects.

### 6.5 Restart and reconnection

* All state lives in SQLite (WAL). On boot the host replays nothing. It reads current rows:
  lobby membership, game status, open tasks.
* Browsers and bridges auto-reconnect (Socket.IO backoff). On reconnect they receive the current
  snapshot and their open tasks.
* Tasks that were `assigned` when the host died are re-delivered. The bridge-side dedupe and the
  host-side status check make that idempotent.
* A clean host shutdown disconnects bridges from the server side, and Socket.IO does not
  auto-retry that. The bridge client reconnects itself in that case (fixed in O1; before that, a
  clean restart left bridges disconnected until restarted by hand).

## 7. Persistence model

| Table | Purpose |
|---|---|
| `users` | employee identity (`subject` from SSO or dev login, display name) |
| `sessions` | browser sessions (hashed id, expiry) |
| `games` | game instances: type, name, status (`lobby`/`active`/`finished`), host user, config |
| `game_players` | membership, join order, `left_at` |
| `game_events` | append-only log: `(game_id, seq)` unique, type, payload JSON, actor, timestamp |
| `pairing_codes` | hashed single-use codes with expiry |
| `bridges` | paired bridges: owner, hashed token, provider id, revoked flag, last seen |
| `agent_tasks` | task, assignment, status, deadline, attempts, validated result, visibility |

| `world_states` | current engine snapshot per game (roles, resources, challenge, votes, outcome) with a version |
| `game_actions` | applied player actions by `(game_id, action_id)`: idempotency |
| `game_feedback` | end-of-game pilot feedback, one row per player per game |
| `connection_events` | pilot metric: browser/bridge connects and disconnects with reason (30-day retention) |
| `host_samples` | pilot metric: host RSS/heap/CPU/sockets per minute (30-day retention) |

Resources, roles, challenges and contributions live inside the `world_states` JSON snapshot. The
append-only `game_events` log holds the history. Separate tables per concept would add joins without
adding queries we need.

Migrations are generated by `drizzle-kit` from `apps/game-server/src/persistence/schema.ts` and
applied on startup.

## 8. Networking

* The host binds to `HOST` (default `127.0.0.1`). To accept LAN/VPN players, set `HOST` to the
  laptop's private-interface IP. Do not bind `0.0.0.0` on untrusted networks.
* TLS: set `TLS_CERT_FILE` / `TLS_KEY_FILE` (for example from `mkcert` with the host's LAN IP as a
  SAN). Cookies become `Secure` and bridges use `wss://`. Plain HTTP is for local development only.
* `ALLOWED_ORIGINS` lists the browser origins accepted by CORS, the CSRF check and the Socket.IO
  handshake.

## 9. Technology choices

| Concern | Choice | Notes |
|---|---|---|
| Runtime | Node.js ≥ 22.12 (pinned 22.23.5) | current Fastify packages `require()` ESM-only deps, which needs ≥ 22.12 |
| HTTP | Fastify 5 | |
| Realtime | Socket.IO 4 | built-in reconnect and rooms; namespaces separate browsers from bridges |
| DB | SQLite (WAL) through `better-sqlite3` + Drizzle ORM | synchronous driver gives simple transactions |
| Validation | Zod 4 | shared between server, bridge and web |
| Frontend | Angular 21 (standalone, signals, zoneless) | |
| Tests | Vitest 4 (unit/integration), Playwright (E2E, local Edge) | mock provider; no real AI needed |
| Packages | npm workspaces, `legacy-peer-deps` | the installed pnpm (7.x) is too old; see setup guide for the npm flag |

## 10. Known risks

| Risk | Mitigation |
|---|---|
| A player's Claude plan does not allow automated use | The provider seam lets an alternative from §2.5 replace it without game changes; manual fallback always works |
| A player's seat hits its usage limit mid-game | The task fails and goes to the manual fallback; tasks are short (~1 turn) |
| One seat running OMEGA for the team is not permitted | Gated off (§2.6); library and rotation alternatives need no engine change |
| OMEGA answers are slow (15–30 s expected) | One request per decision; "OMEGA is thinking" state; per-type limits of 90 s per turn and 180 s per scenario (a live Claude scenario took 94 s) |
| The host player can read OMEGA's secrets on their own laptop | Accepted for a cooperative game; the bridge does not print task content. Revisit for hidden-traitor mode |
| Real-AI latency (~10 s per task) | Tasks run in parallel on each laptop; the design gives players discussion time while agents work |
| Corporate firewall or VPN blocks inbound on host laptop | Single port; document firewall rule; bridges and browsers only need outbound to host |
| Self-signed TLS friction | mkcert instructions; HTTP permitted for local dev only |
| Host laptop sleeps mid-game | All state persisted; clients auto-reconnect; tasks re-delivered |
| AI latency (multi-second) kills pacing | Tasks run in parallel; the game design gives players discussion time while agents work |
| `better-sqlite3` native build on locked-down laptops | Only the host needs it; prebuilt binaries cover Win/macOS/Linux x64/arm64 |
