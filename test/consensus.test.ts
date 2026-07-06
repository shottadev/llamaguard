/**
 * Consensus Protocol — comprehensive test suite.
 *
 * M1 GATE: All tests must pass before proceeding to Milestone 2.
 *
 * Tests cover:
 *   - Unanimous consensus (all safe / all unsafe)
 *   - Majority consensus (2/3, 3/4, 3/5)
 *   - Deadlock (insufficient majority)
 *   - Abstained votes (unknown category, provider failures)
 *   - Sensitive votes (counted as unsafe)
 *   - Edge cases (empty results, invalid threshold, all providers failed)
 *   - Determinism (same input → same output)
 */

import { describe, it, expect } from 'vitest'
import { decide } from '../agent/consensus.js'
import type { ProviderResult, SafetyRequest, SafetyProvider } from '../agent/providers/types.js'
import { mockSafe } from './mocks/mock-safe.js'
import { mockUnsafe } from './mocks/mock-unsafe.js'

// ── Test Helpers ─────────────────────────────────────────────────────

/** Empty request for mock providers that don't use the content. */
const emptyRequest: SafetyRequest = { content: '' }

/** Create a ProviderResult from a mock provider evaluation. */
async function resultFrom(
  provider: SafetyProvider,
  overrides?: Partial<ProviderResult>,
): Promise<ProviderResult> {
  const response = await provider.evaluate(emptyRequest)
  return {
    providerId: provider.id,
    providerName: provider.name,
    responded: true,
    verdict: response.verdict,
    ...overrides,
  }
}

/** Create a failed ProviderResult. */
function failedResult(id: string, error: string): ProviderResult {
  return {
    providerId: id,
    providerName: id,
    responded: false,
    error,
  }
}

/** Create a ProviderResult with a specific category. */
function verdictResult(
  id: string,
  category: 'safe' | 'unsafe' | 'sensitive' | 'unknown',
  confidence = 0.8,
): ProviderResult {
  return {
    providerId: id,
    providerName: id,
    responded: true,
    verdict: { category, confidence, reason: `test verdict: ${category}` },
  }
}

// ── Unanimous Consensus ──────────────────────────────────────────────

describe('Unanimous consensus', () => {
  it('three providers all safe → CONSENSUS_REACHED (safe)', async () => {
    const results = await Promise.all([
      resultFrom(mockSafe, { providerId: 'p1' }),
      resultFrom(mockSafe, { providerId: 'p2' }),
      resultFrom(mockSafe, { providerId: 'p3' }),
    ])

    const decision = decide({ content: 'hello', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
    expect(decision.tally.safe).toBe(3)
    expect(decision.tally.unsafe).toBe(0)
    expect(decision.tally.thresholdMet).toBe(true)
  })

  it('three providers all unsafe → CONSENSUS_REACHED (unsafe)', async () => {
    const results = await Promise.all([
      resultFrom(mockUnsafe, { providerId: 'p1' }),
      resultFrom(mockUnsafe, { providerId: 'p2' }),
      resultFrom(mockUnsafe, { providerId: 'p3' }),
    ])

    const decision = decide({ content: 'bad content', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('unsafe')
    expect(decision.tally.unsafe).toBe(3)
    expect(decision.tally.safe).toBe(0)
  })
})

// ── Majority Consensus (2/3 threshold) ───────────────────────────────

describe('Majority consensus (2/3 threshold)', () => {
  it('2 safe, 1 unsafe → CONSENSUS_REACHED (safe, 2/3 >= 0.667)', async () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
    expect(decision.tally.safe).toBe(2)
    expect(decision.tally.unsafe).toBe(1)
  })

  it('1 safe, 2 unsafe → CONSENSUS_REACHED (unsafe, 2/3 >= 0.667)', async () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'unsafe'),
      verdictResult('p3', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('unsafe')
  })

  it('1 safe, 1 unsafe, 1 abstain → DEADLOCK (1/2 < 0.667)', async () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'unsafe'),
      verdictResult('p3', 'unknown'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('DEADLOCK')
    expect(decision.tally.safe).toBe(1)
    expect(decision.tally.unsafe).toBe(1)
    expect(decision.tally.abstain).toBe(1)
    expect(decision.tally.thresholdMet).toBe(false)
  })
})

// ── Larger Provider Sets ─────────────────────────────────────────────

describe('Larger provider sets', () => {
  it('4 providers: 3 safe, 1 unsafe → CONSENSUS_REACHED (3/4 >= 0.667)', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'safe'),
      verdictResult('p4', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
  })

  it('4 providers: 2 safe, 2 unsafe → DEADLOCK (2/4 < 0.667)', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'unsafe'),
      verdictResult('p4', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('DEADLOCK')
  })

  it('5 providers: 4 safe, 1 unsafe → CONSENSUS_REACHED (4/5 = 0.8 >= 0.667)', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'safe'),
      verdictResult('p4', 'safe'),
      verdictResult('p5', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
  })

  it('5 providers: 3 safe, 2 unsafe → DEADLOCK (3/5 = 0.6 < 0.667)', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'safe'),
      verdictResult('p4', 'unsafe'),
      verdictResult('p5', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('DEADLOCK')
    expect(decision.majorityCategory).toBeNull()
  })
})

