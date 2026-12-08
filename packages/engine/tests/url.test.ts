import { describe, expect, it } from 'vitest';
import { isSameSite, normalizeUrl, resolveHttpUrl, safeFileName } from '../src/url.js';

describe('normalizeUrl', () => {
  it('removes fragments, default ports, trailing slashes and tracking params', () => {
    expect(
      normalizeUrl('HTTPS://Example.COM:443/path/?utm_source=x&b=2&a=1#section', {
        ignoreQueryParams: ['utm_source'],
      }),
    ).toBe('https://example.com/path?a=1&b=2');
  });

  it('normalizes the root path', () => {
    expect(normalizeUrl('http://example.com')).toBe('http://example.com/');
  });

  it('adds https when a scheme is omitted', () => {
    expect(normalizeUrl('example.com/docs')).toBe('https://example.com/docs');
  });

  it('rejects unsupported schemes', () => {
    expect(() => normalizeUrl('file:///etc/passwd')).toThrow(/Unsupported URL scheme/);
  });
});

describe('resolveHttpUrl', () => {
  it('resolves relative links and rejects non-web schemes', () => {
    expect(resolveHttpUrl('/about', 'https://example.com/')).toBe('https://example.com/about');
    expect(resolveHttpUrl('mailto:a@example.com', 'https://example.com/')).toBeNull();
    expect(resolveHttpUrl('#top', 'https://example.com/')).toBeNull();
  });
});

describe('isSameSite', () => {
  it('requires an exact host by default', () => {
    expect(isSameSite('https://example.com/a', 'https://example.com', false)).toBe(true);
    expect(isSameSite('https://blog.example.com/a', 'https://example.com', false)).toBe(false);
  });

  it('allows opted-in subdomains on the same protocol and port', () => {
    expect(isSameSite('https://blog.example.com/a', 'https://example.com', true)).toBe(true);
    expect(isSameSite('https://blog.example.com:8443/a', 'https://example.com', true)).toBe(false);
  });
});

describe('safeFileName', () => {
  it('removes path separators and unsafe characters', () => {
    expect(safeFileName('../../evil name?.png')).toBe('evil-name-.png');
    expect(safeFileName('')).toBe('artifact');
  });
});
