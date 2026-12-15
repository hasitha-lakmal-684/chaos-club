# Office games: roadmap

Status: agreed 2026-11-19; **all four built and ready for a pilot** (2026-11-30). Four new games set in a fictional software company, added one at a
time alongside the existing five. Each one gets a fresh AI-written scenario per game, and each
game tells one connected story: what happens early comes back later.

| Order | Game | Like | In one line | Plan |
|---|---|---|---|---|
| 1 ✅ ready for a pilot | **Launch Night** | Engine Room Panic | Shout orders across the call to keep a ridiculous product alive through its launch night; a flag flipped during the code freeze causes the incident in Act 3. | [launch-night-plan.md](launch-night-plan.md) |
| 2 ✅ ready for a pilot | **Spec Telephone** | Creature Lab | An AI client's absurd feature request goes PM → Designer → Developer → QA, each seeing only the previous step; the client reacts at the demo, and that feeds the next sprint. | [spec-telephone-plan.md](spec-telephone-plan.md) |
| 3 ✅ ready for a pilot | **3 AM Incident** | The Interrogation | Production is down; clues are split between players; the AI plays the fictional staff; three incidents in one week share one hidden culprit. | [incident-plan.md](incident-plan.md) |
| 4 ✅ ready for a pilot | **Ship It** | Alien Survival | A startup team manages runway, morale, tech debt, bugs and hype over ten sprints; shortcuts come back to bite. | [ship-it-plan.md](ship-it-plan.md) |

Rules that hold for all four:

* The AI writes content only (products, people, lines, clues, letters), in a strict schema. The
  game engine decides every outcome. Every game has built-in content when there's no AI.
* Host-AI work runs only on a bridge on the server machine, like OMEGA. Players never need an
  agent.
* Everything is fictional: no real companies, products, colleagues or company code.
* Each game is built in slices, each with tests, docs and a working build before the next.
