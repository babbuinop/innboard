import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defaultCampaignMigrationsFolder, defaultMigrationsFolder } from '@innboard/database';
import type { IncomingMessage } from 'node:http';
import type { Clock } from '@innboard/application';

export interface ServerConfig {
  /** The planning listener is always loopback (ARCHITECTURE §9.1). */
  host: string;
  /** 0 asks the operating system for a free port. */
  port: number;
  /** The LAN listener that Start session opens. Fixed, because QR codes and bookmarks name it. */
  sessionPort: number;
  dataDir: string;
  logLevel: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'silent';
  migrationsFolder: string;
  /** The campaign database's own migrations (ADR-030), run when a campaign folder is opened. */
  campaignMigrationsFolder: string;
  /** The built `table-web`, served at `/`. */
  tableWebDir: string | null;
  /** The built GM console, served only to the GM at `/gm/`. */
  gmAppDir: string | null;
  /** The demo campaign's exports, `demo-<language>.zip`, built with the application (ADR-038, amendment). */
  demoDir: string | null;

  // Seams for tests; the defaults are what runs for real.
  /** A fixed GM key instead of a generated one. */
  gmKey?: string;
  /** Usable LAN addresses, best first. Defaults to the ranked addresses of this computer. */
  lanAddresses?: () => string[];
  /** Decides whether a request comes from the GM's computer. Defaults to the loopback socket address. */
  isGmAddress?: (request: IncomingMessage) => boolean;
  limits?: { joinPerMinute?: number; secretsPerMinute?: number; movesPerSecond?: number };
  clock?: Clock;
  /** The latency instrument (ticket 0.8/01), development only: set by `INNBOARD_LATENCY=1`, never on by default. */
  latency?: boolean;
  /** The realtime heartbeat interval in ms (default 15 s); a test shortens it to see a round trip quickly. */
  heartbeatMs?: number;
  /** How often a running session writes that the server is alive (default a minute); a test shortens it. */
  sessionHeartbeatMs?: number;
}

export const DEFAULT_PORT = 47820;
export const DEFAULT_SESSION_PORT = 47821;
const LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'silent'] as const;

/** Bundled builds ship the migrations next to the entry file; from source they live in the package. */
export function resolveMigrationsFolder(entryDir: string): string {
  const bundled = join(entryDir, 'migrations');
  return existsSync(bundled) ? bundled : defaultMigrationsFolder();
}

/** The campaign migration set, bundled next to the entry file the same way (ADR-030). */
export function resolveCampaignMigrationsFolder(entryDir: string): string {
  const bundled = join(entryDir, 'campaign-migrations');
  return existsSync(bundled) ? bundled : defaultCampaignMigrationsFolder();
}

function portFrom(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  const port = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error(`${name} must be an integer from 0 to 65535, got "${raw}"`);
  }
  return port;
}

/** Reads the configuration from the environment. Invalid values fail loudly at start. */
export function loadConfig(env: NodeJS.ProcessEnv, entryDir: string): ServerConfig {
  const port = portFrom(env, 'INNBOARD_PORT', DEFAULT_PORT);
  const sessionPort = portFrom(env, 'INNBOARD_SESSION_PORT', DEFAULT_SESSION_PORT);
  const positive = (name: string): number | undefined => {
    const raw = env[name];
    if (raw === undefined) return undefined;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1)
      throw new Error(`${name} must be a positive integer, got "${raw}"`);
    return value;
  };
  const logLevel = (env.INNBOARD_LOG_LEVEL ?? 'info') as ServerConfig['logLevel'];
  if (!LEVELS.includes(logLevel)) {
    throw new Error(
      `INNBOARD_LOG_LEVEL must be one of ${LEVELS.join(', ')}, got "${env.INNBOARD_LOG_LEVEL}"`,
    );
  }
  return {
    host: '127.0.0.1',
    port,
    sessionPort,
    dataDir: resolve(env.INNBOARD_DATA ?? './data'),
    logLevel,
    migrationsFolder: env.INNBOARD_MIGRATIONS ?? resolveMigrationsFolder(entryDir),
    campaignMigrationsFolder:
      env.INNBOARD_CAMPAIGN_MIGRATIONS ?? resolveCampaignMigrationsFolder(entryDir),
    limits: {
      joinPerMinute: positive('INNBOARD_JOIN_PER_MINUTE'),
      secretsPerMinute: positive('INNBOARD_SECRETS_PER_MINUTE'),
    },
    tableWebDir: env.INNBOARD_TABLE_DIR ? resolve(env.INNBOARD_TABLE_DIR) : null,
    gmAppDir: env.INNBOARD_GM_DIR ? resolve(env.INNBOARD_GM_DIR) : null,
    demoDir: env.INNBOARD_DEMO_DIR ? resolve(env.INNBOARD_DEMO_DIR) : null,
    latency: env.INNBOARD_LATENCY === '1',
  };
}
