const DEFAULT_PORTS: Record<string, string> = {
  'http:': '80',
  'https:': '443',
};

const IGNORED_SCHEMES = new Set(['mailto:', 'tel:', 'javascript:', 'data:', 'blob:', 'about:']);

export interface NormalizeOptions {
  ignoreQueryParams?: string[];
  base?: string;
}

/**
 * Normalizes a URL for crawling and deduplication. The result is stable across
 * equivalent inputs: host casing, default ports, fragments, trailing slashes,
 * parameter order and configured tracking parameters are removed.
 */
export function normalizeUrl(input: string, options: NormalizeOptions = {}): string {
  const raw = input.trim();
  if (raw.length === 0) throw new Error('URL is empty');

  let parsed: URL;
  try {
    parsed = new URL(options.base ? new URL(raw, options.base) : addScheme(raw));
  } catch {
    throw new Error(`Invalid URL: ${raw.slice(0, 200)}`);
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported URL scheme: ${parsed.protocol}`);
  }

  parsed.hash = '';
  parsed.username = '';
  parsed.password = '';

  const ignore = new Set((options.ignoreQueryParams ?? []).map((key) => key.toLowerCase()));
  const entries = [...parsed.searchParams.entries()]
    .filter(([key]) => !ignore.has(key.toLowerCase()))
    .sort(([keyA, valueA], [keyB, valueB]) => {
      const keyCompare = keyA.localeCompare(keyB);
      return keyCompare !== 0 ? keyCompare : valueA.localeCompare(valueB);
    });

  parsed.search = '';
  for (const [key, value] of entries) {
    parsed.searchParams.append(key, value);
  }

  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }
  if (parsed.pathname.length === 0) parsed.pathname = '/';

  return parsed.toString();
}

function addScheme(raw: string): string {
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  return `https://${raw}`;
}

/** Resolves a DOM href against the current page, returning null for non-web links. */
export function resolveHttpUrl(href: string | null | undefined, base: string): string | null {
  if (!href) return null;
  const value = href.trim();
  if (value.length === 0 || value.startsWith('#')) return null;

  try {
    const parsed = new URL(value, base);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isIgnoredHref(href: string): boolean {
  const trimmed = href.trim().toLowerCase();
  return (
    trimmed.startsWith('#') || [...IGNORED_SCHEMES].some((scheme) => trimmed.startsWith(scheme))
  );
}

export function originOf(url: string): string {
  return new URL(url).origin;
}

export function hostOf(url: string): string {
  return new URL(url).host;
}

/** Same-origin by default. Subdomains are opt-in and must use the same port/protocol. */
export function isSameSite(candidate: string, base: string, allowSubdomains: boolean): boolean {
  let candidateUrl: URL;
  let baseUrl: URL;
  try {
    candidateUrl = new URL(candidate);
    baseUrl = new URL(base);
  } catch {
    return false;
  }

  if (candidateUrl.protocol !== baseUrl.protocol) return false;
  const candidatePort = candidateUrl.port || DEFAULT_PORTS[candidateUrl.protocol];
  const basePort = baseUrl.port || DEFAULT_PORTS[baseUrl.protocol];
  if (candidatePort !== basePort) return false;

  const candidateHost = candidateUrl.hostname.toLowerCase();
  const baseHost = baseUrl.hostname.toLowerCase();
  if (candidateHost === baseHost) return true;
  if (!allowSubdomains) return false;
  return candidateHost.endsWith(`.${baseHost}`);
}

/** Supports simple glob-style include/exclude patterns (`*` and `?`). */
export function matchesPattern(url: string, pattern: string): boolean {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  try {
    return new RegExp(`^${escaped}$`, 'i').test(url) || new RegExp(escaped, 'i').test(url);
  } catch {
    return url.toLowerCase().includes(pattern.toLowerCase());
  }
}

export function isPathAllowed(
  url: string,
  includePatterns: string[],
  excludePatterns: string[],
): boolean {
  if (excludePatterns.some((pattern) => matchesPattern(url, pattern))) return false;
  if (includePatterns.length === 0) return true;
  return includePatterns.some((pattern) => matchesPattern(url, pattern));
}

export function safeFileName(value: string, maxLength = 80): string {
  const cleaned = value
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[.\-_]+|[.\-_]+$/g, '')
    .slice(0, maxLength);
  return cleaned.length > 0 ? cleaned : 'artifact';
}

export function pathnameOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}
