# Events: 20–30 people, several crews, one race

Status: V1–V4 done (2026-11-15). Run sheet: [pilot-guide.md](pilot-guide.md#events-2030-people).

## The idea

Chaos Club games are made for 4–8 people talking together. A bigger group (20–30) plays as an
**event**: everyone joins one event lobby, the host splits them into crews, and every crew plays
the same game at the same time in its own breakout room. A shared **event board** shows
every crew's progress live and ranks them at the end. Inside a crew it stays fully cooperative;
between crews it is a friendly race. It works for every game: OMEGA, Engine Room Panic and Alien
Survival.

Decided with the user on 2026-11-15: the host **auto-splits** the crews (and can swap people
before starting); crews **compete** on a live scoreboard with a final ranking.

## How an event runs

1. The host creates an event: a name, the game, and a crew size (default 6, between the game's
   minimum and 8). Up to 40 people can join.
2. Everyone opens the event page and joins. The host decides whether they play in a crew or just
   run the event.
3. The host clicks **Split into crews**: random and balanced (crew sizes differ by at most one),
   never below the game's minimum or above 8. Each crew gets a name (Crew Otter, Crew Comet…) to
   use for its breakout room. The host can move people between crews or split again.
4. The host clicks **Start**: the server creates one game per crew, with the same seed, and
   starts them all at once. Everyone is taken to their own crew's game.
5. The event board (one click from every game, and the host's screen to share on the main call)
   shows each crew live: where they are, how they're doing, who has finished.
6. When every crew has finished (or the host ends the event), the board shows the ranking.

## Fairness: every crew plays the same thing

* **Same seed** for every crew's game, so built-in content matches: the same Alien Survival world,
  the same OMEGA library scenario, the same Engine Room fallback voyage and theme idea.
* **Shared AI content (V3, built).** The lead crew's game (crew 0) makes the one design request,
  on the event host's bridge (it must run on the server machine, as always). The other crews
  wait for it and take whatever the lead ends up with: the same AI scenario, voyage,
  Interrogation case, Creature Lab commission, Launch Night product, Spec Telephone client,
  3 AM Incident week or Ship It startup, or, if it fails, the same built-in one. OMEGA's judging of each crew's plans stays per crew, also on
  the event host's bridge, even for crews the host isn't in; so do Spec Telephone's sprint notes,
  which depend on each crew's own demo, 3 AM Incident's answers to each crew's typed pages, and each Ship It crew's Demo Day story. A Spec Telephone client is asked for with a screen per
  player of the biggest crew; smaller crews get a seeded pick of its screens.
* **One known gap (Engine Room).** A crew that clears shift 1 before the AI voyage arrives sails
  on with the built-in voyage, while slower crews may still get the AI one. The AI took 38 s in
  the live check and shift 1 usually takes longer, so this should be rare.

## Ranking

Finished crews that won rank first, then crews that lost, then crews still playing.

| Game | Among winners | Among losers |
|---|---|---|
| Engine Room Panic | more hull left (as a share of the hull), then faster | further (shift, then progress) |
| Launch Night | more uptime left (as a share), then faster | further (act, then progress) |
| OMEGA | lower protocol level, then fewer rounds, then faster | more weaknesses found, then fewer rounds lost |
| The Interrogation | more stars, then faster | further (round reached) |
| Creature Lab | more stars, then more parts decoded, then faster | further (creature and phase reached) |
| Spec Telephone | more stars, then a happier client (average mood) | further (sprint and step reached) |
| 3 AM Incident | more stars, then fewer users affected | further (night reached) |
| Ship It | more stars, then more users | further (sprint reached) |
| Alien Survival | more team health and resources, then faster | more days survived |

Each game module reports a **standing** for its game: finished or not, won or lost, a score for
sorting, and a one-line label ("Shift 3 · hull 64%"). The event only compares standings, so a new
game joins events by adding that one method.

## Architecture

* New tables: `events` (name, game type, host, status, crew size, host plays, seed) and
  `event_members` (who joined, which crew). `games` gets nullable `event_id` and `crew` columns.
  Migration `0005_events.sql`.
* `apps/game-server/src/events/`: `event-service.ts` (create, join, leave, split, move, start,
  end; transactional, events appended to each crew game's log as usual), `split.ts` (the pure
  crew-splitting rule), `routes.ts`.
* Starting an event creates the crew games through the normal lobby and game service
  (`GameService.start` with a seed), so every game rule, recovery and test still applies.
* Pushes: `event:state` to an event room (`event:watch`), sent on joins, splits, starts and when
  any crew game changes status. The board refreshes standings every few seconds while crews play.
* Web: an event page (`/events/:id`) with the lobby, the crews, the board and the ranking; an
  "Event (20–30 people)" option on the home page; an "Event board" link in event games.

## Risks

* **Live AI load.** Several crews mean several AI requests at once on the host's seat and laptop
  (each one is a Claude Code process). V3 cuts it to one design request per event; OMEGA's
  per-round judging still runs per crew, in parallel, and so do The Interrogation's typed
  questions (one request per question, per crew). To be measured in the pilot.
* **Voice.** The game can't create breakout rooms. The event page shows the crew names and
  members so the host can set them up in the call quickly.
* **Host laptop.** 30 browsers and 5 games: fine for the server (Engine Room ticks are cheap);
  the pilot report's host resources section will show it.

## Slices

| Slice | What | Done when |
|---|---|---|
| V1 ✅ | Events core: create, join, auto-split, move, start (one game per crew, same seed), end; event page; home entry | Tests: split rule, start creates the right games and members, auth; 9 browsers started 2 crews |
| V2 ✅ | Standings for all three games, live event board (refreshes every 5 s), final ranking, big-screen view | Tests per game standing and ranking order; a browser race between two Engine Room crews |
| V3 ✅ | Shared AI content per event (one OMEGA scenario, one Engine Room voyage, on the event host's bridge) | Tests: one request, every crew gets it, the same fallback for every crew |
| V4 ✅ | Browser test (8 people, 2 crews), pilot guide run sheet, report section | Playwright green; docs updated |