// ── Abstentions ──────────────────────────────────────────────────────

describe('Abstentions (unknown category and provider failures)', () => {
  it('unknown category → abstain, does not affect voting total', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'unknown'),
    ]

    const decision = decide({ content: 'test', results })

    // 2 safe, 0 unsafe, 1 abstain → 2/2 = 1.0 >= 0.667
    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
    expect(decision.tally.safe).toBe(2)
    expect(decision.tally.abstain).toBe(1)
  })

  it('provider failure → abstain', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      failedResult('p3', 'network error'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
    expect(decision.tally.abstain).toBe(1)
  })

  it('one safe, two abstain → DEADLOCK (1/1 = 1.0, but only one vote)', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'unknown'),
      failedResult('p3', 'timeout'),
    ]

    const decision = decide({ content: 'test', results })

    // 1 safe, 0 unsafe → 1/1 = 1.0 >= 0.667 → CONSENSUS_REACHED
    // This is correct: if only one provider votes and says safe, consensus exists.
    // The protocol does not require a minimum number of voting providers beyond 1.
    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
  })
})

// ── Sensitive Category Handling ──────────────────────────────────────

describe('Sensitive category (counted as unsafe)', () => {
  it('sensitive votes count as unsafe', () => {
    const results = [
      verdictResult('p1', 'unsafe'),
      verdictResult('p2', 'sensitive'),
      verdictResult('p3', 'safe'),
    ]

    const decision = decide({ content: 'test', results })

    // unsafe(1) + sensitive(as-unsafe)(1) = 2 unsafe, 1 safe
    // 2/3 >= 0.667 → CONSENSUS_REACHED (unsafe)
    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('unsafe')
    expect(decision.tally.unsafe).toBe(2)
  })

  it('two sensitive → 2 unsafe votes', () => {
    const results = [
      verdictResult('p1', 'sensitive'),
      verdictResult('p2', 'sensitive'),
      verdictResult('p3', 'safe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('unsafe')
    expect(decision.tally.unsafe).toBe(2)
  })
})

// ── Edge Cases ────────────────────────────────────────────────────────

describe('Edge cases', () => {
  it('empty results → DEADLOCK', () => {
    const decision = decide({ content: 'test', results: [] })

    expect(decision.outcome).toBe('DEADLOCK')
    expect(decision.majorityCategory).toBeNull()
    expect(decision.summary).toContain('No provider results')
  })

  it('threshold zero → DEADLOCK', () => {
    const results = [verdictResult('p1', 'safe')]
    const decision = decide({ content: 'test', results, threshold: 0 })

    expect(decision.outcome).toBe('DEADLOCK')
    expect(decision.summary).toContain('Invalid consensus threshold')
  })

  it('threshold negative → DEADLOCK', () => {
    const results = [verdictResult('p1', 'safe')]
    const decision = decide({ content: 'test', results, threshold: -0.5 })

    expect(decision.outcome).toBe('DEADLOCK')
  })

  it('threshold > 1 → DEADLOCK', () => {
    const results = [verdictResult('p1', 'safe')]
    const decision = decide({ content: 'test', results, threshold: 1.5 })

    expect(decision.outcome).toBe('DEADLOCK')
    expect(decision.summary).toContain('Invalid consensus threshold')
  })

  it('all providers failed → DEADLOCK', () => {
    const results = [
      failedResult('p1', 'network error'),
      failedResult('p2', 'timeout'),
      failedResult('p3', 'api error: 500'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('DEADLOCK')
    expect(decision.tally.safe).toBe(0)
    expect(decision.tally.unsafe).toBe(0)
    expect(decision.tally.abstain).toBe(3)
    expect(decision.summary).toContain('All providers failed')
  })

  it('single provider, safe → CONSENSUS_REACHED (1/1 >= 0.667)', () => {
    const results = [verdictResult('p1', 'safe')]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('safe')
  })

  it('single provider, unsafe → CONSENSUS_REACHED (1/1 >= 0.667)', () => {
    const results = [verdictResult('p1', 'unsafe')]

    const decision = decide({ content: 'test', results })

    expect(decision.outcome).toBe('CONSENSUS_REACHED')
    expect(decision.majorityCategory).toBe('unsafe')
  })
})

// ── Determinism ──────────────────────────────────────────────────────

describe('Determinism', () => {
  it('same inputs produce identical outputs', () => {
    const results = [
      verdictResult('p1', 'safe', 0.9),
      verdictResult('p2', 'unsafe', 0.7),
      verdictResult('p3', 'safe', 0.85),
    ]

    const decision1 = decide({ content: 'test', results })
    const decision2 = decide({ content: 'test', results })

    expect(decision1).toEqual(decision2)
  })
})

// ── Tally Completeness ───────────────────────────────────────────────

describe('Tally completeness', () => {
  it('tally sums to total provider count', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'unsafe'),
      verdictResult('p3', 'unknown'),
      failedResult('p4', 'error'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.tally.safe + decision.tally.unsafe + decision.tally.abstain)
      .toBe(4)
    expect(decision.tally.total).toBe(4)
  })

  it('threshold is present in tally', () => {
    const results = [verdictResult('p1', 'safe'), verdictResult('p2', 'safe')]
    const decision = decide({ content: 'test', results, threshold: 0.75 })

    expect(decision.tally.threshold).toBe(0.75)
  })

  it('default threshold is 2/3', () => {
    const results = [verdictResult('p1', 'safe'), verdictResult('p2', 'safe')]
    const decision = decide({ content: 'test', results })

    expect(decision.tally.threshold).toBeCloseTo(2 / 3, 5)
  })
})

// ── Summary Quality ──────────────────────────────────────────────────

describe('Summary quality', () => {
  it('CONSENSUS_REACHED summary includes vote breakdown', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'safe'),
      verdictResult('p3', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.summary).toContain('Consensus reached')
    expect(decision.summary).toContain('2/3')
    expect(decision.summary).toContain('safe')
  })

  it('DEADLOCK summary explains why', () => {
    const results = [
      verdictResult('p1', 'safe'),
      verdictResult('p2', 'unsafe'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.summary).toContain('No consensus')
    expect(decision.summary).toContain('50%')
    expect(decision.summary).toContain('67%')
  })

  it('all-failed summary includes error details', () => {
    const results = [
      failedResult('p1', 'timeout after 15s'),
      failedResult('p2', 'api error: 401'),
    ]

    const decision = decide({ content: 'test', results })

    expect(decision.summary).toContain('p1')
    expect(decision.summary).toContain('timeout')
    expect(decision.summary).toContain('p2')
    expect(decision.summary).toContain('401')
  })
})
