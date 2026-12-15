# Chaos Club — Implementation Plan

> **2026-11-14: the main game is now OMEGA.** Its plan and checklist live in
> [omega-plan.md](omega-plan.md). The phases below built the platform and Alien Survival, and all
> of it is kept.

Estimates are indicative. Each phase ends with working code, tests, updated docs and the acceptance
criteria checked off.

## Phase 0 — Technical validation ✅

| Item | Result |
|---|---|
| Workspace | Empty apart from `CLAUDE.md`; no git repo yet |
| Node.js | 22.11.0 found. **Too old** for current Fastify (needs ≥ 22.12), so 22.23.5 was installed side-by-side with fnm and pinned in `.node-version` |
| npm | 10.9 (used for workspaces; needs `legacy-peer-deps`, see setup guide) |
| pnpm | 7.23.0 (too old; not used) |
| Claude Code CLI | 2.1.318 installed, but **not used** by the project (see below) |
| npm registry | public npm registry (first install takes a few minutes) |
| Anthropic compliance | Subscription-based integration **not permitted / not verifiable**; see `architecture.md` §2 |

Decisions:

* npm workspaces monorepo, TypeScript 5.9 strict, ESM throughout.
* Angular 21 (current LTS) and Vitest 4.
* Claude provider work is **blocked pending approval** of one of the alternatives in
  `architecture.md` §2.4. Phase 2 builds everything except that one provider.

## Phase 1 — Multiplayer foundation

**Goal:** four or more people on one host see each other in a lobby in real time, and survive
disconnects.

Work items:

1. Root workspace: `package.json`, `tsconfig.base.json`, Vitest config, lint-free strict TS.
2. `packages/shared-contracts`: Zod schemas for auth, lobby HTTP bodies, lobby snapshot, socket
   events (`lobby:watch`, `lobby:state`, `presence`), error envelope.
3. `apps/game-server`:
   * config from env (`HOST`, `PORT`, `DB_FILE`, `ALLOWED_ORIGINS`, `CHAOS_DEV_AUTH`, TLS files)
   * SQLite + Drizzle schema + generated migrations, WAL mode
   * auth: `AuthProvider` seam, `DevAuthProvider`, hashed session cookies, `requireUser` hook,
     origin/content-type CSRF guard
   * lobby: create/list/get/join/leave/start, host-only start, 4–8 player limits, events appended
     transactionally with per-game sequence numbers
   * multiplayer: Socket.IO `/play` with cookie auth, rooms per game, presence with a reconnect
     grace period, snapshot broadcast
   * serves the built Angular app in production
4. `apps/web` (Angular): login, home (games list and create), lobby (players, presence, host badge,
   start). Dark sci-fi visual theme, not a dashboard look.
5. Tests: HTTP auth and lobby rules (Vitest + `fastify.inject`), socket presence with 4 real
   clients including disconnect/reconnect, restart recovery (reopen DB file), Playwright: four
   browser contexts in one lobby.

Acceptance criteria:

- [x] Four users can connect to one host. (`presence.test.ts`, `tests/e2e/lobby.spec.ts`)
- [x] All players see each other in the lobby. (same)
- [x] Presence updates in real time. (same, including offline/online in the browser)
- [x] Disconnections and reconnections are handled: grace period, snapshot on reconnect. (`presence.test.ts`)
- [x] Lobby state survives a host restart. (`agents.test.ts` › re-delivers open tasks after a host restart)

**Status: done.** Remaining limits: dev login only (no OIDC yet); TLS is configurable but untested
on a real LAN.

## Phase 2 — Local agent bridge (provider-agnostic part)

**Goal:** every player pairs their own bridge, and the host can hand each player a different task
and collect validated results. Bridges fail without hurting the game.

Work items:

1. Contracts: `AgentTask`, `AgentResult`, task-type registry with per-type result schemas, bridge
   socket events, pairing HTTP bodies, limits (45 s, 8 KB, 1 retry).
2. Host:
   * pairing codes (120 s, single-use, hashed); `POST /api/bridges/pair` exchanges a code for a
     bearer token (hashed); list and revoke bridges
   * Socket.IO `/bridge` namespace with token auth; bridge presence and provider status shown in
     the lobby
   * task dispatcher: creates distinct tasks per player, delivers to online bridges, re-delivers on
     reconnect, sweeps deadlines, accepts results idempotently, keeps results private to the owner,
     lets the owner share a result with the crew
   * manual fallback: the player answers failed, timed-out or undeliverable tasks in the web UI
3. `apps/agent-bridge` CLI:
   * `pair`, `start`, `status`, `forget` commands
   * token stored in `~/.chaos-club/bridge.json` with user-only permissions
   * `AgentProvider` interface, `mock` provider (deterministic, configurable latency/failure)
   * executor: dedupe, timeout via `AbortController`, one retry, schema and size validation,
     cancellation
   * reconnect with backoff; re-reports availability on reconnect
4. Web: "Connect your agent" pairing panel, per-player agent status in the lobby, Phase 2 demo
   **"Scan the crash site"**: the host dispatches one survey task per player (each player gets a
   different survey target), and results appear privately and can be shared with the crew.
