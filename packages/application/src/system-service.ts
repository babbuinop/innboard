import { SUPPORTED_LOCALES, type SupportedLocale } from '@innboard/domain';
import type { DatabaseProbe, DatabaseStatus, RuntimeInfo } from './ports.js';

export const API_VERSION = 'v1';

export interface HealthReport {
  status: 'OK' | 'DEGRADED';
  version: string;
  apiVersion: string;
  database: DatabaseStatus;
}

export interface SystemInfo {
  applicationVersion: string;
  apiVersion: string;
  serverStatus: 'RUNNING';
  lanEnabled: boolean;
  supportedLocales: readonly SupportedLocale[];
}

export interface SystemServiceDeps {
  applicationVersion: string;
  database: DatabaseProbe;
  runtime: RuntimeInfo;
}

/** Application status and diagnostics (API §7). It never exposes paths, secrets or campaign data. */
export class SystemService {
  constructor(private readonly deps: SystemServiceDeps) {}

  async health(): Promise<HealthReport> {
    let database: DatabaseStatus;
    try {
      database = await this.deps.database.check();
    } catch {
      database = 'UNAVAILABLE';
    }
    return {
      status: database === 'CONNECTED' ? 'OK' : 'DEGRADED',
      version: this.deps.applicationVersion,
      apiVersion: API_VERSION,
      database,
    };
  }

  info(): SystemInfo {
    return {
      applicationVersion: this.deps.applicationVersion,
      apiVersion: API_VERSION,
      serverStatus: 'RUNNING',
      lanEnabled: this.deps.runtime.mode() === 'SESSION',
      supportedLocales: SUPPORTED_LOCALES,
    };
  }
}
