# Engine Room Panic: plan

Status: E1–E5 done: ready for a pilot. Run sheet: [pilot-guide.md](pilot-guide.md#engine-room-panic-session). Order agreed on 2026-11-15: Engine Room Panic, then The Interrogation, then
Creature Lab (redesigned).

## The game in one minute

The team crews the engine room of a ship that is falling apart. Each player has a **panel** of
silly controls (buttons, switches, dials, levers, selectors). Each player also gets one
**order** at a time, with a timer, such as *"Set the Gravy Valve to 3"*. The catch: the control
named in your order is usually on **someone else's** panel. You shout it across the video call;
whoever has the Gravy Valve turns it. Done orders push the ship forward. Missed orders crack the
hull. Four **shifts**, each faster and stranger. Reach port together, or sink together.

It is fully cooperative and real time. A shift takes one to two minutes of shouting. Between
shifts the team catches its breath and votes on one repair. A whole voyage takes 10 to 15 minutes,
so a team can play two or three in a lunch break.

## Rules (v1)

| Item | Value |
|---|---|
| Players | 2–8 (3+ recommended) |
| Shifts | 4 |
| Controls per panel | 5, 6, 6, 7 by shift |
| Order timer | 15, 13, 11, 9 s by shift (workshop upgrades add time) |
| Orders to clear a shift | 6, 7, 8, 9 per player |
| Hull | 25 per crew member (100 for four, 200 for eight; at least 50). A missed order costs 8. Touching a control nobody asked for costs 1 |
| Win | clear shift 4. Lose: hull reaches 0 |

* **Who gets which order.** Each online player holds one order at a time. About 80% of orders
  name a control on another player's panel. Two orders never name the same control, and an order
  never asks for the value a control already has.
* **Control kinds.** *Button* (press it), *switch* (on/off), *dial* (0–4), *lever*
  (up/middle/down), *selector* (three named stops, for example MILD / WARM / VOLCANIC).
* **Mashing doesn't pay.** A change that matches no order costs 1 hull point. Talking is cheaper.
* **Offline players.** Nobody gets orders for a panel whose owner is offline, and an offline
  player gets no orders. An open order that becomes unreachable is withdrawn without penalty.
  With fewer than two players online, the shift pauses.
* **Pause.** The host can pause and resume a shift. A host restart pauses any running shift; the
  host resumes it from the same point.

### Twists (E3, built)

* **Two-hander** (shift 2+: 15%, 20%, 25% of orders). One order names two controls on two
  different panels: "Set the Gravy Valve to 3 AND push the Kraken Lever DOWN". It completes when
  both are right at the same moment; setting one half is not a stray. It gets 1.6× the time and
  counts 2 towards the shift. Buttons are never part of one (a press has no lasting value).
* **Static** (shift 3: 25%, shift 4: 30%). The control's name arrives with the vowels missing,
  except first letters: "Set the Gr_vy V_lv_ to 3". The team works out whose control fits.
* **Emergency** (once, in shift 4, when the crew is 40% through). Everyone sees one alarm: "All
  switches OFF!", "All switches ON!", "All levers DOWN!" or "All dials to 0!" (one that the
  panels can actually do). Everyone has 10 seconds to fix their own panel. Orders freeze while it
  lasts and get back exactly the time it took. Fixed in time: +2 progress. Not fixed: −15% of the hull.
  Moving an alarm control the wrong way is a stray.
* **Workshop** (between shifts, from shift 2). The team votes on one repair: patch the hull
  (+20% of the hull), slower clocks (+2 s on every order next shift), or a spare hand (the next order that runs
  out costs nothing). Voting counts as ready, and votes can change until the shift starts. The
  most votes win; a tie is broken by the game's seeded dice.
* **End screen**: each player's figures plus three awards: Fastest hands (most done on their
  panel), Loudest voice (most of their orders done), Butterfingers (most stray clicks).

### Balance

`apps/game-server/test/engine-room-balance.test.ts` plays 30 voyages per simulated crew of four.
A crew is a delay per control (base + random spread), extra time for static, a chance an order is
lost in the noise, and a chance of a stray click. Results with the rules above:

