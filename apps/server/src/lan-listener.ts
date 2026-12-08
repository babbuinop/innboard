import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http';
import type { Socket } from 'node:net';
import type { Logger } from 'pino';
import type { LanAddress, LanListener } from '@innboard/application';
import { DomainError } from '@innboard/domain';
import type { ListenerInfo } from './guards.js';

export interface LanListenerDeps {
  /** Fastify's request handler, bound late because the application is built after this listener. */
  handler: () => RequestListener;
  /** Usable LAN addresses, best first. Only the first is used (ARCHITECTURE §15). */
  addresses: () => string[];
  port: number;
  /** Lets the realtime gateway serve the new listener, and stop serving it. */
  onOpen: (server: Server) => void;
  onClose: (server: Server) => void;
  logger: Logger;
}

/** The second listener that Start session opens and End session closes (ADR-024). */
export class HttpLanListener implements LanListener, ListenerInfo {
  private server: Server | null = null;

  constructor(private readonly deps: LanListenerDeps) {}

  /** True when the request arrived through the LAN listener. Works for HTTP and for WebSocket upgrades. */
  isLan(request: IncomingMessage): boolean {
    return (
      this.server !== null &&
      (request.socket as Socket & { server?: unknown }).server === this.server
    );
  }

  async open(): Promise<LanAddress[]> {
    if (this.server) throw new Error('The LAN listener is already open.');
    const address = this.deps.addresses()[0];
    if (!address) {
      throw new DomainError('SERVICE_UNAVAILABLE', { message: 'No usable LAN address was found.' });
    }

    const server = createServer(this.deps.handler());
    server.on('clientError', (_error, socket) => {
      if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    });
    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.deps.port, address, () => {
          server.off('error', reject);
          resolve();
        });
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      throw new DomainError('SERVICE_UNAVAILABLE', {
        message:
          code === 'EADDRINUSE'
            ? `Port ${this.deps.port} is already in use.`
            : `Cannot listen on ${address}.`,
      });
    }

    this.server = server;
    this.deps.onOpen(server);
    const port = (server.address() as { port: number }).port;
    this.deps.logger.info({ address, port }, 'LAN listener open');
    return [{ address, port, url: `http://${address}:${port}` }];
  }

  async close(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = null;
    this.deps.onClose(server);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    this.deps.logger.info('LAN listener closed');
  }
}
