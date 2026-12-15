# Spec Telephone: plan

Status: all five slices done on 2026-11-20, ready for a pilot (second of the [office games](office-games-plan.md)). Slices S1–S5
below; each one ends with tests, docs and a working build. **S1 done** (rules and server, two
built-in clients, rules, network and balance tests). **S2 done** (the screens, a browser test).
**S3 done** (the office: the client drawn in the meeting room with a face that follows their mood
and fixed small talk, the sprint board, a desk per player showing their role, screen and whether
they've handed in; the demo reveals the chain, then ticks the checks in one by one before the score
and the client's reaction; award cards and a FIRED stamp; unsent work kept in the tab's
sessionStorage so a reload doesn't lose it). The phones still use emoji for icons.
**S4 done** (the host's AI), below.

**S4, built and checked.** Task types `spec-client` (85 s, 24 KB, result `SpecClient`) and
`spec-sprint` (60 s, 12 KB, result `SpecAiSprint`; on the bridge's quick model). Prompts in
`apps/game-server/src/games/spec-telephone/prompts.ts`.

* **The client** is asked for when the game starts, from the host's bridge on the server machine
  (event host, then the game's creator, then the team), with a screen per player. Context: a
  business idea picked by the seed, the screen count, the kit's words and the built-in companies
  to avoid. The team sees "Ann's AI is inventing your client" and a countdown; it waits at most
  90 s, and the game's creator can skip to a built-in client. The answer must pass the schema and
  `clientProblems`; one retry if at least 30 s of the wait are left, otherwise (or on a timeout,
  a skip or a host restart) a built-in client walks in and the task is cancelled.
* **Sprints 2 and 3:** the game plans the sprint (`planSprint`: which requirement changes, the new
  one, what is still unmet) as soon as the demo starts, because nothing the plan reads changes
  during the demo and the retro. The host's AI gets the plan, the scores and a few of the
  client's own lines (`voiceSamples`), and words each item plus the kickoff email. Each line must
  name its requirement's attributes (`lineProblems`) or the template line is used. Lines that
  arrive during the kickoff re-word the requests (and the email, if nobody is ready yet); after
  the PM step starts they are too late. No player text in any context.
* The simulated (`mock`) bridge writes a rehearsal client ("Rehearsal Rooms Ltd") and notes built
  from the context's own items. `CHAOS_SPEC_LIVE_AI=false` is the kill switch.
* **Live check on 2026-11-20** with the host's real Claude Code (Team seat): the client in 41.7 s
  on `claude-opus-5-5`, 1,467 tokens in and 3,266 out, about $0.10, valid first time and
  installed ("Fleece Lightning Ovine Salon", a hairdresser for sheep, with four screens whose
  every line named its attributes). The sprint-2 notes in 15.3 s on `claude-sonnet-5-5`, about
  $0.03, 16 of 16 lines passed. The first notes were in a flat voice, so the context now carries
  `voiceSamples`; rerun: 14.6 s, 16 of 16, in character ("Darlings, I still cannot find the green
  button that says "Book a Baa", and the sheep are starting to murmur."). About $0.16 a game.
* Tests: `spec-ai.test.ts` (8: the client written while the team waits, no player text and no
  peeking by the host, retry then a built-in client, too slow, skip by the creator only,
  server-machine only and the kill switch, a host restart; the notes asked at the demo with the
  plan and scores only, good lines used and a bad one replaced, too-late notes), the mock's
  answers in `agent-bridge/test/spec-mock.test.ts` (4), and `tests/e2e/spec-telephone-ai.spec.ts`
  (the wait, the skip button for the creator only, the AI's client in the browser).
* Events: see S5.

**S5 done** (pilot and events). In an event only the lead crew asks for the client, on the event
host's bridge, with a screen per player of the biggest crew; the other crews wait (they can't
skip) and meet the same client, AI or built-in (a smaller crew gets a seeded pick of its
screens). The sprint notes stay per crew, because each crew's demo differs. The pilot report has a
*Spec Telephone* section (result and stars, moods per sprint, client source and AI time or why a
built-in one came in, AI notes used per sprint, average spec length, missing work per step,
points QA won back, retro picks, sprint times) and a median spec length to judge the squeeze;
the games table counts each sprint by the client's mood. The run sheet is in
[pilot-guide.md](pilot-guide.md#spec-telephone-session). Tests: two event cases in
`events-ai.test.ts` (crews of 5 and 4 meet one AI client; the wait runs out and every crew meets
the same built-in one) and the report in `spec-telephone-game.test.ts`.

## The game in one minute

The team is a small app agency. A client (fictional, eccentric, written by the host's AI or built
in) wants an app, and every player's screen of that app goes down a chain: **PM → Designer →
Developer → QA**. Each step sees only what the step before handed over, like the party game
where a drawing turns into a sentence and back. At the **demo** the whole chain is shown on
screen, the game ticks off what the client actually asked for, and the client reacts. Three
sprints: what you got wrong comes back as nagging in the next sprint, and the client changes
their mind about what you got right.

* Players: 3–8 (1–2 work for testing). About 25–30 minutes. Fully cooperative: one score.
* Everyone works at the same time: with 4 players there are 4 screens, and in each step every
  player does one job on a different screen. Over a sprint everyone is PM once, Designer once,
  Developer once and QA once, each time on a different screen.
* The talking happens at the demo (and the retro vote): everyone sees how "a purple button with a
  ghost that says Boo" turned into a yellow slider with a cat on it, and who did it.

## A sprint

| Step | Who sees what | What they do | Time |
|---|---|---|---|
| Kickoff | Everyone: the client's email (the intro, or their mood after the last demo) | Read it out; ready | 30 s or all ready |
| PM | The client's request for this screen (rambling, with red herrings) and, from sprint 2, the screen as built so far | Write a spec, at most 200 characters | 75 s |
| Designer | Only the spec (and the screen so far, faded under the canvas) | Sketch the screen on a phone-shaped canvas: ink, the six kit colours, a rubber | 90 s |
| Developer | Only the sketch (and the screen so far, which they edit) | Build the screen from a kit: up to 6 widgets, each a kind, a colour, an optional icon and a label | 120 s |
| QA | The client's original request and the build | Make at most 2 fixes (change one thing about a widget, move it to the top or bottom, or remove it) | 45 s |
| Demo | Everyone, one screen at a time | The chain unfolds; the checklist ticks; the client reacts. Anyone can move on | about 20 s per screen |
| Retro | Everyone | Vote on one change for the next sprint (not after sprint 3) | 45 s or all voted |

A step ends when everyone handed in, or when time runs out (the browser hands in what you have 2 s
before the end; nothing handed in counts as an empty spec, a blank sketch, an unchanged screen or
no fixes).

Who does what: in sprint *k*, step *j*, screen *s* is worked on by player `(s + j + k − 1) mod N`.
With fewer than 4 players someone works twice on one screen; that is fine for testing.

### The kit

* Kinds: **button, toggle, slider, text, picture, counter**.
* Colours: **red, orange, yellow, green, blue, purple** (the same six on the Designer's palette).
* Icons (16): cat, dog, duck, fish, plant, cactus, coffee, pizza, cake, ghost, rocket, crown,
  heart, star, bell, moon.
* Label: up to 20 characters, typed by the Developer (or QA).
* Order: top to bottom; a requirement may say "at the top" or "at the bottom".

### Requirements and scoring (decided by the game alone)

Each screen has hidden **requirements**, each a widget with a kind and two extras (colour, icon,
label or position): "a purple button that says *Boo*", "a picture of a moon at the top".

* Sprint 1: 3 requirements per screen. Sprint 2 adds one and changes one ("make the Boo button
  blue now"); sprint 3 the same, so a screen ends with 5. Requirements are never dropped: an unmet
  one stays and the client nags about it.
* The screen carries over: from sprint 2 the Developer starts from the screen as it was after QA,
  so what was right stays right unless someone breaks it.
* Score of a screen: each requirement is paired with at most one widget (the best pairing for the
  team); a requirement scores the share of its attributes the widget matches (kind, colour, icon,
  label, position). Labels match ignoring case, spaces and punctuation, with one typo allowed per
  5 letters. Widgets that match nothing are scope creep: each adds half a requirement to the
  total. Score = points / (requirements + ½ × extra widgets).
* The client's reaction to a screen: **delighted** (90% and up), **fine** (60% and up), **upset**.
* A sprint's **client mood** is the average screen score. The game's stars come from the average
  of the three sprints: 3★ at 90%, 2★ at 75%, 1★ at 55%. One star or more and the client renews
  the contract (victory); none and the agency is fired.
* Balance (`spec-telephone-balance.test.ts`, simulated teams where each detail survives the chain
  with some chance, widgets get lost or added, and QA fixes the worst mistakes): a sharp team
  (88% of details survive) averages 96% and gets 3★; an ordinary team (72%) climbs from 74% to 88%
  over the sprints and mostly gets 2★; a chaotic team (45%) averages 43% and is fired. Partial
  credit and carried-over screens are generous, so the thresholds are high; the pilot will tell.

### The retro (team vote, sprints 1 and 2)

Three of four options, picked by seed; the winner applies to the next sprint only:

* **More whiteboard time**: Designer +30 s.
* **Pair programming**: Developer +30 s.
* **An extra QA fix**: QA gets 3 fixes.
* **Longer specs**: PM +15 s and 400 characters.

## Content

**Changed from the first sketch (2026-11-20):** QA was going to tick an acceptance checklist, and
the score would come from the ticks. That would let QA mark everything as done, so QA now *fixes*
the build instead (two changes, with the original request in front of them) and the game scores
the result itself.

**The client** (built-in JSON in `games/spec-telephone/clients/`, or written by the host's AI in
S4) has a company, a contact, the app's name and pitch, a kickoff email, one **screen** per player
(8, so any crew fits) and a voice:

* A screen: its title, an opening line, the sprint-1 requirements, each with **one sentence in the
  client's voice** that must mention every attribute (the kind's word, the colour, the icon, the
  label in quotes, "top"/"bottom"), an optional red herring, and 4–6 spare labels for later
  sprints.
* The voice: nag lines (`{req}` is replaced by the requirement in plain words), change lines
  (`{old}` → `{new}`), new-feature lines, reactions for each band, a sprint email for each band,
  and the closing letters (renewed or fired).

The checks (strict schema plus rules): enums only, unique screen titles, exactly 3 requirements
per screen with kind + 2 extras, at most one "top" and one "bottom" per screen, labels 1–20
characters, every line mentions its attributes, no markup or links.

**Sprints 2 and 3** are planned by the game: which requirement changes and how, and the new one
(seeded, from the screen's spare labels). The text comes from the voice templates; in S4 the
host's AI may write those lines instead, in the client's voice, from the requirements and which
of them were met. **It never sees what players wrote or drew** (specs, labels and sketches stay
out of every prompt), the same rule as Launch Night.

## Privacy

* During the steps, the shared view says only who has handed in. Your private view holds just your
  current job's input. A spec, a sketch or a build reaches the next step's player alone.
* At the demo the screen's whole chain becomes visible to the crew (and stays in the game's
  history). Nothing leaves the game.
* The game's creator can veil a sketch at the demo (as in Creature Lab).

## Slices

* **S1 (engine and server)**: contracts, rules (rotation, steps, timers, requirements, scoring,
  carry-over, changes, retro, stars), two built-in clients with 8 screens each, the module (one
  transaction per change, idempotent actions, private pushes, restart recovery), rules and network
  tests, and a drift simulation to check the star thresholds.
* **S2 (playable screens)**: the game page, the PM's spec box, the phone-shaped sketch canvas, the
  widget kit, the QA bench, the demo and the retro; a browser test.
* **S3 (look)**: an office scene, rendered phone screens, the demo as an animated chain, the
  client's face and moods, awards (clearest chain, QA hero, most creative interpretation).
* **S4 (the client from the host's AI)**: the client at the start (waiting at most 90 s,
  skippable), the sprint-2/3 lines and emails after each demo, the checks, one retry, the built-in
  client and templates as the fallback, the mock provider, a live check on the host's seat.
* **S5 (pilot and events)**: pilot report section, run sheet, events (crews share the client),
  docs.

## Risks

* **The PM step can feel like copying.** The request is wordy with red herrings and the spec is
  short; check in the pilot whether 200 characters is the right squeeze.
* **Sketching on a trackpad is slow.** 90 s and a phone-shaped canvas; labels can be scribbled.
  The demo is funnier for it.
* **Silent steps.** Players work alone for about 5 minutes per sprint; the demo and retro are where
  the call comes alive. If the pilot says it's too quiet, shorten the steps before adding rules.
* **AI text that doesn't mention a requirement** would make the game unfair, so every line is
  checked against its attributes and a failure falls back to the template line.
