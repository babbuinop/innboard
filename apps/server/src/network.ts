import { execFileSync } from 'node:child_process';
import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os';

/**
 * Which LAN address to hand out to phones and tablets. A computer often has several: Wi-Fi, a VPN,
 * Docker, a virtual bridge, a hotspot link-local one. Only one is reachable from the table, and a
 * QR code with the wrong one is worse than none. The interface of the default route comes first,
 * then other physical-looking ones; clearly virtual ones are dropped.
 */
const VIRTUAL =
  /^(lo|utun|awdl|llw|bridge|vmnet|vboxnet|docker|veth|br-|tailscale|tun|tap|gif|stf|ap|anpi|vnic|zt)/i;

export interface RankedAddress {
  name: string;
  address: string;
}

type Interfaces = Record<string, NetworkInterfaceInfo[] | undefined>;

export function rankAddresses(
  interfaces: Interfaces,
  defaultInterface: string | null = null,
): RankedAddress[] {
  const found: RankedAddress[] = [];
  for (const [name, list] of Object.entries(interfaces ?? {})) {
    if (VIRTUAL.test(name)) continue;
    for (const entry of list ?? []) {
      // Older Node versions report the family as a number.
      const isV4 = entry.family === 'IPv4' || (entry.family as unknown) === 4;
      if (!isV4 || entry.internal || entry.address.startsWith('169.254.')) continue;
      found.push({ name, address: entry.address });
    }
  }
  const score = (a: RankedAddress) =>
    a.name === defaultInterface ? 0 : /^en\d+$/.test(a.name) ? 1 : 2;
  return found
    .map((entry, order) => ({ entry, order }))
    .sort((a, b) => score(a.entry) - score(b.entry) || a.order - b.order)
    .map(({ entry }) => entry);
}

/** The interface carrying the default route, or `null` when it cannot be found (the ranking then falls back to names). */
export function defaultInterface(platform: NodeJS.Platform = process.platform): string | null {
  try {
    const run = (command: string, args: string[]) =>
      execFileSync(command, args, {
        encoding: 'utf8',
        timeout: 1500,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    if (platform === 'darwin')
      return /interface:\s*(\S+)/.exec(run('route', ['-n', 'get', 'default']))?.[1] ?? null;
    if (platform === 'linux')
      return /\bdev\s+(\S+)/.exec(run('ip', ['route', 'show', 'default']))?.[1] ?? null;
  } catch {
    /* no route command: fall back on the names */
  }
  return null;
}

export const lanAddresses = (): RankedAddress[] =>
  rankAddresses(networkInterfaces(), defaultInterface());
