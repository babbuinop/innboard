import type { IncomingMessage } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { DomainError } from '@innboard/domain';
import { declaredView } from './auth.js';
import { sendError } from './errors.js';

/** Tells which listener a request came through: the LAN one is only open during a session (ADR-024). */
export interface ListenerInfo {
  isLan(request: IncomingMessage): boolean;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1']);
const IPV4_LITERAL = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** `127.0.0.1:47820` becomes `127.0.0.1`. */
export function hostnameOf(hostHeader: string | undefined): string {
  if (!hostHeader) return '';
  return hostHeader.toLowerCase().replace(/:\d+$/, '');
}

function isIpv4Literal(hostname: string): boolean {
  const match = IPV4_LITERAL.exec(hostname);
  return match !== null && match.slice(1).every((octet) => Number(octet) <= 255);
}

/**
 * The loopback listener answers only to `localhost` and `127.0.0.1`, so a web page cannot reach it
 * through DNS rebinding. The LAN listener answers only to an IP literal, never to a DNS name, which
 * closes the same attack against the LAN address (API §27.1, ADR-024).
 */
export function hostIsAllowed(onLan: boolean, hostHeader: string | undefined): boolean {
  const hostname = hostnameOf(hostHeader);
  return onLan ? isIpv4Literal(hostname) : LOOPBACK_HOSTS.has(hostname);
}

/** True when there is no `Origin`, or it names the very host the request was sent to. */
export function originMatchesHost(origin: string | undefined, host: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

export function registerRequestGuards(app: FastifyInstance, listeners: ListenerInfo): void {
  app.addHook('onRequest', async (request, reply) => {
    // No page may frame ours (clickjacking). A route with its own policy repeats `frame-ancestors`.
    reply.header('content-security-policy', "frame-ancestors 'none'");
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');

    if (!hostIsAllowed(listeners.isLan(request.raw), request.headers.host)) {
      return sendError(
        reply,
        request,
        'FORBIDDEN',
        'This server is not reachable under that name.',
      );
    }

    // State-changing API calls must come from our own pages: same origin, and the custom header that
    // a cross-site form cannot set (defence against requests from other sites).
    if (!READ_ONLY.has(request.method) && request.url.startsWith('/api/')) {
      if (!originMatchesHost(request.headers.origin, request.headers.host)) {
        return sendError(reply, request, 'FORBIDDEN', 'Cross-origin request refused.');
      }
      if (declaredView(request.headers['x-view']) === undefined) {
        throw new DomainError('BAD_REQUEST', { details: [{ field: 'x-view', code: 'REQUIRED' }] });
      }
    }
    return undefined;
  });
}
