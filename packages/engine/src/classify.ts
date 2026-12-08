import type { PageClassification } from '@wta/contracts';
import type { ExtractedPage } from './extract.js';

export interface Classification {
  classification: PageClassification;
  confidence: number;
}

const PATH_RULES: Array<{ pattern: RegExp; classification: PageClassification }> = [
  { pattern: /(^|\/)(contact|contact-us)(\/|$)/i, classification: 'contact' },
  { pattern: /(^|\/)(about|about-us|company|team)(\/|$)/i, classification: 'about' },
  {
    pattern: /(^|\/)(privacy|terms|legal|cookies|imprint|accessibility)(\/|$)/i,
    classification: 'legal',
  },
  {
    pattern: /(^|\/)(login|signin|sign-in|signup|sign-up|register|auth)(\/|$)/i,
    classification: 'auth',
  },
  { pattern: /(^|\/)(checkout|cart|basket)(\/|$)/i, classification: 'checkout' },
  { pattern: /(^|\/)(dashboard|admin|account|settings)(\/|$)/i, classification: 'dashboard' },
  { pattern: /(^|\/)(search|results)(\/|$)/i, classification: 'search' },
  { pattern: /(^|\/)(product|products|item|shop)(\/|$)/i, classification: 'product' },
  { pattern: /(^|\/)(blog|news|article|post|posts)(\/|$)/i, classification: 'article' },
  {
    pattern: /(^|\/)(category|categories|listing|archive|collections?)(\/|$)/i,
    classification: 'listing',
  },
];

/** Deterministic heuristic page classifier. No model calls or external data. */
export function classifyPage(
  url: string,
  extracted: ExtractedPage,
  httpStatus: number | null,
): Classification {
  if (httpStatus !== null && httpStatus >= 400) {
    return { classification: 'error', confidence: 0.95 };
  }

  let pathname = '/';
  try {
    pathname = new URL(url).pathname;
  } catch {
    // Keep the fallback path.
  }

  if (pathname === '/' || pathname === '') {
    return { classification: 'homepage', confidence: 0.9 };
  }

  for (const rule of PATH_RULES) {
    if (rule.pattern.test(pathname)) {
      return { classification: rule.classification, confidence: 0.8 };
    }
  }

  const title = extracted.title.toLowerCase();
  if (/(404|not found|error)/i.test(title) && extracted.wordCount < 100) {
    return { classification: 'error', confidence: 0.7 };
  }

  if (extracted.formCount > 0 && extracted.controlCount >= 3 && extracted.wordCount < 300) {
    return { classification: 'form', confidence: 0.65 };
  }

  if (extracted.wordCount >= 500 && extracted.headings.length >= 2) {
    return { classification: 'article', confidence: 0.6 };
  }

  if (extracted.links.length >= 25 && extracted.wordCount < 600) {
    return { classification: 'listing', confidence: 0.55 };
  }

  if (extracted.formCount > 0) {
    return { classification: 'form', confidence: 0.5 };
  }

  if (pathname.split('/').filter(Boolean).length === 1) {
    return { classification: 'landing', confidence: 0.5 };
  }

  return { classification: 'other', confidence: 0.4 };
}
