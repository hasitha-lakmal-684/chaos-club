import { buildServer } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const server = await buildServer(config);

const url = await server.listen();
server.app.log.info(`Chaos Club host listening on ${url}`);
if (config.devAuthEnabled) server.app.log.warn('Development login is ENABLED (CHAOS_DEV_AUTH=true). Do not use on shared networks.');
if (!config.tls && config.host !== '127.0.0.1' && config.host !== 'localhost') {
  server.app.log.warn('Serving plain HTTP on a network interface. Configure TLS_CERT_FILE/TLS_KEY_FILE for LAN play.');
}

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.app.log.info(`${signal} received, shutting down`);
    server.close().then(
      () => process.exit(0),
      (err: unknown) => {
        server.app.log.error({ err }, 'shutdown failed');
        process.exit(1);
      },
    );
  });
}
