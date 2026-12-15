# Ship It: plan

Status: approved 2026-11-27; **K1–K5 done: ready for a pilot** (below). Fourth and last of the
[office games](office-games-plan.md), built like Alien Survival (shared resources, roles with
private information, decisions with consequences) at the pace of a sprint board.

## Decided with the user (2026-11-27)

1. Planning is timed (2 minutes); when time runs out the sprint ships as it stands, and Ship it
   (half the crew) ends it early.
2. Reaching the Demo Day users target is needed to win; one star each for a healthy team and a
   clean codebase.
3. Each role sees one hidden thing.

## K5, built

* **Events:** one startup for every crew. The lead crew asks on the event host's seat; the other
  crews wait (their own deadline runs 30 s past the lead's) and take the lead's startup,
  AI-written or built-in; each crew deals its own roles and deck by its seed. Only the lead
  crew's creator can skip. Each crew's Demo Day story is its own, told on the event host's bridge.
  Ranking: more stars, then more users.
* **Pilot report:** a `## Ship It` section, one row per startup: result and stars, users, sprints
  played, where the startup came from (and how long the AI took, or why it was skipped), cards
  shipped properly and as shortcuts, sticky notes taken / gone off / defused, check-ins met,
  dilemma votes, planning time, sprints the timer shipped, and the story's source; then planning
  time overall and the tuning knobs.
* **Run sheet:** [pilot-guide.md](pilot-guide.md#ship-it-session), with what to watch and questions
  for the discussion.
* Tests: two event cases in `events-ai.test.ts` (one request, the same AI startup for both crews,
  the non-lead skip refused, crew two's story asked for on the host's bridge; the wait running out
  gives both crews the same built-in startup) and the report rows in `ship-it-game.test.ts`.

## K4, built

The host's AI, in `apps/game-server/src/games/ship-it/` (`prompts.ts`, `module.ts`, `engine.ts`):

* **The startup** (`shipit-startup`, 170 s, 32 KB): asked for at the start on the usual seat
  (the event host, then the game's creator, then the crew; only a bridge on the server's
  machine). The team sees "<host>'s AI is founding your startup" for at most **3 minutes**; the
  game's creator can **skip** to a built-in one. It must pass the strict schema and
  `startupProblems`; a bad one is retried once if a minute of the wait is left, otherwise a
  built-in startup comes in. The context is a product idea (by the seed) and the built-in
  companies to avoid. Shortcuts are asked for as instructions ("Use the test data instead of
  real GPS"), since the card shows "Shortcut (2 pts): …".
* **The Demo Day story** (`shipit-epilogue`, 45 s, quick model): a headline, the story and 2–4
  "where are they now" lines, from the game's facts (what shipped, which shortcuts came back with
  their consequence text, the check-ins, the end; no player or game name). Shown on the Demo Day
  stage ("…'s AI is writing the story" meanwhile). Without the host's AI, or if the story fails
  its schema or the host restarts, a template story from the same facts.
* **The content can't change the difficulty.** The live check's startup turned out clearly
  harder than Walkies in the balance simulation, so the engine now plays every startup the same
  way: the backlog always uses exactly the minimum of each kind of card (8 features, 5 fixes, 4
  refactors, 3 team, 3 sales, 3 marketing; the seed picks which when a startup has more), spread
  evenly so every board has a mix; the ten sprints of news are always 3 windfalls, 3 setbacks, 2
  opportunities and 2 dilemmas (a startup needs at least that many); and the investors' bars
  were evened out (a users ask is 600 after sprint 3 and 2,500 after sprint 7, so it is met about
  as often as a features ask). With the smaller deck the users target is now **10,000**. Sharp
  crews win 86% with Walkies and 77% with Moniker Paws; crews using only the cards' own numbers
  69% and 53%; careless ones never.
* **Second built-in startup**: `games/ship-it/startups/moniker-paws.json` ("Moniker Paws": you tell
  its very serious algorithm three facts about your pet and it sends a dignified name on a
  gold-foil certificate). It is the live check's startup, read end to end and kept with two
  changes: the customer renamed (too close to Walkies' Mrs Pemberton), and the shortcuts reworded
  as instructions.
* **Kill switch** `CHAOS_SHIPIT_LIVE_AI=false`; the mock provider (`mock-shipit.ts`) founds a valid
  rehearsal startup and tells a short story.
* **Live check** (2026-11-27, the host's Team seat, 4 players): the startup was valid first time
  in 73 s (Opus, about $0.17, 14.5 KB, 30 cards, 14 events); the story took 9.5 s (Sonnet, about
  $0.02), funny and true to the facts ("the shipped list stayed gloriously empty, and so did the
  shortcuts list, which is the most disciplined thing about a startup with nothing in it"). About
  $0.19 a game.
* Tests: `shipit-ai.test.ts` (7: the startup from the host's seat with no names in the prompt,
  retry and fallback, skip, the wait running out, no AI / a laptop bridge / the kill switch, a
  restart while founding; the story from the facts, a bad story and a restart giving the
  template), `agent-bridge/test/shipit-mock.test.ts`, the balance simulation for both startups,
  and the browser test `tests/e2e/ship-it-ai.spec.ts` (the wait, the AI's startup, the story; the
  creator's skip).

## K3, built

The look, in `apps/web/src/app/ship-it/`:

* **The loft** (`shipit-office.component.ts`): the meters as things in the room. The cash jar
  fills and empties with the runway; the office plant has more leaves the happier the team and
  droops and browns as morale drops; a big TV shows the users and how far to the Demo Day target;
  a cable per point of tech debt tangles under the desks; a bug per open bug crawls over the
  monitors; the whiteboard holds the sticky notes. The window goes from morning at sprint 1 to
  night by Demo Day. A desk per founder with their roles: reading the news, typing while planning,
  a hand up once they've pressed Ship it, cheering or slumped at the result. It reads the public
  view only.
* **Ship it:** a rocket lifts off with "Shipped!" and the sprint's cards fly up; then the
  result's changes pop in one by one.
* **Sticky notes going off:** at the result the notes that went off turn red and fall off the
  whiteboard; the result shows them in red.
* **Demo Day:** a stage with a sweeping spotlight, the two investors' faces (smiling and talking
  on a hit, sweating on a miss, reusing The Interrogation's faces) and the users in big numbers.
* Every animation stops under reduced motion (the rocket doesn't show at all).

Checked with screenshots at 1280×900 and 390×844: the news, planning, the Ship it moment, a
result with notes going off, Demo Day.

## K2, built

The screens in `apps/web/src/app/ship-it/ship-it.component.ts` (plain; the office comes in K3), a
lobby briefing and a home-page card. The header has the sprint, the timer and the five meters
(red when close to losing). The news shows the event and what it does; a dilemma has two vote
buttons with the count, then everyone clicks to go to the board. The board shows each card's
cost, what it says it does, its shortcut (cost and what it skips) and, for your roles, a 🔒 line
with what it really does; **Do it properly**, **Shortcut** and **Take out** on each, a capacity
bar, and **Ship it** with who has pressed. The right column is yours: your roles and what they
see, the CEO's investor and runway forecast, the CTO's sticky notes with when they go off,
Growth's next news, Support's trouble; then the wall, the people and the check-ins. The result
lists every change with its reason, the notes that went off, the ones a refactor took down and
the investor's verdict; Demo Day shows the stars, the three checks and the notes still on the
wall. A small chart shows users sprint by sprint. Browser test: `tests/e2e/ship-it.spec.ts`
(four players through a whole game, with a shortcut, insights and Ship it). Checked with
screenshots at 1280×900 and 390×844.

## K1, built

* Contracts in `packages/shared-contracts/src/ship-it.ts`: `SHIPIT_RULES`, the startup schema
  (`ShipItStartup`) and `startupProblems`, actions, views. Game type `ship-it`; socket pushes
  `shipit:state` and `shipit:me`.
* Engine, views, library and module in `apps/game-server/src/games/ship-it/`. The built-in
  startup is `games/ship-it/startups/walkies.json`: Waggle Ltd, whose app Walkies sends a little
  self-driving cart to take your dog to the park (the rival does it for cats, who refuse).
* **Changes from the draft.** Two investors, not three (one per check-in). Capacity is a fixed
  10 points a sprint at full morale (`capacityFor`: 60% at morale 0), not per player, so crew size
  doesn't change the economy.
* **The numbers** come from the engine's tables, nudged by the seed; the content only names the
  cards and events and says which kind each is. Features promise 150 users per point of cost and
  really bring 0.3–2 times that (the Designer knows); marketing promises 400 and brings 0.2–2.2
  times (Growth knows); fixes, refactors, team things and sales vary too (Support, the CTO, People
  and the CEO know). A shortcut costs half and adds 1–2 debt (the CTO knows which); its sticky note
  goes off 2–4 sprints later (one sooner at debt 7+) with its kind's damage and morale −1. A proper
  refactor takes down the note due soonest. Each sprint: debt makes one bug per 3 points, users
  grow 8% and lose 40 per open bug, the burn is 2 weeks, and sprints 3, 6 and 9 cost morale 1.
  The investors' bars (evened out in K4): users 1,200 / 3,000, bugs 3, features 2 / 5, debt 3 / 4; they bring 6 and
  8 weeks.
* **Balance** (`ship-it-balance.test.ts`, simulated crews through the real engine, 200 games
  each). The draft's numbers made it far too easy (a median of 20,000 users against 6,000, no
  crew ever broke), so features shrank, growth went from 10% to 8%, the runway starts at 12 weeks
  instead of 16 and the target is **11,000 users** (10,000 since K4, see above). Now: crews that use every role's private
  view win 91% (2.1 stars on average), crews with the same care but only the cards' own numbers
  53%, and crews that chase users and take every shortcut never (their team walks out).
* Tests: `ship-it-rules.test.ts` (13: the checks, the first sprint, roles for 3–8, the news and
  dilemma votes, opportunities, capacity and the plan, shipping and its reasons, shortcuts and
  sticky notes going off and defused, the timers, check-ins, running out of money, walking out,
  Demo Day and stars, private views, restarts), `ship-it-game.test.ts` (2: a whole game over
  HTTP and sockets with private pushes, duplicates and strangers; a restart while planning) and
  the balance simulation.

## The game in one minute

The team is the founding crew of a small, fictional startup with a ridiculous product. There are
**ten sprints until Demo Day**, and the money runs out before then unless investors are
impressed along the way. Every sprint the team plans what to build on a shared board, with too
little time for everything. Each card can be done **properly** or as a **shortcut**: a shortcut
costs half the time and pays off now, but it plants a sticky note on the wall that comes back
later as a mess ("we skipped the tests on payments" turns, two sprints later, into "everyone was
charged twice").

Each player is a founder with a role and sees something the others can't: the CTO knows which
shortcuts are about to blow up, the Designer knows which features users actually want, the CEO
knows what the next investor will ask for. Good sprints need several of those views, so the team
has to talk. Fully cooperative: the startup makes it to Demo Day together, or folds together.

* Players: 3–8 (4–6 best). 35–45 minutes: ten sprints of about 3 minutes, plus Demo Day.
* Everything is fictional: the startup, the product, the investors, the market.
* The AI writes the startup and its story; the game engine decides every number and outcome.

## The numbers on the wall

Five shared meters, each drawn as part of the office rather than a dashboard:

| Meter | What it is | Drawn as |
|---|---|---|
| **Runway** | Weeks of money left. Every sprint burns two weeks (more with bigger spending). Zero: the startup folds. | A cash jar on the shelf, emptying |
| **Users** | The number Demo Day is judged on. Grows each sprint from features and hype; bugs make people leave. | A big TV with a live counter |
| **Morale** | 0–10. Sets how much the team can do in a sprint (tired people do less). Zero: the team walks out. | The office plant, from lush to wilted |
| **Tech debt** | 0–10. Every shortcut adds to it; high debt makes new bugs appear and sticky notes go off sooner. | Cables and sticky notes piling up |
| **Bugs** | Open bugs, made by debt, rushed features and events. Each one costs users every sprint. | Little bugs crawling on the monitors |

## How a game runs

1. **The startup.** At the start the host's AI writes the startup (or a built-in one is used):
   the name, the product and its pitch, three investors with their personalities and what each
   cares about, a few non-player characters (the first customer, the rival startup), a backlog of
   about 30 cards, and about 12 events. For every card that can be shortcut it also writes **what
   goes wrong later** if it is. The server keeps the numbers; the AI never sets them.
2. **Each sprint (about 3 minutes):**
   * **The news (20 s).** One event card: an opportunity ("a famous food blogger wants a demo
     on Thursday"), a crisis ("the office coffee machine is down: morale −1 unless someone fixes
     it") or a consequence (a sticky note going off). Some events offer a choice with a visible
     trade-off.
   * **Planning (2 minutes, timed).** The board shows 5–7 cards from the backlog, each with a
     cost in time and its public effect. The team has **capacity** for this sprint (about 3
     points per player, less when morale is low). Anyone drags cards into the sprint and flips
     **properly / shortcut** on each. Kinds of card: features (users), fixes (bugs), refactors
     (debt, and they defuse sticky notes), team things (morale), sales and fundraising (runway),
     and the event's own cards.
   * **Ship it.** When half the crew (rounded up) presses **Ship it**, or the timer ends, the
     sprint ships as it stands. The engine applies it: card effects, the burn, new bugs from debt,
     users gained and lost, sticky notes that go off.
3. **Investor check-ins** after sprints 3 and 7: an investor visits and asks for something
   specific (a user number, a feature, low bugs). The CEO knew it in advance. Meeting it adds
   runway; missing it doesn't end the game, but money gets tight.
4. **Demo Day** after sprint 10: the users target is the bar. Then the reveal: the startup's
   story told end to end, from the first sprint to "where are they now".

## Roles and private information

Six roles; small crews hold two, crews of seven or eight share one (as in 3 AM Incident). Each
role sees one hidden thing, and no single role sees enough to plan well alone.

| Role | Sees privately |
|---|---|
| **CEO** | What the next investor will ask for, and the runway forecast for the next sprints |
| **CTO** | The sticky notes on the wall: which shortcut each came from and roughly when it goes off; the true debt cost of each card |
| **Designer** | Which features users really want this month (a card's true user value can be double or half what it says) |
| **Growth** | The market: next sprint's news a sprint early, and which cards ride the current hype |
| **Support** | Which bugs are hurting users most, and the early symptoms of a sticky note about to go off |
| **People** | Who is close to burning out: the true morale cost of each card, and when a team thing would pay off most |

Players can say what they see on the call and pin it to a shared notes strip; the point is that
they have to.

## Shortcuts come back to bite

This is the connected story. Every shortcut plants a **sticky note** tied to that card, with the
consequence the AI wrote for it ("The signup form never checks emails" → "Two thousand users
signed up as 'asdf@asdf'. Marketing emails are bouncing. Bugs +3, users −400."). Each note goes off
2–4 sprints later (seeded, and sooner when debt is high). A refactor card defuses one. The CTO
sees them ticking; Support notices the symptoms a sprint before. At Demo Day every note still on
the wall is read out.

Events can depend on earlier decisions too: the rival startup copies a feature you shipped, the
first customer who was promised something in sprint 2 comes back in sprint 6.

## Who decides what (AI never changes the truth)

* The **startup** (written once) is content in a strict schema: names, flavour, the text of each
  card, event and consequence, and which **kind** each card and event is (from a fixed list). The
  engine gives each kind its numbers from fixed tables, nudged by the seed, so the AI cannot make
  a game unwinnable or too easy. Checks: enough cards of every kind, every shortcutable card has
  a consequence, the investors' asks are reachable, names unique, office-safe.
* **Capacity, every meter, when sticky notes go off, the investor checks and Demo Day** are the
  engine's alone, seeded and replayable.
* At the end the AI may write the **epilogue** from the engine's facts (what was shipped, which
  notes went off, the final numbers). It only words them; a built-in template does the same.
* No player text goes into any prompt: the team's choices are cards and switches, and the
  epilogue gets them as facts.

## Without AI

Two built-in startups with all their cards, events and consequences, and a template epilogue.
Fully playable offline.

## The look

* **The office:** a small startup loft with a whiteboard sprint board in the middle, the cash
  jar, the plant, the TV with the users counter, and monitors with bugs crawling on them. A desk
  per player, in hoodies, with their role's private view as their own screen.
* **The board:** cards as sticky notes and index cards; dragging one into the sprint; the
  shortcut switch makes the card look visibly rushed (taped together).
* **Ship it:** a big button moment, then a short animation: the cards fly off the board, the
  meters move one by one with the reason for each ("+600 users: the dark-mode feature").
* **Sticky notes going off:** the note turns red, falls off the wall, and its consequence is read
  out.
* **Demo Day:** a stage, a spotlight, the users counter, the investors' faces (reusing the drawn
  faces), and the story of the startup.
* Reduced motion respected.

## AI on the host's seat

* `shipit-startup` (about 1–2 minutes, about $0.30): the whole startup at the start, while the
  screen shows "<host>'s AI is founding your startup". A built-in startup if it fails or the wait
  runs out; one retry; the game's creator can skip. In an event, one startup for all crews.
* `shipit-epilogue` (about 20 s on the quick model, about $0.03): the story at Demo Day, from the
  engine's facts. Template if it fails.
* Same rules as the other games: only a bridge on the server's own machine; the host can't see
  the tasks; a kill switch `CHAOS_SHIPIT_LIVE_AI`; a mock provider for tests and rehearsals.
  Expected cost: about $0.35 a game.

## Events and the pilot

* One startup per event (the lead crew asks; the other crews take the same one), and the same
  seeded event order, so crews are comparable. Ranking: more stars, then more users.
* Pilot report section: result and stars, startup source and AI time, the meters after each
  sprint, shortcuts taken vs notes that went off vs defused, capacity used, how long planning
  took, investor checks met, how often the timer shipped the sprint instead of the team. A run
  sheet in the pilot guide.

## Slices

K for kanban.

| Slice | What | Done when |
|---|---|---|
| K1 | Contracts, startup schema and checks, engine (sprints, capacity, cards, shortcuts and sticky notes, events, the meters, investor checks, Demo Day, scoring), one built-in startup, module | Tests: a full game won and lost (out of money, team walks out); shortcuts going off and defused; private views; invalid input changes nothing; a balance simulation of the meters |
| K2 | The screens: the board, dragging cards, the shortcut switch, private views per role, Ship it, the sprint result, investor check-ins, Demo Day; lobby and home card | Browser test: four players through a whole game |
| K3 | The look: the office, the meters as objects, sticky notes going off, the Ship it moment, Demo Day | Screenshots on laptop and phone; reduced motion |
| K4 | The host's AI: the startup and the epilogue; checks, retry, fallback; second built-in startup | Live check on the host's seat; mock provider; usage figures |
| K5 | Events (one startup for all crews), pilot report section, run sheet, docs | Event tests; docs |

## Risks

* **Spreadsheet feel.** Five meters and a backlog can look like the enterprise dashboard this
  project wants to avoid. Mitigations: few meters, drawn as office objects; short timed sprints;
  every number change comes with a funny reason; events and consequences carry the story.
* **Analysis paralysis.** Ten sprints of optimising would drag. The planning timer ships whatever
  is on the board; capacity is small (5–7 cards shown, room for 3–4).
* **One player solves it.** Private information per role means nobody can see the whole picture;
  the balance simulation checks that a team using everyone's view does clearly better.
* **Too close to Alien Survival.** The difference to feel: the sprint board and shortcuts as the
  core decision, the delayed consequences, and a clear finish line (Demo Day) rather than survival.
* **Length.** Ten sprints must fit about 35 minutes: 3 minutes each plus Demo Day. The pilot will
  tell whether eight sprints is better.

## To decide before K1

1. **Pace:** a timed planning phase (2 minutes; when it ends the sprint ships as it stands), or
   no timer (the team presses Ship it when ready). Recommended: timed, with Ship it ending it
   early.
2. **Winning:** reaching the Demo Day users target is needed to win; one star each for a healthy
   team (morale 5 or more) and a clean codebase (debt 3 or less, no sticky notes left). Or a pure
   score with no win/lose. Recommended: the target to win, plus the two stars.
3. **Private information:** each role sees one hidden thing (as above), or everything is public
   (simpler, more like a board game, but one player can run it). Recommended: private
   information per role.
