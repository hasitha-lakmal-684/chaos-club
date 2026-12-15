import { networkInterfaces } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isServerMachineAddress, normalizeAddress } from '../src/agents/server-machine.js';

describe('server machine check (keeps OMEGA on the host)', () => {
  it('normalizes IPv4-mapped and scoped addresses', () => {
    expect(normalizeAddress('::ffff:10.1.2.3')).toBe('10.1.2.3');
    expect(normalizeAddress('FE80::1%12')).toBe('fe80::1');
    expect(normalizeAddress('::ffff:abcd')).toBe('::ffff:abcd');
  });

  it("accepts loopback and this machine's own interface addresses", () => {
    for (const a of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) expect(isServerMachineAddress(a)).toBe(true);
    const own = Object.values(networkInterfaces()).flat().filter((i) => i !== undefined);
    for (const i of own) expect(isServerMachineAddress(i.family === 'IPv4' ? `::ffff:${i.address}` : i.address)).toBe(true);
  });

  it('rejects other machines and a missing address', () => {
    const own = new Set(Object.values(networkInterfaces()).flat().map((i) => i?.address));
    const other = ['203.0.113.7', '198.51.100.20', '2001:db8::1'].find((a) => !own.has(a))!;
    expect(isServerMachineAddress(other)).toBe(false);
    expect(isServerMachineAddress(undefined)).toBe(false);
    expect(isServerMachineAddress('')).toBe(false);
  });
});
