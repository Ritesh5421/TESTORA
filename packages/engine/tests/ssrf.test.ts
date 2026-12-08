import { describe, expect, it } from 'vitest';
import { DEFAULT_URL_POLICY, urlPolicySchema } from '@wta/contracts';
import { preflightTarget } from '../src/preflight.js';
import { isPrivateAddress } from '../src/ssrf.js';

const testPolicy = urlPolicySchema.parse({ allowPrivateTargets: true });

describe('isPrivateAddress', () => {
  it.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '255.255.255.255',
    '224.0.0.1',
    '192.0.2.10',
    '::1',
    'fe80::1',
    'fc00::1',
    '::ffff:127.0.0.1',
  ])('classifies %s as non-public', (address) => {
    expect(isPrivateAddress(address)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111'])(
    'classifies public address %s as routable',
    (address) => {
      expect(isPrivateAddress(address)).toBe(false);
    },
  );
});

describe('preflightTarget SSRF policy', () => {
  it('rejects loopback when private targets are not allowed', async () => {
    const result = await preflightTarget('http://127.0.0.1:5050/', DEFAULT_URL_POLICY);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('PRIVATE_ADDRESS');
  });

  it('rejects localhost and decimal, hex and octal IPv4 encodings', async () => {
    for (const url of [
      'http://localhost:5050/',
      'http://2130706433/',
      'http://0x7f000001/',
      'http://0177.0.0.1/',
    ]) {
      const result = await preflightTarget(url, DEFAULT_URL_POLICY);
      expect(result.ok, url).toBe(false);
      if (!result.ok) expect(result.code, url).toBe('PRIVATE_ADDRESS');
    }
  });

  it('rejects cloud metadata addresses', async () => {
    const result = await preflightTarget(
      'http://169.254.169.254/latest/meta-data/',
      DEFAULT_URL_POLICY,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('PRIVATE_ADDRESS');
  });

  it('rejects IPv6 loopback', async () => {
    const result = await preflightTarget('http://[::1]:5050/', DEFAULT_URL_POLICY);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('PRIVATE_ADDRESS');
  });

  it('rejects credentials, unsupported schemes and overlong URLs', async () => {
    const credentials = await preflightTarget('http://user:pass@example.com/', DEFAULT_URL_POLICY);
    expect(credentials.ok).toBe(false);
    if (!credentials.ok) expect(credentials.code).toBe('CREDENTIALS_NOT_ALLOWED');

    const file = await preflightTarget('file:///etc/passwd', DEFAULT_URL_POLICY);
    expect(file.ok).toBe(false);
    if (!file.ok) expect(file.code).toBe('BLOCKED_SCHEME');

    const long = await preflightTarget(
      `http://example.com/${'a'.repeat(3_000)}`,
      DEFAULT_URL_POLICY,
    );
    expect(long.ok).toBe(false);
    if (!long.ok) expect(long.code).toBe('URL_TOO_LONG');
  });

  it('rejects unresolvable hostnames', async () => {
    const result = await preflightTarget('http://definitely-not-real.invalid/', DEFAULT_URL_POLICY);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('UNRESOLVABLE_HOST');
  });

  it('allows loopback only when the test policy explicitly enables it', async () => {
    const result = await preflightTarget('http://127.0.0.1:5050/', testPolicy);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.normalizedUrl).toBe('http://127.0.0.1:5050/');
      expect(result.origin).toBe('http://127.0.0.1:5050');
    }
  });
});
