/**
 * Provider Registry — test suite.
 *
 * Tests cover:
 *   - Register a single provider
 *   - Register multiple providers
 *   - getAll() returns all registered providers in registration order
 *   - getById() lookup
 *   - Duplicate id rejection
 *   - Empty registry state
 *   - clear() resets state
 *   - Provider interchangeability (the registry holds SafetyProvider, not implementations)
 */
import { describe, it, expect, beforeEach } from 'vitest'
import {
  createRegistry,
  type ProviderRegistry,
} from '../agent/providers/registry.js'
import { mockSafe } from './mocks/mock-safe.js'
import { mockUnsafe } from './mocks/mock-unsafe.js'
import type { SafetyProvider } from '../agent/providers/types.js'
import { makeKeywordProvider } from '../agent/providers/keyword-provider.js'

// ── Test Setup ────────────────────────────────────────────────────────

let registry: ProviderRegistry

beforeEach(() => {
  registry = createRegistry()
})

// ── Registration ──────────────────────────────────────────────────────

describe('Provider registration', () => {
  it('registers a single provider', () => {
    registry.register(mockSafe)
    const all = registry.getAll()
    expect(all).toHaveLength(1)
    expect(all[0].id).toBe('mock-safe')
  })

  it('registers multiple providers', () => {
    registry.register(mockSafe)
    registry.register(mockUnsafe)
    const all = registry.getAll()
    expect(all).toHaveLength(2)
    expect(all.map((p) => p.id)).toEqual(['mock-safe', 'mock-unsafe'])
  })

  it('maintains registration order', () => {
    registry.register(mockUnsafe)
    registry.register(mockSafe)
    const all = registry.getAll()
    expect(all[0].id).toBe('mock-unsafe')
    expect(all[1].id).toBe('mock-safe')
  })

  it('rejects duplicate provider id', () => {
    registry.register(mockSafe)
    expect(() => registry.register(mockSafe)).toThrow(/already registered/i)
  })
})

// ── Lookup ────────────────────────────────────────────────────────────

describe('Provider lookup', () => {
  it('getById returns registered provider', () => {
    registry.register(mockSafe)
    const found = registry.getById('mock-safe')
    expect(found).toBeDefined()
    expect(found!.id).toBe('mock-safe')
  })

  it('getById returns undefined for unknown id', () => {
    const found = registry.getById('nonexistent')
    expect(found).toBeUndefined()
  })
})

// ── Empty state ───────────────────────────────────────────────────────

describe('Empty registry', () => {
  it('getAll returns empty array when nothing registered', () => {
    expect(registry.getAll()).toEqual([])
  })

  it('clear() resets to empty', () => {
    registry.register(mockSafe)
    registry.register(mockUnsafe)
    expect(registry.getAll()).toHaveLength(2)

    registry.clear()
    expect(registry.getAll()).toEqual([])
  })
})

// ── Provider interchangeability ───────────────────────────────────────

describe('Provider interchangeability', () => {
  it('accepts any SafetyProvider implementation', async () => {
    const keyword = makeKeywordProvider({ id: 'kw1' })

    // All three are different implementations of SafetyProvider
    registry.register(mockSafe)      // test mock
    registry.register(makeKeywordProvider({ id: 'kw2' })) // keyword rule engine
    registry.register(keyword)      // another keyword instance

    const all = registry.getAll()
    expect(all).toHaveLength(3)

    // All should be callable
    for (const provider of all) {
      const response = await provider.evaluate({ content: 'test' })
      expect(response.verdict).toBeDefined()
    }
  })
})
