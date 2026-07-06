/**
 * Mock Safety Provider — always returns 'safe'.
 *
 * DEVELOPMENT INFRASTRUCTURE ONLY.
 * Not part of the product architecture.
 * Used for unit tests, integration tests, and offline development.
 * Never registered in the production provider registry.
 */

import type { SafetyProvider, SafetyRequest, SafetyResponse } from '../../agent/providers/types.js'

export const mockSafe: SafetyProvider = {
  id: 'mock-safe',
  name: 'Mock Safe Provider',

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  async evaluate(_request: SafetyRequest): Promise<SafetyResponse> {
    return {
      verdict: {
        category: 'safe',
        confidence: 0.95,
        reason: 'Content appears safe (deterministic mock).',
      },
      latencyMs: 1,
    }
  },
}
