import { Resolver } from 'node:dns/promises';
import { request as httpRequest, type RequestOptions } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { TLSSocket } from 'node:tls';
import { isPublicAddress } from './addresses.js';

export class BlockedAddressError extends Error {}

export interface Network {
  resolve: (hostname: string) => Promise<string[]>;
  isPublic: (address: string) => boolean;
}

export interface GuardedResponse {
  statusCode: number;
  location: string | undefined;
  certExpiresAt: Date | null;
  text: string;
}

interface GuardedOptions {
  signal: AbortSignal;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  readLimit?: number;
}

const ATTEMPT_PER_ADDRESS_MS = 1500;
const resolver = new Resolver({ timeout: 2500, tries: 2 });

export const internet: Network = {
  isPublic: isPublicAddress,
  async resolve(hostname) {
    const [ipv4, ipv6] = await Promise.allSettled([resolver.resolve4(hostname), resolver.resolve6(hostname)]);
    const addresses = [ipv4, ipv6].flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : []));
    if (addresses.length === 0 && ipv4.status === 'rejected') throw ipv4.reason;
    return addresses;
  },
};

export function isAllowedUrl(url: URL, isPublic = isPublicAddress): boolean {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = bareHost(url);
  return host !== 'localhost' && (!isIP(host) || isPublic(host));
}

const bareHost = (url: URL) => url.hostname.replace(/^\[|\]$/g, '');

async function locate(url: URL, network: Network): Promise<string[]> {
  if (!isAllowedUrl(url, network.isPublic)) throw new BlockedAddressError();
  const host = bareHost(url);
  if (isIP(host)) return [host];
  const addresses = await network.resolve(host);
  if (addresses.length === 0 || !addresses.every((address) => network.isPublic(address))) {
    throw new BlockedAddressError();
  }
  return addresses;
}

const connectOnlyTo = (addresses: string[]): LookupFunction => {
  const known = addresses.map((address) => ({ address, family: isIP(address) }));
  return (_hostname, options, callback) => {
    if (options.all) callback(null, known);
    else callback(null, known[0]!.address, known[0]!.family);
  };
};

function untilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const abort = () => reject(signal.reason as Error);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

export async function guardedRequest(
  url: URL,
  { signal, method = 'GET', headers, body, readLimit = 0 }: GuardedOptions,
  network: Network,
): Promise<GuardedResponse> {
  const addresses = await Promise.race([locate(url, network), untilAborted(signal)]);
  const options: RequestOptions = {
    method,
    signal,
    agent: false,
    lookup: connectOnlyTo(addresses),
    headers: { 'user-agent': 'Vigia/1.0', 'accept-encoding': 'identity', ...headers },
  };

  return new Promise((resolve, reject) => {
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const request = send(
      url,
      { ...options, autoSelectFamilyAttemptTimeout: ATTEMPT_PER_ADDRESS_MS } as RequestOptions,
      (response) => {
        const { socket } = response;
        const validTo = socket instanceof TLSSocket && socket.getPeerCertificate().valid_to;
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () => {
          response.destroy();
          resolve({
            statusCode: response.statusCode ?? 0,
            location: response.headers.location,
            certExpiresAt: validTo ? new Date(validTo) : null,
            text: Buffer.concat(chunks).subarray(0, readLimit).toString('utf8'),
          });
        };
        if (readLimit === 0) return finish();
        response.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
          size += chunk.length;
          if (size >= readLimit) finish();
        });
        response.on('end', finish);
        response.on('error', reject);
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}