| Crew | Delay per control | Lost | Stray | Wins |
|---|---|---|---|---|
| Sharp | 1.5–5.5 s | 3% | 5% | 100% |
| Ordinary | 2.5–9 s | 8% | 12% | 63% |
| Chaotic | 4–13 s | 18% | 25% | 0% |

The test fails if a sharp crew wins under 80%, an ordinary crew outside 30–80%, or a chaotic crew
over 20%, so a rule change that breaks the balance shows up.

**Crew size (E5).** With a fixed hull of 100, bigger crews sank far more often: an ordinary crew
won 100% with 2 players but 7% with 6 and 3% with 8, because more players means more orders and
so more misses. The hull now grows with the crew (25 per player), and the patch, the emergency
penalty and the low-hull alarm are shares of it. An ordinary crew now wins 67% / 57% / 63% / 60% /
90% with 2 / 3 / 4 / 6 / 8 players. Eight comes out a little easy in the simulation, which is
deliberate: a real call with eight people shouting is noisier than the simulation models. The
balance test checks 2, 6 and 8 players stay between 30% and 95%.

## The look (E2)

* **The ship**: a side view of the engine room, with pipes, gauges, steam and a progress strip
  showing the ship crossing towards port. As the hull drops: sparks, then cracks, then little
  fires, and the room tilts.
* **The crew**: one character per player at their station. A character sweats and flashes when
  their order is nearly out of time, and jumps when their order is done.
* **The Chief**: an animated chief engineer (moustache, goggles, a giant wrench) who shouts the
  shift's lines, panics when the hull is low, and dances when a shift clears.
* **The panel**: big chunky controls that click, flip and turn, all usable with keyboard and on
  a phone.
* Everything drawn in SVG and CSS: no images to download, no AI cost. Reduced motion is respected.

**Built in E2** (`apps/web/src/app/engine-room/engine-scene.component.ts`, `engine-control.component.ts`):

* The room rocks gently, faster during a shift. Damage comes in stages by hull: above 70 fine;
  sparks from the pipes; cracks in the walls and a steam leak, and the room rocks harder; at 15
  and below, fires on the floor. Each hull hit shakes the room and flashes it red. A red alarm
  lamp flashes at 35 and below. Defeat floods the room; victory shows the lighthouse in the
  porthole and confetti.
* Each crewmate stands behind a console, with their hard hat in their own colour and an order
  timer over their head. They tap at the console while they hold an order, sweat (red screen)
  when it is under 30%, jump for a moment when they help finish one, and doze when offline. A
  small arrow marks you.
* The Chief stands on a crate and talks in a speech bubble (below the scene on a phone). Calm: he
  bobs. Shouting: he waves the wrench. Panic: he shakes and sweats. Cheer: he dances and twirls
  the wrench. Gloom: he slumps under a rain cloud.
* A voyage strip under the scene shows the ship crossing to the lighthouse, one quarter per shift.
* Controls: a red mushroom button in a hazard ring, a metal toggle that flips up or down, dials
  and selectors as rotary knobs, a lever that slides in a slot. Every value is a real button
  (keyboard and phone work), and a lamp on the plate flashes on each of your clicks. Your order is
  a cream telegraph slip that stamps in and turns red when time is short.
* Engine Room games hide the agent panel and the AI usage panel (no agents in this game; AI usage
  returns with the AI voyage in E4).
* Rule fix: between shifts, if the last player who isn't ready drops off, the countdown starts for
  everyone else.

## AI (E4)

* **Shift 1 is the shakedown cruise**, with built-in engine-room controls, so the game starts
  instantly.
* **While the team plays shift 1, the host's Claude designs the voyage**: ship name, setting, the
  captain's personality and lines, and every control name for shifts 2–4 (for example "Kraken
  Tickler", "Soup Pressure: MILD / WARM / VOLCANIC"). This is one request on the host's own seat.
  The same rule as OMEGA applies: only a bridge on the server's own machine runs it, and the game
  creator's bridge goes first.
