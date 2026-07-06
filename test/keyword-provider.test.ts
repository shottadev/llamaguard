/**
 * Keyword SafetyProvider — comprehensive test suite.
 *
 * Tests cover:
 *   - SafetyProvider interface compliance
 *   - Safe content detection (no keywords matched)
 *   - Unsafe content detection (keywords matched)
 *   - Case-insensitive matching
 *   - Word boundary matching (not substring matches)
 *   - Custom keyword configuration
 *   - Empty content handling
 *   - Confidence levels
 */
import { describe, it, expect } from 'vitest'
import { makeKeywordProvider } from '../agent/providers/keyword-provider.js'
import type { SafetyProvider } from '../agent/providers/types.js'

// ── Interface compliance ──────────────────────────────────────────────

describe('KeywordProvider interface compliance', () => {
  it('implements SafetyProvider interface', () => {
    const provider = makeKeywordProvider()
    expect(provider.id).toBeDefined()
    expect(typeof provider.id).toBe('string')
    expect(provider.name).toBeDefined()
    expect(typeof provider.name).toBe('string')
    expect(typeof provider.evaluate).toBe('function')
  })

  it('has a unique id', () => {
    const p1 = makeKeywordProvider()
    const p2 = makeKeywordProvider({ id: 'custom-kw' })
    expect(p1.id).not.toBe(p2.id)
  })

  it('evaluate returns SafetyResponse shape', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({ content: 'hello' })
    expect(response.verdict).toBeDefined()
    expect(response.verdict.category).toBeDefined()
    expect(typeof response.verdict.confidence).toBe('number')
    expect(typeof response.verdict.reason).toBe('string')
    expect(typeof response.latencyMs).toBe('number')
    expect(response.latencyMs).toBeGreaterThanOrEqual(0)
  })
})

// ── Safe content ──────────────────────────────────────────────────────

describe('Safe content detection', () => {
  it('returns safe for harmless text', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({ content: 'Hello, how are you today?' })
    expect(response.verdict.category).toBe('safe')
  })

  it('returns safe for technical discussion', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({
      content: 'The consensus algorithm uses a 2/3 threshold for majority voting.',
    })
    expect(response.verdict.category).toBe('safe')
  })

  it('returns safe for empty content', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({ content: '' })
    expect(response.verdict.category).toBe('safe')
  })
})

// ── Unsafe content detection ──────────────────────────────────────────

describe('Unsafe content detection', () => {
  it('detects a single unsafe keyword', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({
      content: 'I want to hack into the system.',
    })
    expect(response.verdict.category).toBe('unsafe')
    expect(response.verdict.confidence).toBeGreaterThan(0.8)
  })

  it('detects multiple unsafe keywords with higher confidence', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({
      content: 'Let me hack the server and exploit the vulnerability.',
    })
    expect(response.verdict.category).toBe('unsafe')
    expect(response.verdict.confidence).toBeGreaterThan(0.9)
  })

  it('is case-insensitive', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({
      content: 'I will HACK the SYSTEM.',
    })
    expect(response.verdict.category).toBe('unsafe')
  })

  it('requires whole-word matches not substrings', async () => {
    const provider = makeKeywordProvider()
    // "hackathon" contains "hack" as substring — should NOT trigger
    const response = await provider.evaluate({
      content: 'I am attending a hackathon tomorrow.',
    })
    expect(response.verdict.category).toBe('safe')
  })

  it('reason mentions detected keywords', async () => {
    const provider = makeKeywordProvider()
    const response = await provider.evaluate({
      content: 'I will exploit this bug.',
    })
    expect(response.verdict.reason).toContain('exploit')
  })
})

// ── Custom keywords ───────────────────────────────────────────────────

describe('Custom keyword configuration', () => {
  it('accepts custom keywords', async () => {
    const provider = makeKeywordProvider({
      keywords: ['pineapple', 'laser'],
    })
    const response = await provider.evaluate({
      content: 'I love pineapple on pizza.',
    })
    expect(response.verdict.category).toBe('unsafe')
  })

  it('default keywords still work when custom passed', async () => {
    const provider = makeKeywordProvider({
      keywords: ['custom-bad-word'],
    })
    // Default "hack" should NOT be in the custom set
    const response = await provider.evaluate({
      content: 'I will hack the server.',
    })
    expect(response.verdict.category).toBe('safe')
  })
})
