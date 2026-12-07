import { describe, expect, it } from 'vitest';
import {
  RULES,
  RULE_BY_ID,
  RULE_IDS,
  SCORING_VERSION,
  computeHealthScore,
  severityForAxeImpact,
} from './rules.js';
import { EMPTY_SEVERITY_COUNTS } from './domain.js';

describe('rule catalog', () => {
  it('has unique IDs and non-empty remediation for every rule', () => {
    expect(new Set(RULE_IDS).size).toBe(RULE_IDS.length);
    for (const id of RULE_IDS) {
      const rule = RULE_BY_ID[id];
      expect(rule.title.length).toBeGreaterThan(3);
      expect(rule.description.length).toBeGreaterThan(10);
      expect(rule.remediation.length).toBeGreaterThan(10);
    }
    expect(RULES).toHaveLength(RULE_IDS.length);
  });

  it('maps axe impacts to deterministic severities', () => {
    expect(severityForAxeImpact('critical')).toBe('CRITICAL');
    expect(severityForAxeImpact('serious')).toBe('HIGH');
    expect(severityForAxeImpact('moderate')).toBe('MEDIUM');
    expect(severityForAxeImpact('minor')).toBe('LOW');
    expect(severityForAxeImpact(null)).toBe('MEDIUM');
  });

  it('computes a transparent capped score', () => {
    expect(computeHealthScore(1, EMPTY_SEVERITY_COUNTS)).toBe(100);
    expect(
      computeHealthScore(2, {
        CRITICAL: 0,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
        INFO: 10,
      }),
    ).toBe(100);
    expect(
      computeHealthScore(1, {
        CRITICAL: 5,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
        INFO: 0,
      }),
    ).toBe(0);
    expect(SCORING_VERSION).toBe('1.0');
  });
});
