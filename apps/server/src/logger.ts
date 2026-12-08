import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { pino, type DestinationStream, type Logger } from 'pino';

/**
 * Structured logs (ARCHITECTURE §23). They must never contain credentials, join tokens, the GM key
 * or private campaign content. Query strings are dropped because join QR codes carry tokens in them.
 */
export const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  '*.authorization',
  '*.cookie',
  '*.token',
  '*.accessToken',
  '*.gmKey',
  '*.key',
  'authorization',
  'cookie',
  'token',
  'accessToken',
  'gmKey',
  'key',
];

export function stripQuery(url: string): string {
  const index = url.indexOf('?');
  return index === -1 ? url : url.slice(0, index);
}

export interface LoggerOptions {
  level: string;
  /** Where to write. Defaults to standard output. */
  stream?: DestinationStream;
  /** A log file, created with its folder when given. */
  file?: string;
}

export function createLogger({ level, stream, file }: LoggerOptions): Logger {
  let destination = stream;
  if (!destination && file) {
    mkdirSync(dirname(file), { recursive: true });
    destination = pino.destination({ dest: file, sync: false });
  }
  return pino(
    {
      level,
      // pino adds the machine's hostname by default, which usually contains the owner's name.
      base: { pid: process.pid },
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      serializers: {
        req(request: {
          method?: string;
          url?: string;
          id?: string;
          socket?: { remoteAddress?: string };
        }) {
          return {
            id: request.id,
            method: request.method,
            url: stripQuery(request.url ?? ''),
            remoteAddress: request.socket?.remoteAddress,
          };
        },
        err: pino.stdSerializers.err,
      },
    },
    destination,
  );
}
