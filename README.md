# Chaos Club

A LAN-hosted, cooperative multiplayer game platform for colleagues. One person hosts and everyone
joins from their browser. Each player can run a small **agent bridge** on their own laptop, so their
field agent does its AI work there with their own credentials, not the host's.

Main game (in progress): **OMEGA: The Last Protocol.** A self-aware AI is taking over the world, and
your team has to find its three weaknesses and name its core before its protocol meter hits 10.
Played on a video call, mostly by talking ([design](docs/game-design.md)).

Also playable: **Alien Survival.** Your ship crashed, every survivor knows something the others
don't, and you only get home together.

## Status

| Phase | State |
|---|---|
| 0: Technical validation | ✅ done ([architecture](docs/architecture.md), [plan](docs/implementation-plan.md)) |
| 1: Multiplayer foundation | ✅ done: dev login, lobby, real-time presence, reconnect, SQLite persistence |
| 2: Local agent bridge | ✅ done: each player's own Claude Code, with its own sign-in ([details](docs/architecture.md)) |
| 3: Game engine | ✅ done: roles, private clues, shared resources, propose/vote, deterministic rules |
| 4: Distributed AI | ✅ done: "Ask my agent" briefings, World Director events narrated by players' agents, all optional |
| 5: Alien Survival | ✅ done: seven-day campaign, nightly upkeep, consequences that carry over, victory/defeat, end screen |
| 6: Internal pilot | 🧰 kit ready (feedback form, metrics, `npm run pilot:report`, [pilot guide](docs/pilot-guide.md)); needs real players |
| **OMEGA** O1: engine | ✅ done: game modules, OMEGA rules and fairness contract, 3 built-in scenarios, OMEGA link (retry, fallback), simulated OMEGA ([plan](docs/omega-plan.md)) |
| **OMEGA** O2: live AI villain | ✅ done: the host's Claude plays OMEGA, only from the server's own machine ([architecture §2.6](docs/architecture.md)) |
| **OMEGA** O3: screen | ✅ done: game picker, lobby OMEGA link, meters, transmissions, private intel, team board, decisions with confirmation, confrontation, presenter view, OMEGA's file |
| **OMEGA** O4: agents, pilot | ✅ done: OMEGA only on the host's machine, "Ask my agent" for OMEGA intel, balance simulation, browser tests, pilot guide |
| Look and feel | ✅ done: animated OMEGA face with moods, six themes OMEGA picks per game with animated backdrops, typed transmissions, animated meters and round results, role icons; Alien Survival's animated crash site with an astronaut per player, day and night sky, animated resources and debriefs ([game design](docs/game-design.md#look-and-feel)) |
| **Engine Room Panic** E1–E5: ready for a pilot | ✅ done: panels, orders, timers, hull, four shifts, pause/resume, restart recovery; animated engine room with crewmates, the Chief and chunky controls; two-handers, static, the emergency, the workshop vote, awards, balance simulation; the host's Claude designs each voyage during shift 1, with a built-in fallback; hull scales with crew size; pilot report section and run sheet ([plan](docs/engine-room-plan.md), [pilot](docs/pilot-guide.md#engine-room-panic-session)) |
| **Creature Lab** C1–C5: ready for a pilot | ✅ C1–C5: everyone secretly draws one body part of a secret word on a drawing board; the parts are stitched into one creature; the team decodes it part by part (the artist can only react), two creatures, 0–3 stars; three built-in commissions ([plan](docs/creature-lab-plan.md)). Animated creature in a lab scene: idle loops, wake-up, lamp spotlight, dance and sulk; the decode panel explains suggest and agree. Hybrid round, field guides, the Job Interview finale with a vote and a verdict letter, veiling, the lab's gallery; six built-in commissions. The host's AI writes the commission (90 s at most, skippable), field guides and the letter, about $0.08 a game; it never sees drawings. Events share one commission; pilot report section and run sheet. Next: the pilot |
| **Launch Night** L1–L5: ready for a pilot | ✅ L1–L5 done ([run sheet](docs/pilot-guide.md#launch-night-session), pilot report section, events): the host's AI writes each night's product (controls with their CEO speak, the CTO, three stand-ups, the incident's symptom for the planted flag) during the code freeze, and the post-mortem at the end (people only by role); built-in product and short post-mortem as the fallback; an animated war room (the city through the window from dusk to dawn, the status page, the server rack and beacon, the CTO pacing with a coffee, a desk per player with headset and pager);  on call for a ridiculous product's launch night; each player looks after one part of the system (Backend, Frontend…) with a panel of buttons, flags, replicas, sliders and selectors; shouted orders, uptime, four acts (code freeze, then the product), merge conflicts, the pager storm, a stand-up vote before each act whose result the CTO picks up in the next; two built-in products. A flag quietly flipped during the code freeze causes the Act 3 incident: uptime drains until the team finds it in the change log and flips it back (hints at 30 s and 60 s); CEO speak in acts 3–4; balance simulation. Next: the office scene, then AI-written products and the post-mortem ([plan](docs/launch-night-plan.md), [office games roadmap](docs/office-games-plan.md)) |
| **Spec Telephone** ✅ ready for a pilot | All five slices done: the rules, the server, the screens, the look, the host's AI (it invents the client while the team waits up to 90 s, and words the client's notes for sprints 2 and 3; built-in clients and templates otherwise) (an office with the client's face reacting and a desk per player; the client's email, the spec box, a phone-shaped sketch board, the widget kit with a live preview, the QA bench, the demo that unfolds each chain with the checklist and the client's reaction, the retro vote, the verdict letter and awards). Every player's screen of a fictional client's app goes PM → Designer → Developer → QA, each step seeing only the one before; the game scores each build against the client's hidden requirements; three sprints where unmet requirements are nagged about and met ones change; a retro vote between sprints; two built-in clients; balance simulation. Events share one client across crews; a pilot report section and a run sheet ([plan](docs/spec-telephone-plan.md)) |
| **3 AM Incident** ✅ ready for a pilot | All five slices done ([run sheet](docs/pilot-guide.md#3-am-incident-session), pilot report section, events: one week for every crew). The on-call crew's week: three 3 AM outages, clues split across six roles, sleepy staff to page, fixes the crew agrees on while the users-affected counter climbs, the CTO's 10-minute cap, and a Friday post-mortem naming the staff member behind all three. The host's AI writes the week (the crew waits at most 3 minutes) and answers typed pages as the staff; without it, two built-in weeks and pages by topic. A war room with a monitor per system and a desk per player, a live graph against the CTO's line and the SLA, and a corkboard post-mortem with red string. Rules, network, AI, event and balance tests ([plan](docs/incident-plan.md)) |
| **Ship It** ✅ ready for a pilot | All five slices done ([run sheet](docs/pilot-guide.md#ship-it-session), pilot report section, events: one startup for every crew). The founders of a ridiculous startup have ten sprints to Demo Day: plan cards onto a shared board, properly or as shortcuts that come back to bite as sticky notes, with five meters, six roles that each see one hidden thing, news events and two investor check-ins. The host's AI founds the startup (the team waits at most 3 minutes) and tells the Demo Day story; without it, two built-in startups and a template story. The engine plays every startup the same way, so the content can't change the difficulty. A startup loft where the runway is a cash jar, morale the office plant and users a big TV; a rocket when you ship; Demo Day on a stage. Rules, network, AI, event, balance and browser tests ([plan](docs/ship-it-plan.md)) |
| **The Interrogation** I1–I5: playable, animated, AI suspects, events | ✅ done: four suspects, private evidence cards, topic questions, cracking a suspect with the right card, team board, three rounds, accusation with confirmation (at the end, or "accuse now" in any round by pointing at a suspect), the reveal and 0–3 stars; built-in case "The Great Sourdough Heist" ([plan](docs/interrogation-plan.md)). Animated suspect faces drawn from traits and an interview room where answers type out and cracks slam the table. The host's AI writes a fresh case and answers typed questions as the suspects (I4; topics always work, built-in case and topics as the fallback). Events share one case across crews; pilot report section and run sheet (I5). Next: the pilot |
| **Events** (20–30 people) | ✅ done: one event lobby, the host auto-splits balanced crews (and can move people), every crew plays the same game at once, a live board ranks the crews, one AI design shared by all crews; works for all three games ([plan](docs/events-plan.md), [run sheet](docs/pilot-guide.md#events-2030-people)) |
| Games list | ✅ done: open and in-play games on top, finished and ended games under **Past games**; the host can **End game** for everyone |
| AI usage | ✅ done: tokens and Claude Code's cost estimate per task, an **AI usage** panel everyone in a game sees, OMEGA's file and the pilot report |

No Claude? Bridges can run a built-in **mock** scanner, and players can always answer tasks
themselves.

## Host it for your team

See **[SETUP.md](SETUP.md)**: install Node 22, `npm install`, `npm run build`, `npm run host`, and share
the link it prints. Players need only a browser. New to the games? **[docs/how-to-play.md](docs/how-to-play.md)**
explains each one in a few lines.

## Quick start (development)

Requires Node.js ≥ 22.12 (the repo pins 22.23.5 in `.node-version` for fnm/nvm).

```bash
npm install
npm run build:contracts

# terminal 1: game host (dev login on)
CHAOS_DEV_AUTH=true CHAOS_MIN_PLAYERS=1 npm run dev:server     # PowerShell: $env:CHAOS_DEV_AUTH='true'; ...

# terminal 2: web client with hot reload on http://localhost:4200
npm run dev:web

# terminal 3: your agent bridge (get the code from "Connect your agent" in the game)
npm run bridge -- pair --host http://localhost:4200 --code ABCD-2345
npm run bridge -- start                     # needs Claude Code installed and signed in
```

To host for colleagues on the LAN, double-click `start-host.cmd` (see [SETUP.md](SETUP.md) and
[docs/setup-guide.md](docs/setup-guide.md)). Players who want their own agent need no copy of
this repository: "Connect your agent" gives them two commands that download the bundled
bridge (`chaos-bridge.mjs`) from the host.

## Tests

```bash
npm test            # Vitest: contracts, server, bridge, end-to-end milestone (no AI needed)
npm run build && npm run test:e2e   # Playwright: 4 browser players (uses installed Microsoft Edge)
```

## Repository

```text
apps/web            Angular 21 client
apps/game-server    Fastify + Socket.IO host, SQLite (Drizzle)
apps/agent-bridge   Local bridge CLI (provider abstraction, mock provider)
packages/shared-contracts   Zod schemas and types shared by all three
games/              game content: alien-survival/, omega/scenarios/
tests/integration   Cross-app milestone test
tests/e2e           Playwright browser tests
docs/               architecture, plan, protocol, security, game design, setup
```

## About the AI features

Every game is playable without AI. The AI features drive Claude Code on the host's (or a
player's) own computer, with that person's own sign-in; nothing on the host ever sees a Claude
credential. Check that your Claude plan's terms allow this kind of automated use: an Anthropic API
key, or an organization seat whose agreement covers it, is the safe choice. See
[docs/security.md](docs/security.md).

## License

[MIT](LICENSE)
