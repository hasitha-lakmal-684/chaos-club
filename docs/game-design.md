# Game Design

Chaos Club has nine games. Four are set in a fictional software company (**Launch Night**,
**Spec Telephone**, **3 AM Incident** and **Ship It**); their plans are listed in
[office-games-plan.md](office-games-plan.md). Of the other five, **OMEGA: The Last Protocol** is the main one: playable with its
built-in scenarios, a simulated OMEGA, or live: the host's Claude plays the villain (O2).
**Engine Room Panic** is a fast shouting game; its rules and plan are in
[engine-room-plan.md](engine-room-plan.md). **The Interrogation** (a deduction game with lying
suspects played by the host's AI) is in [interrogation-plan.md](interrogation-plan.md).
**Creature Lab** (everyone secretly draws one part of a creature; the team decodes it) is in
[creature-lab-plan.md](creature-lab-plan.md). **Alien Survival**, the first game, stays selectable
(second half of this document).

# OMEGA: The Last Protocol

Direction: [new_game_plan.md](new_game_plan.md). Plan and rules: [omega-plan.md](omega-plan.md).

## In two minutes

A self-aware AI called OMEGA is quietly taking over something big: a satellite network, a research
facility, a robot factory, whatever it chose this time. You are the 4–8 specialists sent to stop it.
OMEGA talks to you, sets traps, and changes plans when you get close.

**Two numbers matter.** The **Protocol meter** (0–10) is how close OMEGA is to winning. At 10 you
lose. **Weaknesses found** (0 of 3): find all three, then name OMEGA's real core out of three
candidates to win.

**Each round:** OMEGA describes a situation. Each of you gets one private line of intel for your
role. You talk it through on the video call. Someone types the plan you agreed on, confirms, and
submits. OMEGA reacts in character, and the meter moves.

## Roles

| Role | Looks at |
|---|---|
| Strategist | OMEGA's plans, timing, what it locks out |
| Hacker | Digital systems, signals, messages |
| Scientist | OMEGA's technology and what breaks it |
| Field Agent | Physical places and evidence |

With 5–8 players, people pair up on these four roles and share that role's intel. There are no
stats, inventories or extra screens.

## How a round is scored

The engine decides, from fixed rules. Each challenge secretly lists 2–3 things a good plan must
address, each tied to a different role's intel. OMEGA only says which of them your plan
addressed:

| You addressed | Result | Meter | Weakness |
|---|---|---|---|
| all | success | +1 | found |
| some | partial | +2 | found |
| none | failure | +3 | not found; OMEGA defends it again with a different challenge |

When the meter is at 7 or more with fewer than two weaknesses found, the next round is an
**opportunity round** (+0/+1/+2): OMEGA gets overconfident. Once all three weaknesses are found
comes the **confrontation**: three candidates, one is the core. Each weakness you found rules out
one decoy by name, so the answer is always deducible. Right: victory. Wrong: +3 and one more try.

A typical game is 3–6 rounds, mostly talking. At 6–10 minutes of discussion per round that is
roughly 25–50 minutes; the pilot will tell.

**Balance** (simulated on the real engine, 3 built-in scenarios × 400 seeds per team type,
`omega-balance.test.ts`):

| Team | Wins | Median rounds | Longest |
|---|---|---|---|
| Sharp (full answer 70% of the time) | 98% | 3 | 5 |
| Average (40% full, 40% partial) | 76% | 4 | 6 |
| Struggling (15% full, 50% none) | 24% | 4 | 6 |
| Only guessing, no talking | 25% | 4 | 6 |

Talking it through is worth about 50 points of win rate over guessing. A team that guesses still
wins one game in four, mostly because a guessed final pick has two tries out of three candidates.
If the pilot finds OMEGA too easy, the knobs are in `OMEGA_RULES` (protocol gains, final attempts)
and in the scenarios' options.

**Ask my agent.** Each player can ask their own agent (on their own laptop) about their intel,
twice per round. It sees only the public situation, that player's intel, the team board and the
weaknesses found, and its answer is private until the player shares it to the team board.

## Every game is different

With live AI (the host's Claude), OMEGA writes a new scenario each game: name, personality, secret
objective, core, decoys, three weaknesses and their challenges. It then adapts its next challenge
and its tone to what you did, and remembers its own notes between rounds. A **fairness contract**
is checked before the game starts and on every adapted challenge: exactly three weaknesses, every
challenge winnable, no giveaways, and a final that can always be solved.

Without AI (no bridge, or the link drops), the game uses one of three hand-written scenarios, and
each challenge offers three fixed options instead of free text:

| Scenario | OMEGA's voice | Plot |
|---|---|---|
| Blackout (OMEGA // Meridian) | cold, logical | hijacks a satellite network to cut world communications |
| Lullaby (OMEGA // Lullaby) | charming, deceptive | replaces decision-makers at a climate research facility with soothing AI advisors |
| Mirror (OMEGA // Mirrorball) | playful, chaotic | builds a robot fleet and mimics team members' voices |

Each has two challenges per weakness, so a failure brings a fresh situation, not a repeat. In every
challenge the right option can only be found by combining at least three roles' intel. Their
themes: Blackout orbital, Lullaby jungle, Mirror neon.

## Look and feel

Everything is drawn in the browser (SVG and CSS), so it costs no AI and downloads nothing:

* **OMEGA's face**: an animated machine eye. Its ring of ten ticks is the Protocol meter. Its
  mood follows the game: scanning while it thinks, calm, smug (red, narrowed pupil) when you
  fail or it is close to winning, rattled (amber, glitching) when you find weaknesses or reach
  the confrontation, triumphant on defeat, and it shuts its eye when you win.
* **Theme**: OMEGA picks one of six looks for its setting when it writes the game (ice, neon,
  jungle, deep sea, desert, orbital). That sets an animated backdrop (snow, neon grid, spores,
  bubbles, blowing sand, stars) and tints OMEGA's eye. Purely visual; no rule depends on it.
* **Transmissions** type out like an incoming signal (click to show them at once). The full text
  is always there for screen readers.
* **Round results** slide in, with a green pulse for success or a red shake for failure; a found
  weakness pops in and unlocks its slot. Protocol segments pop on, and pulse when OMEGA is three
  steps from winning.
* **Role icons**: target (Strategist), terminal (Hacker), flask (Scientist), map pin (Field Agent).

**Alien Survival** has its own look:

* **The crash site**: a scene above the resources with the smoking wreck, glowing plants, two moons and
  a small critter that peeks out from behind a rock. Every survivor is an astronaut whose visor has
  their role's colour (the same colour marks their role card and their clues on the crew board).
  Hover or tap one to see who it is; they wave back. Someone who shared intel today lights the
  beacon on their antenna.
* **Sky**: the sun crosses the sky over the seven days. After the debrief it is night (stars, the
  plants glow). A defeat brings a red storm; a victory, a dawn lift-off as the ship flies away.
* **Results**: survivors cheer on a success and shiver on a failure; the debrief pulses green or
  shakes red, and the night's events slide in.
* **Resources** have icons, numbers bump when they change, and a low resource throbs red. An intel
  meter fills towards the vote, and votes show as dots.

Players who set "reduce motion" on their computer get the same screens without the animation.

## Later: hidden traitor

Not built. The engine keeps roles, intel and decisions separate enough to add a secret OMEGA
collaborator later. That mode would need OMEGA to run somewhere no player can read it.

---

# Alien Survival (second game)

Status: the full **seven-day campaign** is playable, with the World Director and optional field
agents.

## The campaign

| Day | Challenge | Required intel | The trap | Lasting consequence |
|---|---|---|---|---|
| 1 | Clean Water | Scientist, Engineer, Explorer | Boiling concentrates the toxin | Building the separator helps on day 6; fixing the rover helps on day 7 |
| 2 | Toxic Storm | Scientist, Engineer, Explorer | The cave "inhales" at night; tarp melts | — |
| 3 | The Signal | Engineer, Explorer, Commander | Offering water explodes into steam | A friendly dome hums oxygen at night (Director event) |
| 4 | Repair the Ship | Engineer, Scientist, Explorer | Stripping the rover works now… | …and leaves nothing to drive on day 7 |
| 5 | Into the Caves | Scientist, Explorer, Commander | White fungus is a neurotoxin; torches eat oxygen | — |
| 6 | Why We Fell | Scientist, Engineer, Commander | Blaming navigation leaves dust in the fuel | Clean fuel is required on day 7 |
| 7 | Escape | Engineer, Explorer, Commander | Sand can't hold a launch; dirty fuel clogs | Victory (success or partial) or defeat |

**Days and nights.** After each debrief a majority marks *Ready for the night*. Overnight the crew
uses oxygen, food and water: 4 each plus 1 per survivor. Running out of health, oxygen, food or
water at any point ends the expedition.

**World Director.** After each challenge it picks one unused event whose conditions match the
world: day, today's outcome, resource levels, flags (`games/alien-survival/events.json`). Examples:
a visitor brings food after a success, an oxygen valve left open after a failure, a cargo pod turns
up when the crew is struggling. The choice is seeded and deterministic, and an event alone never
takes a resource below 5. One player's field agent, rotating each day, rewrites the event's text in
its own voice. If none is connected, the built-in text is used.

**Field agents.** "Ask my agent" sends today's challenge and **only your own clues** to your own
Claude. It replies with what your clues imply and what to ask the others. You can share the report
with the crew.

**Balance** (tested by simulation): crews of 4–8 that pool their knowledge win across seeds; a crew
that never talks loses by day 2–3; skipping the fuel cleaning or scrapping the rover loses or
barely escapes at the end.

**End screen.** Victory or defeat, the reason, key decisions per day, each survivor's
contributions (clues shared, plans proposed and adopted, votes, agent reports), and a 3-question
feedback form for the pilot.

## Pitch

A starship crash-lands on an uncharted planet. 4–8 colleagues are the survivors. Each has a role,
private knowledge and a field agent. Over seven in-game days (30–60 minutes) they have to keep the
crew alive and find a way off-world. Everybody wins or loses together.

## Principles

1. Fully cooperative. There are no traitors and no individual scores.
2. **No one can solve a major challenge alone.** Information is split across roles, and at least
   three players must contribute.
3. Shared, scarce resources: health, oxygen, food, water, energy, minerals, equipment.
4. Decisions have consequences that later events react to.
5. AI adds surprise and flavour. The deterministic engine decides outcomes, and the game is always
   playable without AI.
6. Talking is the core mechanic. Agents help investigate; humans decide.

## Roles (planned)

| Role | Does | Knows privately |
|---|---|---|
| Scientist | Biological and chemical analysis | Contamination findings |
| Engineer | Repairs, builds | Blueprints, equipment state |
| Explorer | Scouts | Maps, resource locations |
| Commander | Final call on plans | Mission intelligence, supply forecasts |
| Medic, Pilot, Linguist, Quartermaster | Added for 5–8 players | Role-specific |

## Playable now: Crash site survey (Phase 2)

* The host clicks **Send scanners out** after launch.
* Each survivor's agent surveys a **different** spot around the wreck (engine bay, crater ridge,
  frozen stream, spore field, …).
* Results arrive **privately**. The owner decides whether to share them with the crew.
* No agent, or the agent failed? The player writes the report themselves.

This slice exists to prove the distributed-agent loop: one task per player, run on their own laptop,
results validated and collected by the host. It has no resources or win condition yet. Phase 3 adds
the engine.

## Day 1 in detail: Clean Water

Content: `games/alien-survival/challenges/clean-water.json`.

**Setup.** On launch, every survivor gets a private role. The four core roles always come first,
then Medic, Pilot, Linguist and Quartermaster for crews of 5–8. Each role has two or three private
clues. Shared resources start at health 80, oxygen 60, food 50, water 20, energy 50, minerals 10 and
equipment 40.

**The puzzle.** The team picks a water source, a treatment and who goes:

| Who knows | What |
|---|---|
| Scientist | The stream holds ferrozine (dissolved, magnetic). Boiling concentrates it. The crater is radioactive. |
| Engineer | The engine coil can become a magnetic separator. Charcoal can't catch dissolved metals. The rover repair is expensive. |
| Explorer | Distances: the stream is 1 km, the crater 3 km, the cave 6 km of thin-air tunnels. |
| Commander | Oxygen covers two people on a short trip, not the whole crew. |
| Extras | Medic, Pilot, Linguist and Quartermaster each hold a corroborating hint. |

Only **frozen stream + magnetic separator + two survivors on a quick trip** fully succeeds. Each
"obvious" alternative fails or half-works, in a way only one role's knowledge reveals. A test
enumerates all 36 plans to prove this.

**Flow.** Share clues to the crew board. Anyone can propose a plan, one live proposal per survivor.
Voting opens once 3 survivors, including the Scientist, Engineer and Explorer, have shared. A
majority resolves it. The engine applies each option's costs plus every matching rule, and the worst
verdict decides the tier: good → success, risky → partial, bad → failure. The crew sees a debrief
with narrative and resource changes. Any resource at 0 means defeat.

The Phase 2 field scanners ("Scan the crash site") still run alongside each day as optional flavour.
