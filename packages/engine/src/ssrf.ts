import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import type { PreflightFailureCode, UrlPolicy } from '@wta/contracts';

export class SecurityError extends Error {
  readonly code: PreflightFailureCode;

  constructor(code: PreflightFailureCode, message: string) {
    super(message);
    this.name = 'SecurityError';
    this.code = code;
  }
}

interface DnsCacheEntry {
  addresses: string[];
  expiresAt: number;
}

const DNS_TTL_MS = 30_000;
const dnsCache = new Map<string, DnsCacheEntry>();

const BLOCKED_RANGES = new Set([
  'loopback',
  'private',
  'linkLocal',
  'carrierGradeNat',
  'uniqueLocal',
  'unspecified',
  'broadcast',
  'multicast',
  'reserved',
  'deprecatedSiteLocal',
  'ipv4Mapped',
]);

/** Returns true when an IP address is not publicly routable. */
export function isPrivateAddress(address: string): boolean {
  let parsed: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    parsed = ipaddr.process(address);
  } catch {
    return true;
  }

  const range = parsed.range();
  return range !== 'unicast' && BLOCKED_RANGES.has(range);
}

function isIpLiteral(hostname: string): boolean {
  const unwrapped =
    hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  return ipaddr.isValid(unwrapped);
}

async function resolveHost(hostname: string): Promise<string[]> {
  const key = hostname.toLowerCase();
  const cached = dnsCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.addresses;

  let results;
  try {
    results = await lookup(key, { all: true, verbatim: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
      throw new SecurityError('UNRESOLVABLE_HOST', `Host "${hostname}" could not be resolved.`);
    }
    throw new SecurityError('DNS_FAILURE', `DNS lookup failed for "${hostname}".`);
  }

  if (results.length === 0) {
    throw new SecurityError('UNRESOLVABLE_HOST', `Host "${hostname}" has no DNS records.`);
  }

  const addresses = results.map((result) => result.address);
  dnsCache.set(key, { addresses, expiresAt: Date.now() + DNS_TTL_MS });
  return addresses;
}

/**
 * Validates a URL against SSRF policy. DNS is resolved for hostnames and every
 * returned address is checked. Set policy.allowPrivateTargets only for tests.
 */
export async function assertUrlSecurity(url: string, policy: UrlPolicy): Promise<URL> {
  if (url.length > policy.maxUrlLength) {
    throw new SecurityError(
      'URL_TOO_LONG',
      `URL exceeds the maximum length of ${policy.maxUrlLength} characters.`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SecurityError('INVALID_URL', 'The URL is not valid.');
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new SecurityError(
      'BLOCKED_SCHEME',
      `Only http and https URLs are supported (received ${parsed.protocol}).`,
    );
  }

  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new SecurityError(
      'CREDENTIALS_NOT_ALLOWED',
      'URLs containing embedded credentials are not allowed.',
    );
  }

  if (policy.allowPrivateTargets) return parsed;

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (hostname.length === 0) {
    throw new SecurityError('INVALID_URL', 'The URL has no hostname.');
  }

  if (hostname.toLowerCase() === 'localhost' || hostname.toLowerCase().endsWith('.localhost')) {
    throw new SecurityError('PRIVATE_ADDRESS', 'Loopback and local hostnames are not allowed.');
  }

  if (isIpLiteral(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw new SecurityError(
        'PRIVATE_ADDRESS',
        `The address ${hostname} is private, loopback or reserved.`,
      );
    }
    return parsed;
  }

  const addresses = await resolveHost(hostname);
  const privateAddress = addresses.find((address) => isPrivateAddress(address));
  if (privateAddress) {
    throw new SecurityError(
      'PRIVATE_ADDRESS',
      `Host "${hostname}" resolves to the non-public address ${privateAddress}.`,
    );
  }

  return parsed;
}

/** Request-time guard used by Playwright route interception. */
export async function isRequestAllowed(url: string, policy: UrlPolicy): Promise<boolean> {
  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) {
    return true;
  }
  try {
    await assertUrlSecurity(url, policy);
    return true;
  } catch {
    return false;
  }
}

export function clearDnsCache(): void {
  dnsCache.clear();
}
