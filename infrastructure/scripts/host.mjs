#!/usr/bin/env node
// Hosts Chaos Club for colleagues on the office network: `npm run host`.
//
// Listens on this laptop's network addresses, serves the built web app from the game server on one
// port, turns on the display-name login (no company SSO yet) and prints the links to share.
//
// Options (or the matching environment variables):
//   --ip <address>       listen on this address only (CHAOS_HOST_IP). Default: every address, with a link
//                        printed for each private one found (office Wi-Fi/LAN and VPN).
//   --port <n>           port (PORT). Default 3000.
//   --min-players <n>    players needed to start a game (CHAOS_MIN_PLAYERS). Default 4.
//   --local              only this computer (127.0.0.1), for trying it out alone.
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
process.chdir(root);

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`Chaos Club needs Node.js 22.12 or newer; this is ${process.versions.node}. See SETUP.md, step 1.`);
  process.exit(1);
}

const serverEntry = join(root, 'apps/game-server/dist/main.js');
const webDir = join(root, 'apps/web/dist/web/browser');
if (!existsSync(serverEntry) || !existsSync(join(webDir, 'index.html'))) {
  console.error('The app is not built yet. Run:  npm install  and then  npm run build  (see SETUP.md).');
  process.exit(1);
}

/** Private IPv4 addresses on real adapters (skips WSL, Hyper-V, Docker and other virtual ones). */
function lanAddresses() {
  const virtual = /vethernet|wsl|hyper-v|virtualbox|vmware|docker|loopback|vbox|tailscale|zerotier/i;
  const isPrivate = (a) => /^10\./.test(a) || /^192\.168\./.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a);
  return Object.entries(networkInterfaces())
    .filter(([name]) => !virtual.test(name))
    .flatMap(([name, list]) => (list ?? []).map((i) => ({ name, ...i })))
    .filter((i) => i.family === 'IPv4' && !i.internal && isPrivate(i.address));
}

const port = Number(arg('--port') ?? process.env.PORT ?? 3000);

// Is something already listening on the port? An older host left running (in another window, or
// from days ago) would keep answering at the shared link with its old code and old files, while
// this one fails to start.
// Connecting is the reliable test: on Windows a second program can often bind beside the first.
const portBusy = await new Promise((done) => {
  const probe = connect({ host: '127.0.0.1', port });
  probe.setTimeout(1500);
  probe.once('connect', () => {
    probe.destroy();
    done(true);
  });
  probe.once('timeout', () => {
    probe.destroy();
    done(false);
  });
  probe.once('error', () => done(false));
});
if (portBusy) {
  let chaos = false;
  try {
    chaos = (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {}
  console.error(
    chaos
      ? `\n  Chaos Club is already running on port ${port}: probably an older copy left open in another window.\n  Close that window (or press Ctrl+C in it), then start again. To find it, in PowerShell:\n    Get-NetTCPConnection -LocalPort ${port} -State Listen | Select-Object OwningProcess\n    Stop-Process -Id <that number>\n`
      : `\n  Port ${port} is already in use by another program. Close it, or start on another port: --port 3100\n`,
  );
  process.exit(1);
}

const found = lanAddresses();
const chosenIp = args.includes('--local') ? '127.0.0.1' : (arg('--ip') ?? process.env.CHAOS_HOST_IP);

// By default listen on every address, so people on the office Wi-Fi/LAN and people on the VPN can
// both get in (the firewall script only lets private addresses through). --ip or --local narrows it.
let bindIp;
let links;
if (chosenIp) {
  bindIp = chosenIp;
  links = [{ url: `http://${chosenIp}:${port}`, name: chosenIp === '127.0.0.1' ? 'this computer only' : 'chosen with --ip' }];
} else {
  if (found.length === 0) {
    console.error('No office network address found. Connect to the office Wi-Fi/LAN or VPN, or pass --ip <address> (or --local to try it alone).');
    process.exit(1);
  }
  bindIp = '0.0.0.0';
  links = found.map((i) => ({ url: `http://${i.address}:${port}`, name: i.name }));
}
// The bridge runs on this laptop, so it can always use loopback when we listen everywhere.
const bridgeUrl = bindIp === '0.0.0.0' ? `http://127.0.0.1:${port}` : links[0].url;

const env = process.env;
env.HOST = bindIp;
env.PORT = String(port);
env.WEB_DIST_DIR ??= webDir;
env.DB_FILE ??= join(root, 'data', 'chaos-club.db');
env.CHAOS_DEV_AUTH ??= 'true';
// Only the admin creates games and events; players join them (CHAOS_ADMIN_ONLY_CREATE=false lets anyone).
env.CHAOS_ADMIN_ONLY_CREATE ??= 'true';
env.LOG_LEVEL ??= 'warn';
if (arg('--min-players')) env.CHAOS_MIN_PLAYERS = arg('--min-players');
env.ALLOWED_ORIGINS ??= [...links.map((l) => l.url), `http://localhost:${port}`, `http://127.0.0.1:${port}`].join(',');

const line = '-'.repeat(64);
console.log(`\n${line}`);
console.log('  Chaos Club is starting.');
if (links.length === 1) {
  console.log(`\n  Share this link with your team:   ${links[0].url}`);
  if (bindIp === '127.0.0.1') console.log('  (--local: only this computer can open it.)');
} else {
  console.log('\n  Share the link for the network your team is on:');
  for (const l of links) console.log(`    ${l.url.padEnd(28)} (${l.name})`);
  console.log('  Players on the VPN usually need your VPN address (VPN adapters often show up as "Ethernet N");');
  console.log('  players on the same office Wi-Fi/LAN as you use your Wi-Fi/LAN one. Not sure? Try each:');
  console.log('  they all reach the same game.');
}
console.log(`\n  Players need only a browser. Players needed to start a game: ${env.CHAOS_MIN_PLAYERS ?? 4}.`);
if (env.CHAOS_ADMIN_ONLY_CREATE !== 'false') {
  console.log('  Only the admin creates games and events: "Admin sign-in" on the sign-in page.');
  console.log('  The first time: name admin, password chaosclub. Then change it on the home page.');
}
console.log('  AI-written games: on THIS laptop (Claude Code installed and signed in), open');
console.log(`  ${bridgeUrl}, sign in, click "Connect your agent" (on the home page) and paste the two`);
console.log('  commands it shows into another terminal window. Next time start-host starts it for you, or run:');
console.log('    node apps/agent-bridge/dist/chaos-bridge.mjs start');
console.log('  Players who want their own agent (OMEGA, Alien Survival) do the same on their laptop:');
console.log('  the commands download the bridge from this host; they need Node.js 20+ and Claude Code.');
console.log(`\n  Stop with Ctrl+C. Game history is kept in ${relative(root, env.DB_FILE) || env.DB_FILE}.`);
console.log(`${line}\n`);

await import(pathToFileURL(serverEntry).href);
