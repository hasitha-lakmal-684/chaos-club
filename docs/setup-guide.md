# Setup Guide

## Prerequisites

* Node.js **≥ 22.12** on the host and on every laptop that runs a bridge. The repo pins 22.23.5 in
  `.node-version`; with fnm run `fnm install` then `fnm use` in the repo folder.
* npm 10. The project `.npmrc` sets `legacy-peer-deps=true` to work around an npm 10 resolver crash
  with Angular 21 and Vitest 4 optional peers.
* For the browser E2E tests: Microsoft Edge (default on Windows), or `npx playwright install chromium`
  and then `PW_CHANNEL=chromium`.

```bash
npm install
npm run build          # contracts, server, bridge, web
```

## Running the host for a LAN game

The quick way is `npm run host` ([SETUP.md](../SETUP.md)): it listens on every address
(`HOST=0.0.0.0`), sets the variables below (dev login on, web app served, every private address
of the laptop allowed as an origin) and prints a link per private address, typically Wi-Fi and
VPN. `infrastructure/scripts/allow-firewall.ps1` (run once as administrator) opens the port to
private addresses (10/8, 172.16/12, 192.168/16). It doesn't use `LocalSubnet`: VPN users connect
from the VPN pool, which is never the host's subnet.
The rest of this section is the manual way.