5. Tests: pairing expiry and single use, token revocation, task dispatch to 4 bridges, privacy
   (player B never receives A's result), duplicate results, bad schema, oversize results, timeout,
   provider failure plus retry, bridge reconnect redelivery, manual fallback.

Acceptance criteria (as amended by the compliance finding):

- [x] Four players can independently pair their own bridge. (`tests/integration/milestone.test.ts`)
- [x] Each player receives and completes a different task. (same, and `agents.test.ts`)
- [x] The host never receives AI credentials. Only the bridge token hash and validated results are
  stored.
- [x] AI or provider failures do not crash the server; manual fallback works. (`agents.test.ts`,
  `executor.test.ts`, E2E)
- [x] Each bridge connects to its own Claude runtime: the player's own Claude Code and its
  sign-in (`architecture.md` §2.4). (`claude-provider.test.ts`, plus a live run)

**Status: done.** The real bridge CLI was smoke-tested by hand with both providers: pair, start,
complete a task, and stop by itself after being revoked in the browser. With `--provider claude`, a
real survey task took about 11 s through the game host.

## Phase 3 — Game engine ✅

Built: data-driven content (`games/alien-survival`), a pure deterministic engine (roles, private
clues, shared resources, propose/vote, rule-based resolution, defeat), `world_states` +
`game_actions` persistence with idempotent transactional actions, a `game:state` broadcast, and the
UI (resources, role card, clue board, intel gate, proposals and votes, debrief). The **Clean Water**
challenge is playable.

Acceptance criteria:

- [x] A complete artificial challenge can be played. (`game.test.ts` playthrough,
  `tests/e2e/challenge.spec.ts` with 4 browsers)
- [x] Multiple players must contribute: voting is locked until 3 survivors, including the Scientist,
  Engineer and Explorer, have shared clues, and a majority must vote. Only the plan built from the
  pooled clues succeeds (all 36 plans enumerated in `engine.test.ts`).
- [x] Invalid actions cannot change the game state: rejected actions roll back. Version and events
  are unchanged (tested for malformed, foreign-clue, incomplete-plan, voting-locked and post-resolution
  actions).
- [x] Game state survives a server restart: tested mid-challenge, then finished after the restart.
- [x] Also covered: duplicate actions (idempotent), simultaneous votes (exactly one resolution),
  private clue isolation, deterministic replays.

(At the end of Phase 3 the challenge ended the game. Phase 5 turned it into day 1 of a campaign.)

## Phase 4 — Distributed AI ✅

Built and delivered together with Phase 5, because the World Director acts between days:
- "Ask my agent" briefings (`role-briefing`): player-specific context of today's challenge plus only
  that player's clues, private until shared.
- World Director: data-driven events (`events.json`), seeded choice, fairness floor. Narration
  (`narrate-event`) goes to a rotating player's agent and is text-only. The built-in text is the
  fallback.
- `TaskService` generalized to three task types, with an `onSettled` hook back into the game.
- Mock provider answers every task type; the Claude provider needed no changes (generic schemas).

Acceptance criteria:

- [x] Multiple individual agents contribute to one challenge: each player can brief from their own
  agent and share. Narration rotates across players' agents.
  (`distributed-ai.test.ts`; live run on a real Team seat: briefing 12.8 s, narration 10.8 s)
- [x] The World Director can introduce new events: deterministic, condition-based, each at most
  once, never below the floor (`campaign.test.ts` › World Director).
- [x] All generated events are validated: narration is strict-schema, text-only; an attempt to
  smuggle `effects` is rejected and the built-in text kept.
- [x] AI failures do not break gameplay: no agents means built-in text, and the full campaign tests
  run without any; failed or timed-out narration clears the pending flag.

## Phase 5 — Alien Survival ✅

- Seven challenges, nightly upkeep scaled by crew size, majority "ready" to advance, flags carrying
  decisions forward (separator, rover, fuel, dome), victory/defeat with reasons, an expedition log,
  and an end screen with a contributions table. Save and resume via the existing snapshot and event
  log (normalization keeps older snapshots playable).

Acceptance criteria:

- [x] A full campaign can be completed: 7 days to victory over HTTP (`distributed-ai.test.ts`), and by
  simulation for crews of 4–8 × 5 seeds (`campaign.test.ts`).
- [x] Players must cooperate to succeed: voting is gated on shared intel every day. A crew that
  ignores the clues loses by day 2–3.
- [x] Decisions have meaningful consequences: flags from day 1 and day 4 change days 6 and 7 (tested
  both ways). Failures trigger harsher Director events.
- [x] The team can win or lose together: shared resources, majority decisions, one result for all.

## Phase 6 — Internal pilot: kit ready, pilot not yet run

I can't run this phase: it needs 4–8 colleagues in a room. What exists:
- In-game feedback form (fun, difficulty, "needed each other", comment).
- Instrumentation: connection churn and host resource samples.
- `npm run pilot:report`, which covers every evaluation criterion (tested).
- [docs/pilot-guide.md](pilot-guide.md): checklist, session plan, discussion questions, metric
  sources, suggested go/no-go thresholds.

Open: run the pilot and tune `games/alien-survival/*.json` from the report.

## Open decisions for the project owner

1. ~~AI provider~~: decided: each player's own Claude Code, with its own sign-in (`architecture.md` §2.4).
2. **Company SSO**: IdP issuer URL and client registration for OIDC (dev login is used meanwhile).
3. ~~Git~~: initialised 2026-11-14, baseline commit `1f96687`. No remote yet.
