# Chaos Club: set up and host

Chaos Club is a set of cooperative party games for colleagues: Launch Night, Spec Telephone,
3 AM Incident, Ship It, The Interrogation, Creature Lab, OMEGA, Engine Room Panic and Alien
Survival. One person hosts it on their laptop, and everyone else joins from a browser.

**The quick way:** after step 1 (Node.js) and step 5 (the firewall, once), double-click
**`start-host.cmd`** in the project folder. It installs and builds the first time, starts your AI
bridge if you've connected it, starts the host and prints the link to share. Steps 3, 4 and 6
below are what it does for you.

**Only the host needs to do this.** Players just open the link the host shares. They don't need
to install anything.

Commands are for Windows PowerShell or Terminal. They also work on macOS or Linux, except the
firewall step.

---

## 1. Install Node.js 22 (once)

You need Node.js **22.12 or newer**. Check what you have:

```powershell
node -v
```

If that fails or shows anything older than `v22.12`, install the **Node.js 22 LTS** Windows
installer from <https://nodejs.org>. Open a new terminal afterwards so `node -v` picks it up. (If
you use fnm or nvm, run `fnm install` or `nvm install` in the project folder: the folder pins
22.23.5 in `.node-version`.)

## 2. Open a terminal in the project folder

Unzip or copy the folder somewhere, for example `C:\Games\chaos-club`. Then:

```powershell
cd C:\Games\chaos-club
```

## 3. Install the packages (once, about 2–5 minutes)

```powershell
npm install
```

The packages come from the public npm registry. Behind a company proxy or a private npm mirror,
set npm up for it first (your user `.npmrc`), as for any other Node.js project.

* `E401`: your npm mirror's token has expired. Refresh it in your user `.npmrc`.
* `ENOTFOUND` or a timeout: npm can't reach the registry. Check your network or proxy settings.

## 4. Build (once, and again after you get a new copy, about 1–2 minutes)

```powershell
npm run build
```

## 5. Let colleagues reach your laptop (once, needs administrator)

Windows blocks incoming connections on networks it calls "Public", which includes most office
Wi-Fi. Open **PowerShell as administrator** (Start menu → right-click PowerShell → *Run as
administrator*), go to the project folder and run:

```powershell
cd C:\Games\chaos-club
powershell -ExecutionPolicy Bypass -File infrastructure\scripts\allow-firewall.ps1
```

This allows the game port (3000) from office network and VPN addresses only, never from the
internet. If you ran an older copy of this script, run it again: the old one let only your own
Wi-Fi subnet in, which shut out colleagues on the VPN.

## 6. Start hosting

Double-click **`start-host.cmd`**, or in a normal terminal in the project folder:

```powershell
.\start-host.ps1          # or: npm run host
```

`start-host` also finds Node.js if it was installed with fnm, installs and builds if needed
(`-Build` rebuilds after you get a new copy), and starts your AI bridge in a second window if
you've connected it (`-NoBridge` skips that). Host options go after it, for example
`.\start-host.ps1 --min-players 2`.

It prints a link for each network your laptop is on, for example:

```text
  Share the link for the network your team is on:
    http://10.0.0.25:3000        (Ethernet 3)
    http://192.168.1.42:3000     (Wi-Fi)
```

Colleagues on the **VPN** usually need your VPN address (the VPN adapter often shows up as
"Ethernet N"). Colleagues on the **same office Wi-Fi/LAN** use your Wi-Fi/LAN address. All the
links reach the same game, so if in doubt, they can try each.

Keep this terminal open while you play. **Ctrl+C** stops the game server.

## 7. Play

