#!/usr/bin/env node
import { hostname } from 'node:os';
import { parseArgs } from 'node:util';
import { BridgeClient } from './connection/bridge-client.js';
import { normalizeHost, pairWithHost } from './connection/pair.js';
import { AVAILABLE_PROVIDERS, createProvider } from './providers/registry.js';
import { TokenStore } from './security/token-store.js';

const HELP = `Chaos Club agent bridge

Usage:
  chaos-bridge connect --host <url> --code <ABCD-2345> [--name <bridge name>] [start options]
      Pair this laptop with your player, then start. The quickest way in: "Connect your agent" in
      the game shows this line with your code. Next time, "chaos-bridge connect" alone (or start)
      reconnects with the saved pairing.
  chaos-bridge pair --host <url> --code <ABCD-2345> [--name <bridge name>]
      Pair this laptop with your player. Get the code from "Connect your agent" in the game.
  chaos-bridge start [--provider claude|mock] [--model <id>] [--quick-model <id>|default] [--mock-latency <ms>] [--mock-fail-rate <0..1>]
      Connect to the host and work on tasks. Providers: ${AVAILABLE_PROVIDERS.join(', ')}
      claude: (default) your own Claude Code, with whatever sign-in it already has.
      mock:   simulated answers with no AI, for testing only. Pass --provider mock explicitly.
      --quick-model: the model for answers the team waits on (The Interrogation's suspects).
        Default claude-sonnet-5-5 (or CHAOS_BRIDGE_QUICK_MODEL); "default" uses Claude Code's own.
  chaos-bridge status
      Show the saved pairing.
  chaos-bridge forget
      Delete the saved pairing token from this laptop.

The bridge only makes outbound connections to the game host. It never reads or sends Claude
credentials, and never runs shell commands or touches files on the host's behalf.
`;

const log = (msg: string) => console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  const { values } = parseArgs({
    args: rest,
    options: {
      host: { type: 'string' },
      code: { type: 'string' },
      name: { type: 'string' },
      provider: { type: 'string', default: 'claude' },
      model: { type: 'string' },
      'quick-model': { type: 'string' },
      'mock-latency': { type: 'string' },
      'mock-fail-rate': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  const store = new TokenStore();

  if (!command || command === 'help' || values.help) {
    console.log(HELP);
    return 0;
  }

  /** Exchanges the code for this bridge's own token and saves it. */
  const pair = async (hostArg: string, code: string): Promise<void> => {
    const host = normalizeHost(hostArg);
    if (host.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(host)) {
      log('Note: connecting over plain HTTP (fine on the office network; ask your host about TLS otherwise).');
    }
    const bridgeName = (values.name ?? hostname()).slice(0, 40);
    const res = await pairWithHost(host, { code, bridgeName });
    store.save({ host, bridgeId: res.bridgeId, token: res.token, displayName: res.displayName, bridgeName, pairedAt: new Date().toISOString() });
    log(`Paired with ${host} as ${res.displayName}.`);
  };

  switch (command) {
    case 'pair': {
      if (!values.host || !values.code) {
        console.error('pair needs --host and --code');
        return 2;
      }
      await pair(values.host, values.code);
      log('Now run: chaos-bridge start');
      return 0;
    }

    case 'connect': {
      if (values.code) {
        if (!values.host) {
          console.error('connect with --code also needs --host');
          return 2;
        }
        await pair(values.host, values.code);
      } else if (!store.load()) {
        console.error('Not paired yet. Get a code from "Connect your agent" in the game, then run: chaos-bridge connect --host <url> --code <code>');
        return 2;
      }
      return main(['start', ...rest.filter((a, i) => !['--host', '--code', '--name'].includes(a) && !['--host', '--code', '--name'].includes(rest[i - 1] ?? ''))]);
    }

    case 'start': {
      const creds = store.load();
      if (!creds) {
        console.error('Not paired yet. Run: chaos-bridge pair --host <url> --code <code>');
        return 2;
      }
      const quickModel = values['quick-model'] ?? process.env['CHAOS_BRIDGE_QUICK_MODEL'];
      const provider = createProvider(values.provider ?? 'claude', {
        claude: {
          ...(values.model ? { model: values.model } : {}),
          ...(quickModel ? { quickModel } : {}),
          log,
        },
        mock: {
          ...(values['mock-latency'] ? { latencyMs: Number(values['mock-latency']) } : {}),
          ...(values['mock-fail-rate'] ? { failRate: Number(values['mock-fail-rate']) } : {}),
        },
      });
      const client = new BridgeClient({ host: creds.host, token: creds.token, provider, log });
      log(`Starting bridge "${creds.bridgeName}" for ${creds.displayName} with provider "${provider.id}"`);
      client.start();
      const shutdown = () => void client.stop('stopped');
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      const reason = await client.stopped;
      if (reason === 'unauthenticated' || reason === 'revoked') store.clear();
      return reason === 'stopped' || reason === 'superseded' ? 0 : 1;
    }

    case 'status': {
      const creds = store.load();
      if (!creds) console.log('Not paired.');
      else console.log(`Paired with ${creds.host} as ${creds.displayName} (bridge "${creds.bridgeName}", since ${creds.pairedAt}).`);
      return 0;
    }

    case 'forget':
      store.clear();
      console.log('Pairing removed from this laptop. Also revoke it in the game if the token may have leaked.');
      return 0;

    default:
      console.error(`Unknown command "${command}".\n`);
      console.log(HELP);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error((err as Error).message);
    process.exit(1);
  },
);
