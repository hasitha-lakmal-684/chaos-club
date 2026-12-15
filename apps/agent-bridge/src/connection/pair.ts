import type { ErrorBody, PairRequest, PairResponse } from '@chaos-club/shared-contracts';

export function normalizeHost(host: string): string {
  const url = new URL(host);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Host must be an http(s) URL');
  return url.origin;
}

/** Exchanges a pairing code shown in the browser for this bridge's own token. */
export async function pairWithHost(host: string, req: PairRequest): Promise<PairResponse> {
  let res: Response;
  try {
    res = await fetch(`${normalizeHost(host)}/api/bridges/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Error(`Could not reach the game host at ${host}: ${(err as Error).message}`);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (body as ErrorBody | null)?.error?.message ?? `HTTP ${res.status}`;
    throw new Error(`Pairing failed: ${message}`);
  }
  return body as PairResponse;
}