The host serves the API, the realtime socket and the built web app from one port.

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `127.0.0.1` | Interface to bind. Use your laptop's LAN/VPN IP for colleagues. |
| `PORT` | `3000` | |
| `DB_FILE` | `./data/chaos-club.db` | SQLite file (WAL). Back it up to keep game history. |
| `ALLOWED_ORIGINS` | localhost dev origins | **Must include the URL players open**, e.g. `https://10.1.2.3:3000`. |
| `WEB_DIST_DIR` | unset | Set to `apps/web/dist/web/browser` to serve the web app. |
| `TLS_CERT_FILE` / `TLS_KEY_FILE` | unset | Enable HTTPS/WSS (recommended on the LAN). |
| `CHAOS_DEV_AUTH` | `false` | Display-name login until company SSO is wired up. |
| `CHAOS_ADMIN_ONLY_CREATE` | `false` (`npm run host` sets `true`) | Only the admin creates games and events; players join them. |
| `CHAOS_ADMIN_NAME` / `CHAOS_ADMIN_PASSWORD` | `admin` / `chaosclub` | The admin login the first time the host starts; after that it's changed in the app. |
| `CHAOS_MIN_PLAYERS` | `4` | Lower only for testing. |
| `CHAOS_OMEGA_LINK_WAIT_SECONDS` | `15` | How long OMEGA waits for an agent to (re)connect before using its built-in fallback. |
| `CHAOS_CREATURE_LIVE_AI` | `true` | Lets the host's Claude write Creature Lab commissions, field guides and the interview letter (same rule as OMEGA; it never sees drawings). `false` = built-in commissions and template text. |
| `CHAOS_INTERROGATION_LIVE_AI` | `true` | Lets the host's Claude write Interrogation cases and play the suspects (same rule as OMEGA). `false` = built-in cases and topic questions only. |
| `CHAOS_ENGINE_LIVE_AI` | `true` | Lets the host's Claude design Engine Room voyages (same rule as OMEGA: only a bridge on the server machine). `false` = built-in voyages (or a `mock` bridge's simulated one). |
| `CHAOS_LAUNCH_LIVE_AI` | `true` | Lets the host's Claude write Launch Night products and post-mortems (same rule). `false` = built-in products and the short post-mortem (or a `mock` bridge's rehearsal product). |
| `CHAOS_SHIPIT_LIVE_AI` | `true` | Lets the host's Claude found Ship It startups and tell the Demo Day story (same rule). `false` = built-in startups and the template story (or a `mock` bridge's rehearsal startup). |
| `CHAOS_INCIDENT_LIVE_AI` | `true` | Lets the host's Claude write 3 AM Incident weeks and answer typed pages as the staff (same rule). `false` = built-in weeks and pages by topic (or a `mock` bridge's rehearsal week). |
| `CHAOS_SPEC_LIVE_AI` | `true` | Lets the host's Claude write Spec Telephone clients and each sprint's client notes (same rule). `false` = built-in clients and their template lines (or a `mock` bridge's rehearsal client). |
| `CHAOS_OMEGA_LIVE_AI` | `true` | Lets the host's Claude play OMEGA (approved, [architecture.md §2.6](architecture.md)). `false` = simulated OMEGA or built-in scenarios only. |
| `LOG_LEVEL` | `info` | |

Example in PowerShell, with the host laptop at 10.1.2.3:

```powershell
$env:HOST='10.1.2.3'; $env:PORT='3000'
$env:ALLOWED_ORIGINS='https://10.1.2.3:3000'
$env:TLS_CERT_FILE='certs\host.pem'; $env:TLS_KEY_FILE='certs\host-key.pem'
$env:WEB_DIST_DIR='apps/web/dist/web/browser'
$env:CHAOS_DEV_AUTH='true'
npm start
```

### TLS certificate

With [mkcert](https://github.com/FiloSottile/mkcert):

```bash
mkcert -cert-file certs/host.pem -key-file certs/host-key.pem 10.1.2.3 localhost
```

Players' browsers will warn unless they trust the mkcert root CA. Bridges need the CA too: set
`NODE_EXTRA_CA_CERTS` to the mkcert `rootCA.pem` before running the bridge.

### Firewall

Allow inbound TCP on `PORT` for the private network profile only. Browsers and bridges connect
outbound to the host. The host never connects to players.

## Joining as a player

Players need **only a browser**: open the link the host shares, type a display name, sign in and
join a game. That's all. No repo, no install, no Claude account. Every game is fully playable this
way.

## Optional: a player's own AI agent

A player can also connect their own Claude agent. It's an extra, never a requirement: it powers
the **Ask my agent** button in OMEGA and Alien Survival, which reviews that player's own private
intel, and it can narrate Alien Survival's story events. Without it, the player reads their intel
themselves, events use the built-in text, and any task can be answered in the web page. The
AI-written cases, commissions, villains and voyages come from the host's agent, not the players'.

Which games use which agent:

| Game | Player's own agent | Host's agent (bridge on the server machine) |
|---|---|---|
| The Interrogation | Not used | Writes the case and answers as the suspects. Without it: a built-in case, questions by topic. |
| Creature Lab | Not used | Writes the commission, the field guides and the interview letter. Without it: built-in text. |
| Engine Room Panic | Not used | Designs the voyage for shifts 2–4. Without it: a built-in voyage. |
| Launch Night | Not used | Writes the product for acts 2–4 and the post-mortem. Without it: a built-in product and a short post-mortem. |
| Ship It | Not used | Founds the startup at the start (the team waits at most 3 minutes; the game's creator can skip) and tells the Demo Day story. Without it: a built-in startup and a template story. |
| 3 AM Incident | Not used | Writes the week at the start (the crew waits at most 3 minutes; the game's creator can skip) and answers typed pages as the sleepy staff. Without it: a built-in week, and the staff are paged by topic. |
| Spec Telephone | Not used | Invents the client at the start (the team waits at most 90 s; the game's creator can skip) and writes the client's notes and email for sprints 2 and 3. Without it: a built-in client and its template lines. |
| OMEGA | Optional: **Ask my agent** reviews your own intel | Plays the villain. Without it: a built-in scenario. |
| Alien Survival | Optional: **Ask my agent** reviews your own clues, and connected agents take turns narrating story events | Not used |

So for The Interrogation, Creature Lab and Engine Room Panic, players never need anything but a
browser: only the host's agent matters.

The agent runs on the player's own laptop, through their own Claude Code and its sign-in. That's
why it needs a local program (the bridge) and can't be a login on the web page: a web page can't
run Claude Code, and signing in to Claude through our site would mean handling people's Claude
credentials, which we don't do (see [security.md](security.md)).

1. In the game, click **Connect your agent**. You get a code that is valid for 2 minutes, and a
   two commands with it.
2. On your laptop (Node.js 20 or newer and Claude Code; **no copy of this project**), run the
   commands in a terminal (Command Prompt or PowerShell), in any folder. Paste both lines; they
   run one after the other (don't join them with `;`, which Command Prompt hands to curl):

   ```
   curl.exe -fsSLo chaos-bridge.mjs http://<host-ip>:3000/bridge/chaos-bridge.mjs
   node chaos-bridge.mjs connect --host http://<host-ip>:3000 --code ABCD-2345
   ```

   It downloads the bridge (one file, `chaos-bridge.mjs`, about 2.5 MB, served by the host from
   `apps/agent-bridge/dist/`) and pairs and starts it. On a Mac or Linux use `curl` instead of
   `curl.exe`. Leave the window open while you play; next time `node chaos-bridge.mjs connect`
   (in the same folder) reconnects with the saved pairing.

   It's the same program as `npm run bridge` in a copy of this project, bundled into one file by
   `npm run build`; developers can keep using `npm run bridge -- connect --host … --code …`.
   `claude` is the default provider. Only pass `--provider mock` for testing: it gives simulated
   answers with no AI, and an OMEGA game played with it is always the fixed test villain
   ("Operation Rehearsal"). The lobby marks it "simulated, no AI".

   The bridge stores its own token in `~/.chaos-club/bridge.json` (override the folder with
   `CHAOS_BRIDGE_HOME`). `node chaos-bridge.mjs forget` deletes it, and **Revoke** in the game disables it.

### Using your own Claude (recommended)

You need Claude Code installed ([code.claude.com](https://code.claude.com)) and signed in: run
`claude`, then `/login` (or set Claude Code up with an API key). Use a sign-in whose terms allow
automated use; see [security.md](security.md). Then start the bridge with:

```bash
node chaos-bridge.mjs start                                  # uses your Claude Code default model
node chaos-bridge.mjs start --model claude-sonnet-5-5
```

(`npm run bridge -- start …` in a copy of this project does the same.)

Answers the team waits on (The Interrogation's suspects, Creature Lab's field guides and letter) use a faster model, `claude-sonnet-5-5`,
and the bridge keeps one spare Claude Code process started so the next answer skips Claude Code's
start-up time (about 4–5 s instead of 10–15 s). Each process answers one question and exits. Pick
another model with `--quick-model <id>` or `CHAOS_BRIDGE_QUICK_MODEL`; `default` uses your Claude
Code default.

The bridge checks your sign-in and shows "Agent ready (claude)" in the terminal and in the game. If it
refuses, the message says why: not signed in, a personal plan, an API-key sign-in, or a different
Claude organization. Your Claude credentials never leave your laptop. `ANTHROPIC_API_KEY` is ignored,
so the game always uses your seat.

`CLAUDE_CODE_PATH` points at a specific `claude` executable. `CHAOS_CLAUDE_ORG_IDS`
(comma-separated) overrides the allowed Claude organization IDs.

### Without AI

`--provider mock` runs a simulated scanner, for testing. `--mock-latency <ms>` and
`--mock-fail-rate <0..1>` rehearse slow or failing agents. Players can also always answer a task
themselves in the web UI.

## OMEGA

OMEGA is the default game on the home page. The lobby's **OMEGA link** line says whose agent would
play the villain right now, or that the game will use a built-in scenario. Once the game starts,
**Presenter view** (top right) hides your private intel so you can share your screen on the call.

Who plays the villain: **only an agent running on the computer that hosts the game server**,
whoever created the game. The server checks where the bridge connects from.

* To have a live OMEGA, the host pairs a bridge **on the server machine** and joins the game:
  `npm run bridge -- start --provider claude` (Claude Code installed and signed in on the
  server machine). The lobby's OMEGA link line then names the host.
* No agent on the server machine: after a short wait (`CHAOS_OMEGA_LINK_WAIT_SECONDS`, default
  15), one of the built-in scenarios, with fixed options.
* A bridge on the server machine started with `--provider mock`: the simulated OMEGA-SIM, with
  free-text plans judged by keyword. Good for rehearsing the flow.
* Bridges on players' own laptops never play OMEGA. They do "Ask my agent" for their player.
* The host can keep their bridge out of OMEGA with `CHAOS_BRIDGE_OMEGA=false`.
* **Engine Room Panic** uses the same bridge: while the crew plays shift 1, the host's Claude
  designs the voyage for shifts 2–4 (about 40 s). Without a bridge on the server machine, or if it
  is slow, the game uses a built-in voyage. Nothing to set up beyond the bridge above.

## Pilot report

After a session: `npm run pilot:report > pilot-report.md` (add `-- --since 2026-11-20` for one
day, or `-- --db path/to.db` for another database). See [pilot-guide.md](pilot-guide.md).

## Development

* `npm run dev:server`: host with auto-reload (TypeScript sources, port 3000).
* `npm run dev:web`: Angular dev server on :4200, proxying `/api` and `/socket.io` to :3000.
* DB schema change: edit `apps/game-server/src/persistence/schema.ts`, then
  `npm run db:generate -w @chaos-club/game-server`. Migrations apply automatically at startup.
