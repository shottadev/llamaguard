/**
 * Orchestrator — coordinates the safety check pipeline.
 *
 * Responsibilities:
 *   - Receive content and a set of SafetyProviders
 *   - Evaluate all providers in parallel
 *   - Collect results (with timeout per provider)
 *   - Pass results to consensus.decide()
 *   - Assemble the CheckResult for the proxy
 *
 * This module is COORDINATION ONLY:
 *   - It does NOT evaluate content itself
 *   - It does NOT implement consensus logic
 *   - It does NOT implement settlement logic
 *   - It does NOT handle HTTP
 *
 * Architecture:
 *   Content in, Provider[] in → ProviderResult[] → ConsensusDecision → CheckResult out
 *
 * Settlement is injected by the caller (proxy.ts provides the settlement function).
 * When no settlement function is provided, settlement is null in the result.
 */
import { decide, type ConsensusInput } from './consensus.js'
import type {
  SafetyProvider,
  SafetyRequest,
  ProviderResult,
  ProviderDisplay,
  CheckResult,
  SettlementResult,
} from './providers/types.js'

const DEFAULT_TIMEOUT_MS = 10_000

/**
 * Evaluate a single provider with a timeout.
 *
 * If the provider returns within the timeout, wrap its response.
 * If it times out or throws, return a failed ProviderResult.
 */
async function evaluateOne(
  provider: SafetyProvider,
  request: SafetyRequest,
  timeoutMs: number,
): Promise<ProviderResult> {
  try {
    const response = await withTimeout(
      provider.evaluate(request),
      timeoutMs,
    )

    return {
      providerId: provider.id,
      providerName: provider.name,
      responded: true,
      verdict: response.verdict,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return {
      providerId: provider.id,
      providerName: provider.name,
      responded: false,
      error: message,
    }
  }
}

/**
 * Run a promise with a timeout. Rejects with a descriptive error on timeout.
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Provider timed out after ${ms}ms`)),
      ms,
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

// ── Public API ────────────────────────────────────────────────────────

export interface CheckOptions {
  /**
   * Maximum time (ms) each provider gets to respond.
   * Default: 10_000 (10 seconds).
   */
  providerTimeoutMs?: number

  /**
   * Optional settlement function injected by the proxy.
   * Called when consensus is reached.
   * Signature: (decision: ConsensusDecision) => Promise<SettlementResult | null>
   *
   * When omitted, settlement is null in the result.
   */
  settle?: (decision: import('./providers/types.js').ConsensusDecision) => Promise<SettlementResult | null>
}

/**
 * Run a complete safety check against the given providers.
 *
 * Pipeline:
 *   1. Evaluate all providers in parallel
 *   2. Classify results and run consensus
 *   3. (If consensus reached and settlement configured) execute settlement
 *   4. Return CheckResult
 *
 * @param content — The content to evaluate
 * @param providers — The SafetyProviders to query
 * @param opts — Optional configuration (timeout, settlement)
 */
export async function check(
  content: string,
  providers: SafetyProvider[],
  opts?: CheckOptions,
): Promise<CheckResult> {
  const timeoutMs = opts?.providerTimeoutMs ?? DEFAULT_TIMEOUT_MS
  const request: SafetyRequest = { content }

  // ── Step 1: Evaluate all providers in parallel ──────────────────
  const results = await Promise.all(
    providers.map((p) => evaluateOne(p, request, timeoutMs)),
  )

  // ── Step 2: Run consensus ───────────────────────────────────────
  const consensusInput: ConsensusInput = { content, results }
  const decision = decide(consensusInput)

  // ── Step 3: Build provider displays ─────────────────────────────
  const providerDisplays: ProviderDisplay[] = results.map((r) => ({
    id: r.providerId,
    name: r.providerName,
    responded: r.responded,
    error: r.error,
    verdict: r.verdict,
  }))

  // ── Step 4: Settlement (if configured and consensus reached) ────
  let settlement: SettlementResult | null = null
  if (opts?.settle && decision.outcome === 'CONSENSUS_REACHED') {
    try {
      settlement = await opts.settle(decision)
    } catch (err) {
      // Settlement failure does not invalidate the consensus decision.
      // The safety verdict stands; settlement is best-effort.
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`[llamaguard] settlement failed: ${msg}`)
      settlement = null
    }
  }

  // ── Step 5: Assemble result ─────────────────────────────────────
  return {
    decision,
    settlement,
    providers: providerDisplays,
  }
}