1. **Sign in as the admin** (only the admin creates games and events): open the link, click
   **Admin sign-in** under the name box, and use name **`admin`**, password **`chaosclub`**.
   The home page then asks you to **change the password**: do it before anyone else joins
   (it's kept in `data/chaos-club.db`, so you only do this once).
2. Send the link to your team, for example in your team chat, and get everyone on a call.
3. Everyone opens the link, types a display name and signs in. Players have no passwords:
   anyone with the link can join under any name (except the admin's).
4. The admin picks a game and creates it (or an event, for a big group). The others join it
   from the home page, and the admin starts it. Most games need **4 players**. To run a game
   without playing in it, create **an event** and untick "I'll play": 4–8 people make one crew.
5. Anyone can click **Connect your agent** on the home page straight after signing in (see
   "Optional: the AI-written games" below).
6. New players: send them [docs/how-to-play.md](docs/how-to-play.md), a one-page guide to every
   game.

---

## Everyday use

| You want to | Run |
|---|---|
| Host again another day | Double-click `start-host.cmd` (or `npm run host`) |
| Host after getting a new copy | `.\start-host.ps1 -Build` |
| Try it with fewer people | `npm run host -- --min-players 2` |
| Try it alone on your own laptop | `npm run host -- --local --min-players 2`, then open the link in a normal and a private (InPrivate) window, signed in as two different names |
| Use another port | `npm run host -- --port 3100` (run step 5 again with `-Port 3100`) |
| Listen on one network address only | `npm run host -- --ip 10.1.2.3` |
| Clear old games and events off the lists | Signed in as the admin, click **Remove** next to any game (past games too) or under **Past events**. Their history stays in the database for the pilot report |
| Wipe all game history | stop the server, then delete the `data` folder (this also resets the admin password to the default) |
| Let anyone create games | `npm run host` with `$env:CHAOS_ADMIN_ONLY_CREATE='false'` set first |
| Forgot the admin password | stop the server; in the project folder run `node -e "const D=require('better-sqlite3');new D('data/chaos-club.db').prepare('DELETE FROM admin_account').run()"`; start again: it's back to `admin` / `chaosclub` |

## Optional: the AI-written games

The games work without AI, using built-in cases, commissions and scenarios. With AI, the host's
Claude writes a fresh Interrogation case, Creature Lab commission or OMEGA villain for every game.
This runs **only on the host's laptop**, with the host's own Claude account.

You need [Claude Code](https://code.claude.com) installed and signed in (run `claude`, then
`/login`, or set it up with an Anthropic API key). Any sign-in works, but check that your plan's
terms allow automated use: an API key, or an organization seat whose agreement covers it, is the
safe choice ([docs/security.md](docs/security.md)). Then:

1. With the host running, open the link yourself, sign in and click **Connect your agent**. You
   get a code that's valid for 2 minutes, and two commands with it.
2. Copy both lines (**Copy command**) into a **second terminal window** (Command Prompt or
   PowerShell) on the same laptop. The first downloads the bridge from your own host, the second
   connects it:

   ```
   curl.exe -fsSLo chaos-bridge.mjs http://<your-link-address>:3000/bridge/chaos-bridge.mjs
   node chaos-bridge.mjs connect --host http://<your-link-address>:3000 --code ABCD-2345
   ```

   Leave it running. The game shows "Agent ready". From then on, `start-host` starts it for you
   in its own window.

A Creature Lab game uses about $0.10 to $0.15 of Claude usage.

**Which games use AI, and whose:**

| Game | Host's agent (this setup) | Players' own agents |
|---|---|---|
| The Interrogation | Writes the case, answers as the suspects | Not used |
| Creature Lab | Writes the commission, field guides and interview letter | Not used |
| Engine Room Panic | Designs the voyage | Not used |
| Launch Night | Writes the product and the post-mortem | Not used |
| Spec Telephone | Invents the client, writes the notes for sprints 2 and 3 | Not used |
| 3 AM Incident | Writes the week, answers typed pages as the staff | Not used |
| Ship It | Founds the startup, tells the Demo Day story | Not used |
| OMEGA | Plays the villain | Optional: "Ask my agent" on their own intel |
| Alien Survival | Not used | Optional: "Ask my agent", and narrating story events |

Players never need an agent. For OMEGA and Alien Survival, a player who wants one needs Node.js 20
or newer and Claude Code signed in with their own account, but **no copy of this folder**:
"Connect your agent" on the home page gives them the same two commands, which download the bridge
from your host. See "Optional: a player's own AI agent" in [docs/setup-guide.md](docs/setup-guide.md).

## Something's not working

| Problem | Try |
|---|---|
| "The app is not built yet" | Run `npm install`, then `npm run build`. |
| "needs Node.js 22.12 or newer" | Step 1, then open a new terminal. |
| The link works on your laptop but not for colleagues | Do step 5. Check they're on the same Wi-Fi/LAN or VPN. Some office Wi-Fi blocks laptop-to-laptop traffic: try a cable, or ask IT. |
| "No office network address found" | Connect to the office network or VPN, or use `--ip`. |
| "address already in use" | Another copy is running. Close it, or use `--port 3100`. |
| A colleague on the VPN can't connect | Give them your VPN link from the banner (not the Wi-Fi one), and make sure you ran the step 5 script from this copy. If it still fails, ask them to run `Test-NetConnection <your VPN address> -Port 3000`: `TcpTestSucceeded : False` means the VPN doesn't route between users' laptops, which only IT can change. |

## Sharing the folder with someone else

Don't send `node_modules` (it's huge, and they install it in step 3), `dist` or `data` (your game
history). If you have git, this makes a clean zip of the project:

```powershell
git archive --format=zip -o chaos-club.zip HEAD
```

Otherwise, copy the folder and delete `node_modules`, `apps\*\dist` and `data` from the copy.

More details, including HTTPS, company sign-in and every setting: [docs/setup-guide.md](docs/setup-guide.md).
