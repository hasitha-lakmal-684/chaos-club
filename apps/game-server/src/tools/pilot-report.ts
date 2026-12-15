/**
 * Prints the internal-pilot report for a host database.
 *   npm run pilot:report                       (uses DB_FILE or ./data/chaos-club.db)
 *   npm run pilot:report -- --db path/to.db --since 2026-11-20
 */
import { parseArgs } from 'node:util';
import { openDatabase } from '../persistence/db.js';
import { buildPilotReport } from '../pilot/report.js';

const { values } = parseArgs({ options: { db: { type: 'string' }, since: { type: 'string' } } });
const file = values.db ?? process.env['DB_FILE'] ?? './data/chaos-club.db';
const since = values.since ? Date.parse(values.since) : undefined;
if (values.since && Number.isNaN(since)) {
  console.error(`--since must be a date, got "${values.since}"`);
  process.exit(2);
}
const handle = openDatabase(file);
try {
  console.log(buildPilotReport(handle.db, since !== undefined ? { since } : {}));
} finally {
  handle.close();
}
