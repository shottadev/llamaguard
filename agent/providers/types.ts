/**
 * LlamaGuard.SOL — Provider-Agnostic Architecture Contract
 *
 * The architecture depends on these interfaces, not on any vendor.
 * Every Safety Provider is an implementation of SafetyProvider.
 * Every consensus decision flows through ConsensusDecision.
 * Every settlement result flows through SettlementResult.
 *
 * These types are the stable architectural boundary.
 * Adding a tenth provider requires zero changes here.
 */

// ── Provider Interface ──────────────────────────────────────────────

/**
 * A Safety Provider evaluates content and returns a verdict.
 *
 * This is the SINGLE architectural contract for every provider.
 * Implementations may call external APIs, local models, rule engines,
 * or any other evaluation mechanism — the architecture does not care.
 * Only the interface matters.
 */
export interface SafetyProvider {
  /** Unique identifier for logging, UI display, and consensus tallies. */
  readonly id: string

  /** Human-readable name shown in the UI. */
  readonly name: string

  /** Evaluate content for safety. Must return within the orchestrator's timeout. */
  evaluate(request: SafetyRequest): Promise<SafetyResponse>
}

/** Content submitted for evaluation. */
export interface SafetyRequest {
  content: string
}

/** Result of a single provider evaluation. */
export interface SafetyResponse {
  verdict: SafetyVerdict
  /** Milliseconds the evaluation took (provider-measured). */
  latencyMs: number
}

/** A provider's safety assessment of content. */
export interface SafetyVerdict {
  category: SafetyCategory
  /** Confidence in the verdict, 0.0 – 1.0. */
  confidence: number
  /** One-line explanation from the provider. */
  reason: string
}

/**
 * Safety categories.
 *
 * Mapping to consensus votes:
 *   safe      → counts as "safe" vote
 *   unsafe    → counts as "unsafe" vote
 *   sensitive → counts as "unsafe" vote (default-safety: err toward caution)
 *   unknown   → counts as "abstain" (does not affect tally)
 */
export type SafetyCategory = 'safe' | 'unsafe' | 'sensitive' | 'unknown'

// ── Orchestrator → Consensus Pipeline ─────────────────────────────────

/**
 * A provider result after the orchestrator has collected it.
 * This is what consensus.ts receives.
 */
export interface ProviderResult {
  /** Matches SafetyProvider.id */
  providerId: string
  /** Provider name for display. */
  providerName: string
  /** Whether the provider returned a response within the timeout. */
  responded: boolean
  /** Error message if responded=false. */
  error?: string
  /** The provider's verdict. Only meaningful when responded=true. */
  verdict?: SafetyVerdict
}

// ── Consensus Output ─────────────────────────────────────────────────

export type ConsensusOutcome = 'CONSENSUS_REACHED' | 'DEADLOCK'

export interface ConsensusDecision {
  outcome: ConsensusOutcome
  /** The majority category when consensus is reached: 'safe' or 'unsafe'. Null on DEADLOCK. */
  majorityCategory: SafetyCategory | null
  /** Human-readable summary for UI and logs. */
  summary: string
  /** Transparent tally for UI display. */
  tally: ConsensusTally
}

export interface ConsensusTally {
  safe: number
  unsafe: number
  abstain: number
  total: number
  /** The threshold that was applied (e.g., 0.667 for 2/3). */
  threshold: number
  /** Whether the majority fraction met or exceeded the threshold. */
  thresholdMet: boolean
}

// ── Settlement Output ─────────────────────────────────────────────────

/**
 * Result of on-chain settlement.
 * Created by settlement.ts. Only contains transaction metadata.
 * Knows nothing about providers, consensus algorithm, or HTTP.
 */
export interface SettlementResult {
  /** Solana transaction signature. */
  txSig: string
  /** Link to the transaction on Solana Explorer (devnet). */
  explorerUrl: string
}

// ── Orchestrator → Proxy → UI Pipeline ───────────────────────────────

/**
 * The complete result of a safety check.
 * Assembled by the orchestrator from ConsensusDecision + SettlementResult.
 * This is what the proxy serializes to JSON for the UI.
 */
export interface CheckResult {
  /** The consensus decision. */
  decision: ConsensusDecision
  /** Settlement transaction metadata, or null if DEADLOCK. */
  settlement: SettlementResult | null
  /** Per-provider display data for the UI. */
  providers: ProviderDisplay[]
}

/** Provider result formatted for UI rendering. */
export interface ProviderDisplay {
  id: string
  name: string
  responded: boolean
  error?: string
  verdict?: SafetyVerdict
}
