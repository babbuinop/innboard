import type { DatabaseProbe, DatabaseStatus } from '@innboard/application';
import type { DatabaseHandle } from './client.js';

export class SqliteDatabaseProbe implements DatabaseProbe {
  constructor(private readonly handle: DatabaseHandle) {}

  async check(): Promise<DatabaseStatus> {
    try {
      this.handle.sqlite.prepare('select 1').get();
      return 'CONNECTED';
    } catch {
      return 'UNAVAILABLE';
    }
  }
}
