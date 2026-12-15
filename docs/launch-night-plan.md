# Launch Night: plan

Status: L1–L5 done (2026-11-19): ready for a pilot. Run sheet:
[pilot-guide.md](pilot-guide.md#launch-night-session). Part of the
[office games roadmap](office-games-plan.md).

**L5, built and checked.** The pilot report has a *Launch Night* section (result and uptime,
product source and AI time, orders, merge conflicts and CEO speak done/missed, the incident:
found in how long, by which role, with how many hints, stand-up choices, the storm, strays, act
times, post-mortem source), and Launch Night games count in the report's games table. The pilot
guide has a Launch Night run sheet with what to watch and discussion questions. Events rank
Launch Night crews by uptime left, and share the lead crew's AI product (tested). A balance
test of Engine Room Panic got an explicit time allowance: with Launch Night's simulation running
alongside, it could pass the suite's 20 s default.

**L4, built and checked.** Task types `launch-product` (150 s, 24 KB, result `LaunchAiProduct`)
and `launch-postmortem` (45 s, 6 KB, result `LaunchPostmortem`; on the bridge's quick model).
Prompts in `apps/game-server/src/games/launch-night/prompts.ts`.

* The product is requested when the game starts, from the host's bridge on the server machine
  (event host, then the game's creator, then the team). Context: a product idea picked by the
  seed, the team size, the counts, the planted flag with its built-in symptom, and names to avoid
  (every code-freeze control and the built-in products). No player text, not even names.
* Checked against the schema, and refused if it reuses a code-freeze control name (the planted
  flag stays on a panel through act 3). One retry on the same bridge; otherwise, or if the code
  freeze ends first, a built-in product, and a late answer is ignored. An event's crews share the
  lead crew's product. A host restart asks again. `CHAOS_LAUNCH_LIVE_AI=false` is the kill switch.
* The post-mortem: the template appears the moment the night ends (it names people); the host's
  AI is asked for its version with the facts and people as roles, and replaces the template when
  it arrives. An invalid answer leaves the template.
* The simulated (`mock`) bridge writes a rehearsal product ("SimuLaunch") and post-mortem.
* **Live check on 2026-11-19** with the host's real Claude Code (Team seat): product 68.2 s,
  `claude-opus-5-5`, 1,957 tokens in and 5,826 out, about $0.16, valid first time, no name clashes
  ("The Lint Laureate", a robot vacuum that writes poems about what it finds; the planted
  Spellcheck Bot became "every poem's words are being helpfully 'corrected': 'dust bunny' now
  reads 'dusk bunting'"). Post-mortem 19.2 s on `claude-sonnet-5-5`, about $0.02, valid, kept
  every fact and used roles only. About $0.18 a night. The code freeze plus getting ready usually
  takes longer than 68 s; if not, the built-in product launches.
* Tests: `launch-ai.test.ts` (8: writing during the code freeze, no spoilers, no peeking by the
  host, usage figures, retry, the name clash, too slow, server-machine only, the kill switch,
  restart, the post-mortem replacing the template, a bad post-mortem) and the bridge's mock
  answers pass the schemas.

**L3, built and checked** (`apps/web/src/app/launch-night/launch-scene.component.ts`). An SVG
war room, no images, no AI:

* A window on the city whose sky follows the night (evening, night, the small hours, dawn), a
  wall clock (18:00, 23:00, 03:00, 06:00, moving on as the act goes), the status page on the wall
  (product, uptime %, a graph of uptime, "INCIDENT" or "PAGER STORM" banners, a 503 on an
  outage), the server rack with blinking LEDs and a beacon, a plant, a growing stack of pizza
  boxes and the coffee machine.
* The CTO (the on-call lead in Act 1) paces with a coffee; moods: shouting points, panic holds
  their head and sweats, cheer throws both arms up, gloom slumps under a rain cloud. Their line
  is a speech bubble above the room (never over the status page), with the speaker's name.
* One desk per player with a headset in their colour, the role under their name, a monitor of
  scrolling code, a pager that rings in the storm, and the order timer overhead. People type
  while they hold an order, sweat when it's nearly out, jump when they help finish one and put
  their head down when offline. A small arrow marks you.
* Damage by uptime: amber LEDs and status page (below 70%), a smoking rack (below 35%), fire
  (below 15%). Each hit shakes the room and flashes it red; the incident tints the room red, the
  storm amber. Victory: sunrise and confetti. Outage: the office goes dark.
* The night's timeline under the room: a little rocket travels from 18:00 to the sunrise.
* Fixes from the screenshots: the bubble no longer covers the status page; the window and the
  status page end above people's heads; the act counter stops at its target; and **once an
  act's orders are done and only the incident holds it open, no new orders come** ("Everyone on
  the incident!"), so the team can concentrate while uptime keeps draining.
* Checked with screenshots on a laptop (1280 px) and a phone (390 px) for the code freeze, the
  running act, the stand-up, the incident, the storm, victory and an outage, and with reduced
  motion (animations off). On a phone during an act, the incident, your order and your panel
  come first.

**L2, built and checked.** The plant, the change log, the incident (drain, blocked act, hints,
the fix), CEO speak, and the balance simulation.

* At the start the game picks one of the code freeze's plantable flags (seeded) and makes sure
  it is on a panel, OFF. Ordinary orders never name it. 30% into Act 1 the next order flips it
  ON; if that order runs out, a later one tries again; if Act 1 ends first, it flips by itself
  ("nobody remembers who"). Flipping it ON by accident also plants it.
* The change log records every flag an order (or a stray click) flipped during the code freeze,
  so the planted one sits among four to eight red herrings. It's shown from the moment the
  incident starts.
* The planted flag stays on its owner's panel (replacing one of their dealt controls) through
  acts 2 and 3, and is dealt away in Act 4. If its owner is offline during the incident, it moves
  to someone online. If someone flipped it back before Act 3, the incident never happens.
* Pausing stops the drain and the hint clock. Games saved before L2 load without an incident.
* Balance (`launch-night-balance.test.ts`, 30 nights per team of four; a team also has a time to
  find the cause: sharp 10–25 s, ordinary 20–50 s, chaotic 35–65 s, capped by the second hint):
  sharp 100%, ordinary 57%, chaotic 0%. An ordinary team wins 50% / 70% / 75% with 2 / 6 / 8
  players. The test fails outside Engine Room Panic's bands.
* Tests: 33 engine tests (12 new: placement, the plant order, the forced plant, the flag
  persisting, the incident start, drain, block, hints, wrong flags, the fix, prevention, moving
  the flag, pause, old saves, CEO speak and when it appears) and the network test now plays the
  incident and CEO speak through to victory.

**L1, built and checked.** Contracts (`launch-night.ts`), the pure engine, the module, the code
freeze and two built-in products (FridgeJudge, PlantMatch), the game screen (panel, order,
team, stand-up vote, pager storm, end screen with awards) and the lobby briefing. Tests: 21
engine tests (content validation, setup, orders, merge conflicts, stand-ups and their effects,
the product arriving late, the storm, victory and outage, privacy, presence) and 4 network tests
(a full night to victory over HTTP and sockets, retries, restart recovery, permissions); a
Playwright test plays the code freeze in four browsers, sees the product revealed and votes.
Until L3, the screen has no office scene: the team is a list with each person's order timer.

## The game in one minute

The team is on call for the launch of a ridiculous product ("a smart fridge that judges your
diet"). Each player looks after one part of the system (Backend, Frontend, Database, DevOps…) and
has a **panel** of controls: buttons, feature flags, replica counts, sliders and three-stop
selectors. Each player gets one **order** at a time, with a timer, such as *"Switch the Kale
Detector ON"*, and the control is usually on **someone else's** panel. Shout it across the call.
Done orders move the launch forward. Missed orders cost **uptime**. Four **acts**: code freeze,
go-live, the incident, the fix. Keep uptime above zero and the launch survives; let it hit zero
and it's an outage. Everyone wins or loses together.

## The connected story

* **Act 1, code freeze**, uses the platform's usual controls (built in), so the game starts at
  once. While the team plays it, the host's AI writes the product: name, pitch, the CTO, every
  control for acts 2–4, the stand-ups and the incident.
* **One of the code-freeze orders flips a feature flag.** Nobody notices: it's one order among
  dozens. The flag stays on its owner's panel.
* **Act 3, the incident**: part-way through, production starts melting. Uptime drains every few
  seconds, and the CTO reads out the symptom ("Every invoice is being emailed to the coffee
  machine"). The cause is the flag flipped in Act 1. The team reads the **change log** (every
  flag flipped during the code freeze, and by whom), works out which one fits the symptom, and
  its owner flips it back. Found: the drain stops and the team gets a bonus. The act can't finish
  while the incident is open; once its orders are done, no new orders come, so everyone can work
  on the incident while uptime keeps draining. Hints get stronger at 30 s (whose panel it's on) and 60 s (the flag's
  name), so no team is stuck for ever.
* **Stand-ups** between acts: the team votes on one of three options, each written for this
  product and act ("Ship the hotfix nobody reviewed", "Push the launch back an hour", "Wake the
  intern"). Each maps to a fixed effect, and the CTO opens the next act by saying what came of it.
* **The post-mortem** at the end: written by the host's AI from what happened (choices, the
  incident, who did what), with awards. A built-in template shows at once and the AI's version
  replaces it when it arrives.

## Rules (v1)

| Item | Value |
|---|---|
| Players | 2–8 (3+ recommended) |
| Acts | 4 |
| Controls per panel | 5, 6, 6, 7 by act |
| Order timer | 15, 13, 11, 9 s by act |
| Orders to clear an act | 6, 7, 8, 9 per online player |
| Uptime | 25 per player (at least 50). A missed order costs 8; touching a control nobody asked for costs 1 |
| Win | clear Act 4. Lose: uptime reaches 0 |

These start from Engine Room Panic's balanced numbers; the balance simulation (L2) checks them
again once the incident is in.

* **Roles.** In join order: Backend, Frontend, Database, DevOps, QA, Security, Support, Data. The
  role names a player's panel and desk; it doesn't change the rules.
* **Control kinds.** Button (press it), flag (OFF/ON), replicas (0–4), slider (LOW/MID/HIGH),
  selector (three named stops, for example DEBUG / INFO / PANIC). Internally these are Engine
  Room's five kinds, so the panel widgets are shared.
* **Merge conflict** (Act 2+: 15%, 20%, 25% of orders). One order names two controls on two
  panels; both must be right at the same moment. 1.6× the time; counts 2.
* **CEO speak** (Act 3: 25%, Act 4: 30%; L2). The order arrives in corporate jargon written for
  that control ("Re-energise the thermal pre-hydration layer" = *Cache Warmer*). The team works
  out which control it means.
* **Pager storm** (once, Act 4, 40% through). "All flags OFF!" (or ON, all sliders LOW, all
  replicas to 0). Everyone fixes their own panel in 10 s. Same as Engine Room's emergency.
* **Stand-up effects**: *hotfix* (+20% uptime now), *push back* (+2 s on every order next act),
  *wake the intern* (the next order that runs out costs nothing).
* **Offline, pause, restart**: as Engine Room Panic.

## AI (L4)

* `launch-product` (host AI, during Act 1, 150 s, 20 KB): the product, the CTO, act titles,
  controls with their CEO-speak, three stand-ups, the CTO's lines, and the incident's title and
  symptom for the flag the game planted (its name is in the context). Strict schema; one retry;
  built-in product if invalid, absent or later than the end of Act 1.
* `launch-postmortem` (host AI, at the end, 45 s, 6 KB): title, summary, what went well, what went
  wrong, the root cause in one line. The engine supplies the facts (result, uptime, the incident
  and how long it took, the stand-up choices, per-player figures); the AI writes words only.
* Context holds game data only, never anything players typed.

## Architecture

* `games/launch-night/`: `code-freeze.json` (Act 1 controls and the plantable flags with their
  symptoms) and `products/*.json` (built-in products for acts 2–4).
* `packages/shared-contracts/src/launch-night.ts`: rules, content schema, actions, views.
* `apps/game-server/src/games/launch-night/`: `engine.ts` (pure, seeded), `module.ts`
  (persistence, clock, AI requests), `views.ts`, `library.ts`, `prompts.ts`.
* `apps/web/src/app/launch-night/`: the game screen; reuses `cc-engine-control` for the panel.
* Pushes `launch:state` (shared) and `launch:me` (private: your panel and order), timers as
  `remainingMs` plus the server clock, idempotent actions: the same as Engine Room Panic.

## Slices

| Slice | What | Done when |
|---|---|---|
| L1 | Contracts, engine (acts, orders, merge conflict, pager storm, stand-ups), built-in content, module, registration, plain playable screen | Engine and module tests; 4 players can play to victory or outage in the browser |
| L2 | The incident (planted flag, change log, drain, hints), CEO speak, balance simulation | Engine tests for each; simulated teams win and lose at sensible rates |
| L3 | The look: the office war room, desks, the CTO, the status page | Screenshots on laptop and phone; reduced motion checked |
| L4 | Host AI writes the product and the post-mortem; validation, fallback, mock provider | Live check on the host's seat; invalid or slow answers fall back |
| L5 | Pilot report section, run sheet, Playwright, docs | Playwright green; report shows the incident and stand-ups |
