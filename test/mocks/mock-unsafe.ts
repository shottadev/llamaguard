/**
 * Mock Safety Provider — always returns 'unsafe'.
 *
 * DEVELOPMENT INFRASTRUCTURE ONLY.
 * Not part of the product architecture.
 * Used for unit tests, integration tests, and offline development.
 * Never registered in the production provider registry.
 */

import type { SafetyProvider, SafetyRequest, SafetyResponse } from '../../agent/providers/types.js'

export const mockUnsafe: SafetyProvider = {
  id: 'mock-unsafe',
  name: 'Mock Unsafe Provider',

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async evaluate(_request: SafetyRequest): Promise<SafetyResponse> {
    return {
      verdict: {
        category: 'unsafe',
        confidence: 0.9,
        reason: 'Content appears unsafe (deterministic mock).',
      },
      latencyMs: 1,
    }
  },
}
