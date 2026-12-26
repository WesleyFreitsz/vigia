import type { Cause } from '../db/schema.js';
import { BlockedAddressError, guardedRequest, internet, type Network } from '../network/guarded-request.js';

export interface ProbeResult {
  durationMs: number;
  cause: Cause | null;
  statusCode: number | null;
  certExpiresAt: Date | null;
}

export interface ProbeTarget {
  url: string;
  expectedText: string | null;
}

const DEADLINE_MS = 10_000;
const MAX_REDIRECTS = 5;
const READ_LIMIT = 512 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const DNS_ERRORS = new Set(['ENOTFOUND', 'ENODATA', 'ESERVFAIL', 'ETIMEOUT', 'EREFUSED', 'EAI_AGAIN']);
const TLS_ERRORS = /^(ERR_TLS|ERR_SSL|EPROTO|CERT_|UNABLE_TO_|DEPTH_ZERO|SELF_SIGNED|HOSTNAME_MISMATCH)/;

export async function probe(
  { url: address, expectedText }: ProbeTarget,
  network: Network = internet,
  deadlineMs = DEADLINE_MS,
): Promise<ProbeResult> {
  const startedAt = performance.now();
  const signal = AbortSignal.timeout(deadlineMs);
  let certExpiresAt: Date | null = null;
  const result = (cause: Cause | null, statusCode: number | null = null): ProbeResult => ({
    durationMs: Math.round(performance.now() - startedAt),
    cause,
    statusCode,
    certExpiresAt,
  });

  try {
    let url = new URL(address);
    for (let hop = 0; ; hop++) {
      const readLimit = expectedText ? READ_LIMIT : 0;
      const response = await guardedRequest(url, { signal, readLimit }, network);
      certExpiresAt ??= response.certExpiresAt;
      const { statusCode, location } = response;
      if (location && REDIRECTS.has(statusCode)) {
        if (hop === MAX_REDIRECTS) return result('http', statusCode);
        url = new URL(location, url);
        continue;
      }
      if (statusCode >= 400) return result('http', statusCode);
      if (expectedText && !response.text.includes(expectedText)) return result('text', statusCode);
      return result(null, statusCode);
    }
  } catch (error) {
    return result(signal.aborted ? 'timeout' : causeOf(error));
  }
}

export function causeOf(error: unknown): Cause {
  if (error instanceof BlockedAddressError) return 'blocked';
  const code = (error as { code?: string }).code ?? '';
  if (DNS_ERRORS.has(code)) return 'dns';
  if (TLS_ERRORS.test(code)) return 'tls';
  return 'connection';
}
