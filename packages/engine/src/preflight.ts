import type { PreflightResult, UrlPolicy } from '@wta/contracts';
import { SecurityError, assertUrlSecurity } from './ssrf.js';
import { normalizeUrl } from './url.js';

/**
 * Validates and normalizes a scan target. Never throws for policy failures;
 * returns the contract's discriminated result instead.
 */
export async function preflightTarget(url: string, policy: UrlPolicy): Promise<PreflightResult> {
  const explicitScheme = /^([a-zA-Z][a-zA-Z\d+.-]*):/.exec(url.trim())?.[1]?.toLowerCase();
  if (explicitScheme && explicitScheme !== 'http' && explicitScheme !== 'https') {
    return {
      ok: false,
      code: 'BLOCKED_SCHEME',
      message: `Only http and https URLs are supported (received ${explicitScheme}:).`,
    };
  }

  try {
    const credentialProbe = new URL(url.includes('://') ? url : `https://${url}`);
    if (credentialProbe.username.length > 0 || credentialProbe.password.length > 0) {
      return {
        ok: false,
        code: 'CREDENTIALS_NOT_ALLOWED',
        message: 'URLs containing embedded credentials are not allowed.',
      };
    }
  } catch {
    // Normalization below produces the canonical invalid-URL result.
  }

  let normalized: string;
  try {
    normalized = normalizeUrl(url);
  } catch (error) {
    return {
      ok: false,
      code: 'INVALID_URL',
      message: error instanceof Error ? error.message : 'The URL is not valid.',
    };
  }

  try {
    const parsed = await assertUrlSecurity(normalized, policy);
    return {
      ok: true,
      normalizedUrl: parsed.toString(),
      origin: parsed.origin,
      host: parsed.host,
    };
  } catch (error) {
    if (error instanceof SecurityError) {
      return { ok: false, code: error.code, message: error.message };
    }
    return {
      ok: false,
      code: 'INVALID_URL',
      message: error instanceof Error ? error.message : 'The URL is not valid.',
    };
  }
}