* The answer is checked against a strict schema (unique names, lengths, the right control kinds,
  enough names for the crew size, exactly three shift titles). An invalid answer gets one retry on
  the same bridge; a second invalid one, or no AI, means a built-in voyage.
* **Deadline: the end of shift 1.** If the voyage hasn't arrived when the crew clears shift 1, the
  crew sails on with a built-in voyage and the request is cancelled; a late answer is ignored.
  (Changed from "end of the first workshop plus 30 s": installing a voyage mid-workshop would
  re-deal the panels people are studying.) A bridge that connects during shift 1 can still take it.
* The figures go into the AI usage panel like every other task, labelled "Voyage design on X's
  seat". The task is hidden from its bridge's owner (they play too), like OMEGA's.
* **Shift 1 shows the shakedown ship**, not the voyage: the new ship, captain and setting are
  revealed at the first workshop, with "Designed by X's agent" or "From the ship's library".
* `CHAOS_ENGINE_LIVE_AI=false` on the server is a kill switch: only a simulated (`mock`) bridge
  designs voyages then, otherwise the library.

**Built and checked (E4).** Task type `engine-voyage` (150 s, 16 KB), result schema
`EngineAiVoyage`, prompt in `apps/game-server/src/games/engine-room/prompts.ts` (context: a theme
idea picked by the game's seed, the crew size and the counts; no player text). Live check on
2026-11-15 with the host's real Claude Code (Team seat, `claude-opus-5-5`): one request, 37.8 s,
1,339 tokens in and 3,244 out, about $0.09, valid first time ("The Soggy Bouquet": a hovercraft
carrying a seven-tier wedding cake across Gloopwater Marsh, with controls like Heron Honker,
Gator Doorbell and Guest Panic: CALM / FIDGETY / SHRIEKING). Shift 1 usually takes longer than
that, so the AI voyage normally arrives in time.
* Later option, not in v1: each player's own agent names the controls on their own panel, in
  the voyage's theme, in parallel.

## Architecture

* `games/engine-room/`: built-in shakedown controls and three fallback voyages (JSON).
* `packages/shared-contracts/src/engine-room.ts`: actions, views and the voyage schema.
* `apps/game-server/src/games/engine-room/`:
  * `engine.ts`: pure rules, `(state, input, now, rng) → { state, events }`, seeded, no I/O;
  * `module.ts`: GameModule, persistence, presence and the shift clock;
  * `views.ts`: the shared view for everyone, and the private view for one player.
* **Shift clock.** While a shift runs, the module ticks every 250 ms. A tick only writes when
  something changed (an order expired, a new order was issued, the shift ended). Player changes
  come in as idempotent actions (`actionId`), and each writes snapshot + events in one transaction.
* **Pushes.**
  * `engine:state` goes to the game room. It is the shared view: hull, progress, crew status,
    order timers without their text, and the Chief's line.
  * `engine:me` goes to each player's own room. It is the private view: your panel and your
    order.
  * Timers are sent as `remainingMs` plus the server's clock, so laptop clocks don't matter.
* **Privacy.** Nobody receives another player's panel or order text. Only the server knows which
  order names which control.

## Slices

| Slice | What | Done when |
|---|---|---|
| E1 | Contracts, engine, module, built-in voyage, plain playable panel | 4 players can play a full voyage to victory or defeat, in tests and in the browser |
| E2 | Ship scene, crew characters, the Chief, chunky controls | Screenshots on laptop and phone; reduced motion checked |
| E3 | Twists, workshop vote, end screen with each player's figures, balance simulation | Engine tests for each twist; simulated teams win and lose at sensible rates |
| E4 | Host AI designs the voyage, validation, fallback, mock provider, usage figures | Real Claude check on the host's seat; invalid or slow answers fall back |
| E5 | Crew-size balance, pilot report section, pilot run sheet, phone layout, drawn icons | Done: balance test covers crew sizes; report shows twists, emergency, repairs, voyage source; Playwright green |
