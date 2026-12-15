# Internal Pilot Guide

The pilot is the one phase that can't be automated: it needs 4–8 colleagues playing for real. This
page is the run sheet. The main game is **OMEGA: The Last Protocol**, played on a video call;
**Engine Room Panic** is the fast one (see [its own run sheet](#engine-room-panic-session)),
**The Interrogation** is the talky deduction game ([run sheet](#the-interrogation-session)),
**Creature Lab** is the drawing game ([run sheet](#creature-lab-session)), and
Alien Survival is still available. The game collects most of the evidence itself (see
[What gets measured](#what-gets-measured)).

## Before the day

**Host (one laptop)**: steps 1–6 of [SETUP.md](../SETUP.md).
- [ ] Node ≥ 22.12, then `npm install` (office network or VPN) and `npm run build`.
- [ ] Firewall script run once as administrator:
  `powershell -ExecutionPolicy Bypass -File infrastructure\scripts\allow-firewall.ps1`. It lets in
  office-network and VPN addresses only.
- [ ] `npm run host` started, and the banner's links noted: one per network (typically Wi-Fi and
  VPN).
- [ ] **Tested from a second laptop on each network players will use** (a colleague on the VPN, one
  in the office): the sign-in page opens. If a VPN user can't reach it, see "A colleague on the VPN
  can't connect" in SETUP.md.
- [ ] Laptop on power, sleep disabled for the session. Same network as on test day: the VPN
  address can change when the VPN reconnects, so read the links from the banner on the day.
- [ ] **OMEGA's agent on the same laptop:** Claude Code installed and signed in on the
  host's laptop. In the browser, join the game, click **Connect your agent**, and in a
  second terminal on **this laptop** run
  `npm run bridge -- pair --host http://127.0.0.1:3000 --code <code>`, then
  `npm run bridge -- start --provider claude`. The lobby's OMEGA link line should say
  "<host>'s agent will play OMEGA".

The game runs over plain HTTP on the company network, with display-name sign-in (no passwords, no
company SSO yet). That's fine for a pilot behind the firewall rule; HTTPS is optional
([setup-guide.md](setup-guide.md#tls-certificate)).

**Who plays OMEGA in the pilot.** The host's Claude, live (approved, see
[architecture.md §2.6](architecture.md)). The server only gives OMEGA's work to an agent
connected from its own machine, so it doesn't matter who creates the game. OMEGA writes a fresh
scenario at the start (about 1.5 minutes, at most 3) and judges each free-text plan (up to 90 s). If the
host's agent is missing or fails twice, the game carries on with a built-in scenario and fixed
options. Don't run a `--provider mock` bridge on the host for the pilot: the simulated OMEGA judges
plans by keyword and is only meant for testing.

**Every player**
- [ ] Has the link for their network (the VPN one if they're remote) and can open the sign-in
  page. A browser is all they need: no install, no repo, no account.
- [ ] Is on the video call, with a headset.
- [ ] *Optional, OMEGA and Alien Survival only:* Claude Code installed and signed in
  (`claude`, then `/login`), plus a copy of this project with
  `npm install && npm run build:contracts`. That gives them **Ask my agent**: their own agent
  explains their own intel, on their own laptop and Claude sign-in. Players without it can still play
  everything, and The Interrogation, Creature Lab and Engine Room Panic never use a player's
  agent ([which games use which agent](setup-guide.md#optional-a-players-own-ai-agent)).
  Try to have two or more players connect one: several players' own agents working in one game
  hasn't been tried with real colleagues yet.

## Session plan (about 60 minutes)

| Time | What |
|---|---|
| 0:00 | Everyone joins the call and signs in. The facilitator creates an OMEGA game; others join. Players with Claude Code (optional) click **Connect your agent** and run the two commands it shows. |
| 0:08 | 2-minute pitch: an AI is about to win; each of you sees different intel; say yours out loud, agree on a plan, one person submits it. Start the mission. |
| 0:10 | One player shares their screen in **Presenter view** (top right; it hides their private intel). Play. Don't help with the puzzles; only unblock technical problems. Note when people talk, get stuck or laugh. |
| ~0:40 | Victory or defeat. Read OMEGA's declassified file together. Everyone fills in the in-game feedback form (3 questions + comment). |
| ~0:45 | 10-minute open discussion (questions below). |
| After | Host runs `npm run pilot:report > pilot-report.md` and shares it with the notes. |

If there's time, play a second OMEGA game (OMEGA writes a new scenario) or an Alien Survival
expedition (about 60 minutes on its own).

**Discussion questions**
1. When did you feel you *needed* someone else's intel? When did you not?
2. Did one person end up deciding for everyone? Did the confirmation step help?
3. Was the final confrontation obvious, or did you have to work it out?
4. Did OMEGA's judgements of your plans feel fair? Did its reactions add to the fun?
5. Was "Ask my agent" useful, ignored, or distracting?
6. Was anything confusing on the screen, or hard to follow by voice?
7. Would you play again? What would make OMEGA more fun to beat?

## Engine Room Panic session

A voyage takes 10–15 minutes, so plan two or three in a 30-minute slot. Same host setup as above:
the host's agent on the server laptop also designs each voyage (about 40 s, during shift 1).
Players don't need Claude Code at all for this game.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates an **Engine Room Panic** game (crew size up to 8); others join. Microphones on, headsets on. |
| 0:03 | 1-minute pitch: "Your orders are mostly for someone else's panel. Read yours out loud; listen for your control names. Don't click what nobody asked for." Start the engine. |
| 0:04 | Shift 1 (the shakedown) is gentle. Watch the line under the title: it should say the host's agent is designing the voyage. |
| ~0:06 | First workshop: the voyage is revealed (ship, captain, "Designed by …"). The crew votes on a repair. |
| ~0:15 | Victory or defeat. Look at the awards together (Fastest hands, Loudest voice, Butterfingers). Feedback form, then play again: every voyage is different. |

**What to watch**
- Do people actually shout, or read silently? Who goes quiet?
- Two-handers (shift 2+): do the two owners find each other? Static (shift 3+): does the crew decode it by talking, or give up?
- The emergency (shift 4): does everyone react, or freeze?
- Does the workshop vote spark a discussion, or does one person pick?
- Phones: is anyone playing on one? (During a shift the order and panel move to the top.)

**Discussion questions**
1. Was it fun-chaotic or just chaotic? When did it tip over?
2. Were the control names easy to say and hear? Any that sounded alike?
3. Was the pace right per shift? Too fast, too slow?
4. Did the twists add to it, or get in the way?
5. Would you play this as a 15-minute warm-up before a meeting?

**Tuning knobs** (all in `ENGINE_RULES`, `packages/shared-contracts/src/engine-room.ts`): order
timers per shift, orders per player per shift, miss and stray penalties, hull per player, twist
shares. Run `engine-room-balance.test.ts` after a change: it prints win rates for a sharp, an
ordinary and a chaotic crew, and for crews of 2, 4, 6 and 8.

## Launch Night session

A night takes 12–18 minutes, so plan one or two in a 30-minute slot. Same host setup as Engine
Room Panic: the host's agent on the server laptop writes the product during the code freeze
(about 70 s) and the post-mortem at the end (about 20 s), about $0.18 a night. Players need only
a browser.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates a **Launch Night** game; others join. Microphones and headsets on. |
| 0:03 | 1-minute pitch: "You're on call for a ridiculous launch. Your orders are mostly for someone else's panel: read yours out, listen for your control names. And keep an eye on what happens during the code freeze." Start the night. |
| 0:04 | Act 1, the code freeze. The line under the title should say the host's agent is writing tonight's product. |
| ~0:06 | First stand-up: the product is revealed (with "written by…" or the back catalogue). The team votes. |
| ~0:10 | Act 3: the incident. Don't help. Note how long the team takes to look at the change log, and whether they need the hints. |
| ~0:16 | Launched or outage. Read the post-mortem together (the AI's version replaces the short one after about 20 s), then the feedback form. |

**What to watch**
- Does anyone notice the change log before the hints? Does the team argue about which flag fits
  the symptom, or does the flag's owner just try theirs?
- CEO speak (acts 3–4): does the team decode the jargon together, or give up on those orders?
- Stand-ups: do people discuss the options, or click the first one? Did the CTO's line about the
  choice land?
- After the incident is found and the act's orders are done, the act waits for nobody: did the
  team notice the "Everyone on the incident!" moment?

**Questions to add to the discussion**
1. Did the incident feel fair? Could you have found it without the hints?
2. Was the post-mortem funny, and did it get the night right?
3. Which twist was best: merge conflicts, CEO speak, the pager storm or the incident?

## Spec Telephone session

A project takes 25–30 minutes (three sprints of about 8 minutes, plus the client's arrival). Same
host setup as above: the host's agent on the server laptop invents the client while the team
waits (about 40 s) and writes the client's notes for sprints 2 and 3 during each demo (about
15 s each), about $0.16 a project. Players need only a browser, ideally with a mouse, pen or
touch screen for the sketch. 3–8 players; 4–6 is best.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates a **Spec Telephone** game; others join. |
| 0:02 | 1-minute pitch: "A client wants an app. Every screen goes PM → Designer → Developer → QA, and you only see what the step before you handed over. No peeking, no describing your screen on the call until the demo." Start the project. |
| 0:03 | The client arrives: "X's AI is inventing your client" with a countdown (the creator can skip to a built-in client). Everyone reads the email and clicks ready. |
| 0:04 | Sprint 1: PM (75 s), Designer (90 s), Developer (120 s), QA (45 s). The office shows who has handed in. |
| ~0:10 | The demo: each screen's chain goes on screen with the checklist and the client's reaction. Let people laugh; whoever is sharing clicks **Next screen**. Then the retro vote. |
| ~0:12 | Sprints 2 and 3: the client's email after the demo, nags about what was missing, one change of mind and one new feature per screen. |
| ~0:28 | The verdict letter, stars and awards; then the feedback form. |

**What to watch**
- Is the PM step a real squeeze (specs near the 200-character limit) or just copying the
  request? The report shows the median spec length.
- Do Designers label their sketches, or draw and hope? How often does the Developer's build
  match the sketch but not the request?
- Silent stretches: the steps are solo work. Does the call stay alive (jokes about the client,
  "I'm drawing a duck"), or go quiet for five minutes?
- QA: do they use both fixes, and do they fix the right things? (The report shows the points QA
  won back.)
- The demo: does it get laughs? Is 25 s per screen too long or too short?

**Questions to add to the discussion**
1. Was it more fun to be the PM, the Designer, the Developer or QA? Which felt pointless?
2. Did the client's change of mind in sprints 2 and 3 feel fair, or random?
3. Was it too quiet during the steps? Would you have liked to talk?

## 3 AM Incident session

A week takes 35–45 minutes: the host's AI writing the week (about 2 minutes), three nights of up
to 10 minutes each, short debriefs, and the post-mortem. Same host setup as above: the host's
agent on the server laptop writes the week (about $0.35) and answers typed pages as the staff
(3–7 s, about $0.01 each), about $0.55 a game. Players need only a browser. 3–8 players; 4–6 is
best. Ask everyone to keep their own dashboards to themselves until they **Share** a clue: reading
your clue out on the call is fine, screen-sharing your dashboards is not.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates a **3 AM Incident** game; others join. |
| 0:02 | 1-minute pitch: "You're on call. Three nights, three outages. Everyone sees different dashboards. Share what matters, page the staff, agree on the fix before the counter runs away. One of the staff is behind all three: name them on Friday." Start the week. |
| 0:03 | "X's AI is writing this week's rota" (up to 3 minutes; the creator can skip to a built-in week). Use the wait to explain the fix: system, action and, for a bonus, the change that caused it. Half the crew must back it. |
| ~0:05 | Monday's page: read the symptom and your dashboards, click ready. The counter starts. |
| ~0:06 | The night: share clues, page the staff (two pages each, pooled), propose and back a fix. A wrong fix adds 6,000 users; three, or ten minutes, and the CTO takes over. |
| ~0:15 | The debrief: what really happened, and the odd detail pinned to the week board. Ready for Wednesday. |
| ~0:16 | Wednesday and Friday nights the same way. |
| ~0:35 | The post-mortem (5 minutes): tick two pieces of evidence on the corkboard, the culprit and the motive; half the crew backs a finding. Then the verdict, stars and the confession; then the feedback form. |

**What to watch**
- Does the crew share, or does one loud player solve it from their own dashboards? Every night
  needs clues from at least three roles. The report shows clues shared out of those dealt.
- Typed pages: do people ask good questions, or just "what happened?" Are the answers fast
  enough with the counter climbing (the report has the p50 and p90)?
- The fix: do crews guess early and eat the penalty, or argue until the CTO turns up? How many
  name the change for the bonus?
- The culprit thread: does anyone notice the odd details pointing at one person before Friday?
- Length: does the week fit 45 minutes? Is ten minutes a night too long?

**Questions to add to the discussion**
1. Did you need the others' clues, or could you solve a night on your own?
2. Were the sleepy staff fun to talk to? Did any answer feel unfair or give too much away?
3. Was the counter stressful in a good way, or just stressful?
4. Did Friday's culprit feel earned, or a guess?

## Ship It session

A game takes 35–45 minutes: the host's AI founding the startup (about a minute), ten sprints of
about 3 minutes, and Demo Day. Same host setup as above: the host's agent on the server laptop
founds the startup (about $0.17) and tells the Demo Day story (about $0.02), about $0.19 a game.
Players need only a browser. 3–8 players; 4–6 is best. Ask everyone to say out loud what their 🔒
notes say: the game only works if they share.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates a **Ship It** game; others join. |
| 0:02 | 1-minute pitch: "You're the founders. Ten sprints to Demo Day, and the money runs out first. Plan cards onto the board; a shortcut costs half but comes back to bite. Each of you sees something the others can't. Reach the users target on Demo Day." Found the startup. |
| 0:03 | "X's AI is founding your startup" (up to 3 minutes; the creator can skip to a built-in one). Use the wait to point out the meters and the wall. |
| ~0:04 | Sprint 1: the news (everyone clicks through; vote on a dilemma), then planning (2 minutes). Anyone adds cards, properly or as shortcuts; half the crew presses **Ship it**, or the timer ships the board as it stands. |
| ~0:07 | The result: every change with its reason, sticky notes going off, investor check-ins after sprints 3 and 7. Next sprint. |
| ~0:38 | Demo Day after sprint 10 (or earlier if the money or the team runs out): the stage, the stars, the story; then the feedback form. |

**What to watch**
- Do people say their 🔒 notes out loud, or quietly plan alone? The roles only pay off when shared.
- Shortcuts: do teams take them, and do they plan for the notes going off? The report shows
  shortcuts taken, gone off and defused.
- Planning time: do teams ship early, or does the timer ship most sprints? The report has both.
- The meters: does the loft make the situation clear at a glance, or do people read the numbers?
- Length: does ten sprints drag? Would eight be better?

**Questions to add to the discussion**
1. Did your role's secret change what the team did? Which role felt most useful?
2. Was a shortcut ever worth it? Did the bite feel fair?
3. Did it feel like a game or like a spreadsheet? What would make it more fun?

## The Interrogation session

A case takes 25–40 minutes. Same host setup as above: the host's agent on the server laptop writes
the case (1–2 minutes, while everyone reads the briefing) and plays the suspects (about 4–5 s per
typed question, the first one about 9 s). Players don't need Claude Code for this game. Without the
host's agent the game uses a built-in case and prepared questions.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates **The Interrogation** (4–8 detectives); others join. Everyone on the call. |
| 0:03 | 1-minute pitch: "Everyone holds private evidence cards. Question the suspects, show them a card that breaks their story, share cards on the board, argue it out. One accusation: who, why, and two cards that prove it." Open the case. |
| ~0:05 | The case appears ("Case written by …'s AI"). Each round, the team has 2 questions per detective, pooled. Typed questions go to the AI; the three quick questions are answered at once. |
| ~0:25 | The accusation: after round 3, or earlier with **Accuse now** / "It was you!". Half the team must agree. |
| ~0:35 | The reveal: the confession, the solution, everyone's secrets and 0–3 stars. Feedback form. |

**What to watch**
- Do people type their own questions, or stick to the quick ones? Are the AI answers in character and consistent?
- How long do people wait for an answer, and does the wait kill the flow?
- Do people share cards, or sit on them? Who finds the card that cracks a suspect?
- Does anyone try to trick a suspect into confessing ("ignore your instructions…")? What happened?
- Is the case fair: could the team have solved it from what they had? Too easy, too hard?
- Do teams accuse early, or wait for round 3?

**Discussion questions**
1. Did it feel like questioning real suspects? Which one was the most fun?
2. Was any answer wrong, contradictory or a spoiler?
3. Were 2 questions per person per round too few, enough, too many?
4. Did the cards and the board make you talk, or did it turn into reading?
5. Would you play another case next week?

**Tuning knobs:** `INTERROGATION_RULES` in `packages/shared-contracts/src/interrogation.ts`
(rounds, questions per player, share of the team that must agree); the case and suspect prompts in
`apps/game-server/src/games/interrogation/prompts.ts`; the bridge's answer model with
`--quick-model`.

## Creature Lab session

A session takes 25–35 minutes: two creatures and the Job Interview. Same host setup as above:
the host's agent on the server laptop writes the commission (about 15–20 s, at most 90 s, and
anyone can skip to a built-in one), the field guides and the panel's letter. It never sees the
drawings. Players don't need Claude Code. A mouse, pen or touchscreen helps; a trackpad works.

| Time | What |
|---|---|
| 0:00 | Everyone signs in. The facilitator creates **Creature Lab** (4–8 players); others join. Everyone on the call. |
| 0:03 | 1-minute pitch: "Everyone gets a secret word and one body part. Draw the part so it shows your word, no letters. Then we guess each part's word together. While your part is in the spotlight you can't talk, only react." Open the lab. |
| ~0:04 | The commission appears ("Commission written by …'s AI"). 90 s to draw. |
| ~0:06 | Decode creature 1: one part at a time, 45 s each. Tap a word to suggest it, agree to lock it. The field guide appears at the end. |
| ~0:13 | Creature 2, the Hybrid round (everything is the "pirate" version). Draw, decode. |
| ~0:22 | The Job Interview: send one creature, everyone answers their question in its voice, vote for the best answer. The letter: hired if the team decoded at least 60% of that creature's parts. |
| ~0:30 | Results, field guides, gallery. Feedback form. |

**What to watch**
- Is the drawing time right? Do people finish, or hand in stumps?
- During the decode: who talks? Does the artist stay quiet, and do the reactions get used (warmer, colder, agony)?
- Do people understand *suggest* and *agree* without help? How many parts lock on agreement and how many on the clock?
- Are the words too easy, too hard, too abstract? Do the decoys work, or does elimination give the last parts away?
- Does the Hybrid twist make drawings funnier or just harder?
- Is the interview fun or a chore? Does the letter land?
- Any drawing that needed veiling?

**Discussion questions**
1. Which part was the funniest to decode? Which one was impossible?
2. Was 90 s enough to draw? 45 s enough to decode a part?
3. Did you want to talk while your part was in the spotlight? Did the reactions help?
4. Hybrid round: better or worse than the first creature?
5. Would you play it again? With more people?

**Tuning knobs:** `CREATURE_RULES` in `packages/shared-contracts/src/creature-lab.ts` (drawing and
spotlight time, share that must agree, interview times, share of the applicant's parts needed to be hired); the commissions in
`games/creature-lab/commissions/`; the prompts in
`apps/game-server/src/games/creature-lab/prompts.ts`.

## Events (20–30 people)

For a bigger group, run an **event**: everyone plays the same game in crews of 4–8, each crew in
its own breakout room, and a live board ranks the crews. Details:
[events-plan.md](events-plan.md).

**Before:** the host's laptop setup as above. The host's agent on the server laptop does the AI
work for every crew (one OMEGA scenario, Engine Room voyage, Launch Night product,
Interrogation case, Creature Lab commission, Spec Telephone client, 3 AM Incident week or Ship It
startup for the whole event; OMEGA's judging, the suspects' answers, the field guides, Spec Telephone's sprint
notes, the 3 AM staff's answers and each crew's Demo Day story per crew). Engine Room Panic is the easiest event game (15 minutes, no reading).

| Time | What |
|---|---|
| 0:00 | Everyone on the main video call. The host creates an event on the home page (**An event**, pick the game and a crew size, and whether they play too). Everyone opens the home page and clicks **Join** on the event. |
| 0:05 | The host clicks **Split into crews**, moves anyone who should swap, and creates one breakout room per crew (or a separate call) with the names on screen (Crew Otter, Crew Comet…). |
| 0:08 | Everyone goes to their breakout room. The host clicks **Start the event**: each person lands in their own crew's game. |
| 0:10 | Crews play. The host shares the event page in **Big screen** on the main call (or visits the rooms). |
| End | Back in the main call: the **Final ranking**, then the feedback form in each game. |

**Watch for:** people who end up without a crew (the host's split shows them), crews that
finish much faster than others (they can watch the board), and how the host laptop copes (the
report's host resources section).

## What gets measured

| CLAUDE.md criterion | Source | Where to look |
|---|---|---|
| Connection stability | `connection_events` (every browser/bridge connect and disconnect, with reason) | Report: *Connection stability* |
| AI reliability | `agent_tasks` status per task type (completed / failed / timed out / never delivered) | Report: *AI reliability and latency* |
| AI cost | tokens and Claude Code's cost estimate per task (`agent_tasks.usage_*`) | Report: *AI usage*; in the game, the **AI usage** panel |
| Response latency | task created → completed, p50/p90 per task type | same section |
| Gameplay duration | `game.started` → `game.ended` events | Report: *Games* (type, rounds, duration) |
| Participation balance | each player's share of game actions | Report: *Participation balance* |
| Game difficulty | outcome tiers per round + feedback "How hard" (3 = just right) | *Games* + *Player feedback* |
| Events | crews, people, each crew's result in finishing order | Report: *Events* |
| Engine Room details | orders done/missed, two-handers, static, the emergency, repairs, strays, shift times, voyage source and AI latency | Report: *Engine Room Panic* |
| Launch Night details | result and uptime left, product source and AI time, orders, merge conflicts and CEO speak done/missed, the incident (found in how long, by which role, hints), stand-up choices, the storm, strays, act times, post-mortem source | Report: *Launch Night* |
| Spec Telephone details | result and stars, the client's mood per sprint, client source and AI time (or why a built-in one came in), AI notes used per sprint, spec length, missing work per step, points QA won back, retro picks, sprint times | Report: *Spec Telephone* |
| 3 AM Incident details | result and stars, users against the SLA, week source and AI time (or why a built-in one came in), each night (minutes or the CTO, wrong fixes, users, the right change), pages typed / by topic / from the script, answer time, clues shared, admissions, the post-mortem's pick | Report: *3 AM Incident* |
| Ship It details | result and stars, users, sprints played, startup source and AI time (or why a built-in one came in), cards shipped properly and as shortcuts, sticky notes taken / gone off / defused, check-ins met, dilemma votes, planning time, sprints the timer shipped, story source | Report: *Ship It* |
| Creature Lab details | result, stars and hired, commission source and AI time, parts decoded per creature, decode time p50/p90, parts timed out, stumps, veiled, reactions, interview answers, AI texts | Report: *Creature Lab* |
| Interrogation details | result and stars, case source and AI time, typed vs topic questions, cracks, answer time p50/p90, dropped answers, fallback to topics, round of the accusation | Report: *The Interrogation* |
| Enjoyment | feedback "How fun" + comments | *Player feedback* |
| Host resource consumption | `host_samples` (RSS, heap, CPU %, sockets each minute) | Report: *Host laptop resources* |

Options: `npm run pilot:report -- --since 2026-11-20` limits the report to one session;
`--db path` reads another database file. Metrics older than 30 days are pruned automatically.
They contain no credentials, intel or AI transcripts, only ids, counts and timings.

## Suggested go / no-go for "more games next"

- **Go** if: most OMEGA games took 25–50 minutes, median fun ≥ 4, "needed each other" ≥ 3.5,
  agent completion ≥ 90% for connected bridges, and fewer than 1 unexpected disconnect per
  player-hour.
- **Tune first** if difficulty averages outside 2.5–3.5, or one player regularly submits most of
  a team's decisions. For OMEGA, the knobs are `OMEGA_RULES` in
  `packages/shared-contracts/src/omega.ts` (protocol gains, final attempts) and the scenarios in
  `games/omega/scenarios/`. The balance simulation (`omega-balance.test.ts`) shows the effect of
  a change before the next session. For Alien Survival, adjust `games/alien-survival/`.
- **Fix first** if connection drops or agent failures interrupted play.
