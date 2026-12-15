import { networkInterfaces } from 'node:os';

/** `::ffff:10.0.0.5` → `10.0.0.5`; `fe80::1%12` → `fe80::1`. */
export function normalizeAddress(address: string): string {
  return address
    .trim()
    .toLowerCase()
    .replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, '')
    .replace(/%.*$/, '');
}

/**
 * True when a connection comes from the machine the game server runs on: loopback, or one of this
 * machine's own interface addresses. Decided from the TCP peer address the server sees, never from
 * anything the client says about itself. Used to keep OMEGA on the host's machine.
 */
export function isServerMachineAddress(address: string | undefined): boolean {
  if (!address) return false;
  const a = normalizeAddress(address);
  if (a === '::1' || a.startsWith('127.')) return true;
  return Object.values(networkInterfaces())
    .flat()
    .some((i) => i !== undefined && normalizeAddress(i.address) === a);
}
