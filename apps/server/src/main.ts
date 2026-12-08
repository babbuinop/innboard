import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { startServer } from './server.js';

const config = loadConfig(process.env, dirname(fileURLToPath(import.meta.url)));
const server = await startServer(config);
// A machine-readable line for whatever supervises this process (the end-to-end tests, a service manager).
// It carries the address only: never the GM key.
process.stdout.write(`InnBoard server ready at ${server.url}\n`);

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  server.logger.info({ signal }, 'shutting down');
  await server.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
