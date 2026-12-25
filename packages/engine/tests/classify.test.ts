import { describe, expect, it } from 'vitest';
import { classifyPage } from '../src/classify.js';
import type { ExtractedPage } from '../src/extract.js';

function extracted(overrides: Partial<ExtractedPage> = {}): ExtractedPage {
  return {
    title: 'Example',
    metaDescription: '',
    metaRobots: '',
    hasViewportMeta: true,
    headings: ['Example'],
    h1s: ['Example'],
    ids: [],
    links: [],
    images: [],
    forms: [],
    unownedControls: [],
    duplicateIds: [],
    resources: [],
    formCount: 0,
    controlCount: 0,
    wordCount: 100,
    domNodes: 50,
    textSample: '',
    scrollWidth: 1280,
    scrollHeight: 720,
    viewportWidth: 1280,
    viewportHeight: 720,
    ...overrides,
  };
}

describe('classifyPage', () => {
  it('classifies the homepage by path', () => {
    expect(classifyPage('https://example.com/', extracted(), 200).classification).toBe('homepage');
  });

  it('classifies known path types', () => {
    expect(classifyPage('https://example.com/about-us', extracted(), 200).classification).toBe(
      'about',
    );
    expect(classifyPage('https://example.com/login', extracted(), 200).classification).toBe('auth');
    expect(classifyPage('https://example.com/privacy', extracted(), 200).classification).toBe(
      'legal',
    );
  });

  it('classifies HTTP errors as error pages', () => {
    expect(classifyPage('https://example.com/missing', extracted(), 404).classification).toBe(
      'error',
    );
  });

  it('classifies form-heavy pages', () => {
    expect(
      classifyPage(
        'https://example.com/signup-form',
        extracted({ formCount: 1, controlCount: 5, wordCount: 80 }),
        200,
      ).classification,
    ).toBe('form');
  });

  it('is deterministic for identical input', () => {
    const first = classifyPage('https://example.com/x', extracted(), 200);
    const second = classifyPage('https://example.com/x', extracted(), 200);
    expect(first).toEqual(second);
  });
});
