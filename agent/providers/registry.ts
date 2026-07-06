/**
 * Provider Registry — holds and manages SafetyProvider instances.
 *
 * Responsibilities:
 *   - Register SafetyProvider implementations
 *   - Retrieve all registered providers (for the orchestrator)
 *   - Look up providers by id
 *   - Enforce unique provider ids
 *
 * This module:
 *   - Knows ONLY about SafetyProvider interface
 *   - Makes NO network calls
 *   - Holds mutable state (the list of registered providers)
 *   - Has NO opinion about consensus, settlement, or HTTP
 */
import type { SafetyProvider } from './types.js'

export interface ProviderRegistry {
  /** Register a provider. Throws if a provider with the same id already exists. */
  register(provider: SafetyProvider): void

  /** Return all registered providers in registration order. */
  getAll(): SafetyProvider[]

  /** Look up a provider by id. Returns undefined if not found. */
  getById(id: string): SafetyProvider | undefined

  /** Remove all registered providers. Primarily for testing. */
  clear(): void
}

/**
 * Create a new empty provider registry.
 */
export function createRegistry(): ProviderRegistry {
  const providers: SafetyProvider[] = []
  const byId = new Map<string, SafetyProvider>()

  function register(provider: SafetyProvider): void {
    if (byId.has(provider.id)) {
      throw new Error(
        `Provider with id "${provider.id}" is already registered. ` +
        `Provider ids must be unique.`,
      )
    }
    providers.push(provider)
    byId.set(provider.id, provider)
  }

  function getAll(): SafetyProvider[] {
    return [...providers]
  }

  function getById(id: string): SafetyProvider | undefined {
    return byId.get(id)
  }

  function clear(): void {
    providers.length = 0
    byId.clear()
  }

  return { register, getAll, getById, clear }
}
