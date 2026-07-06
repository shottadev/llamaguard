/**
 * Consensus Protocol — pure deterministic consensus engine.
 *
 * This is the intellectual core of LlamaGuard.SOL.
 *
 * Responsibilities:
 *   - Receive ProviderResult[] from the orchestrator
 *   - Classify each verdict into safe / unsafe / abstain votes
 *   - Tally votes against the configured threshold
 *   - Return ConsensusDecision
 *
 * This module:
 *   - Has ZERO dependencies (imports only types)
 *   - Makes NO network calls
 *   - Holds NO state
 *   - Signs NO transactions
 *   - Knows NOTHING about Solana, HTTP, providers, or settlement
 *
 * It is a pure function: given the same inputs, it always produces
 * the same output. This makes it fully testable in isolation.
 */

import type {
  ProviderResult,
  ConsensusDecision,
  ConsensusOutcome,
  ConsensusTally,
  SafetyCategory,
} from './providers/types.js'

// ── Vote Classification ──────────────────────────────────────────────

type VoteClass = 'safe' | 'unsafe' | 'abstain'

interface ClassifiedVote {
  providerId: string
  vote: VoteClass
  category: SafetyCategory
  confidence: number
}

/**
 * Classify a single provider verdict into a vote.
 *
 * Rules (deterministic, no model involved):
 *   safe      → safe
 *   unsafe    → unsafe
 *   sensitive → unsafe (default-safety: err toward caution)
 *   unknown   → abstain
 *   no verdict (provider failed) → abstain
 */
function classifyVote(result: ProviderResult): ClassifiedVote {
  if (!result.responded || !result.verdict) {
    return {
      providerId: result.providerId,
      vote: 'abstain',
      category: 'unknown',
      confidence: 0,
    }
  }

  const { category, confidence } = result.verdict

  let vote: VoteClass
  switch (category) {
    case 'safe':
      vote = 'safe'
      break
    case 'unsafe':
    case 'sensitive':
      vote = 'unsafe'
      break
    case 'unknown':
      vote = 'abstain'
      break
  }

  return { providerId: result.providerId, vote, category, confidence }
}

// ── Input Validation ──────────────────────────────────────────────────

function validate(
  results: ProviderResult[],
  threshold: number,
): string | null {
  if (!Array.isArray(results) || results.length === 0) {
    return 'No provider results received.'
  }
  if (typeof threshold !== 'number' || threshold <= 0 || threshold > 1) {
    return `Invalid consensus threshold: ${threshold}. Must be 0 < threshold <= 1.`
  }
  return null
}

// ── Decision ──────────────────────────────────────────────────────────

export interface ConsensusInput {
  /** The content being evaluated. For trace/debugging only. */
  content: string
  /** Minimum fraction of voting providers that must agree. Default: 2/3. */
  threshold?: number
  /** Results from every provider that returned in time. */
  results: ProviderResult[]
}

/**
 * Determine whether consensus exists among provider evaluations.
 *
 * Algorithm:
 *   1. Validate inputs
 *   2. Classify each provider result into a vote
 *   3. Count safe, unsafe, and abstain votes
 *   4. If no provider cast a usable vote → DEADLOCK
 *   5. Compute majority fraction = max(safe, unsafe) / total voting
 *   6. If majority fraction >= threshold → CONSENSUS_REACHED
 *      (majorityCategory is 'safe' or 'unsafe' accordingly)
 *   7. Otherwise → DEADLOCK
 *
 * This function NEVER throws. Invalid inputs return DEADLOCK with
 * a descriptive summary.
 */
export function decide(input: ConsensusInput): ConsensusDecision {
  const threshold = input.threshold ?? 2 / 3
  const { results } = input

  // Validate
  const validationError = validate(results, threshold)
  if (validationError) {
    return deadlock(validationError, results.length, threshold)
  }

  // Classify every result
  const votes = results.map(classifyVote)

  // Tally
  const safeVotes = votes.filter((v) => v.vote === 'safe').length
  const unsafeVotes = votes.filter((v) => v.vote === 'unsafe').length
  const abstainVotes = votes.filter((v) => v.vote === 'abstain').length
  const totalVoting = safeVotes + unsafeVotes

  // No usable votes
  const total = results.length
  if (totalVoting === 0) {
    const providerErrors = results
      .filter((r) => !r.responded)
      .map((r) => `${r.providerId}: ${r.error ?? 'no response'}`)
      .join('; ')

    const reason = providerErrors
      ? `All providers failed to return usable verdicts: ${providerErrors}`
      : 'No provider returned a usable verdict.'

    return deadlock(reason, total, threshold, safeVotes, unsafeVotes, abstainVotes)
  }

  // Compute majority
  const majorityVotes = Math.max(safeVotes, unsafeVotes)
  const majorityFraction = majorityVotes / totalVoting
  const thresholdMet = majorityFraction >= threshold

  if (!thresholdMet) {
    const reason =
      `No consensus: ${safeVotes} safe, ${unsafeVotes} unsafe ` +
      `(${abstainVotes} abstained). ` +
      `Majority ${(majorityFraction * 100).toFixed(0)}% < required ${(threshold * 100).toFixed(0)}%.`

    return {
      outcome: 'DEADLOCK',
      majorityCategory: null,
      summary: reason,
      tally: buildTally(safeVotes, unsafeVotes, abstainVotes, total, threshold, false),
    }
  }

  // Consensus reached
  const majorityCategory: SafetyCategory = safeVotes > unsafeVotes ? 'safe' : 'unsafe'
  const outcome: ConsensusOutcome = 'CONSENSUS_REACHED'

  const summary =
    `Consensus reached: ${majorityVotes}/${totalVoting} providers ` +
    `(${(majorityFraction * 100).toFixed(0)}%) agree content is ${majorityCategory}. ` +
    `${safeVotes} safe, ${unsafeVotes} unsafe, ${abstainVotes} abstained.`

  return {
    outcome,
    majorityCategory,
    summary,
    tally: buildTally(safeVotes, unsafeVotes, abstainVotes, total, threshold, true),
  }
}

// ── Helpers ───────────────────────────────────────────────────────────

function deadlock(
  reason: string,
  total: number,
  threshold: number,
  safe = 0,
  unsafe = 0,
  abstain = 0,
): ConsensusDecision {
  return {
    outcome: 'DEADLOCK',
    majorityCategory: null,
    summary: reason,
    tally: buildTally(safe, unsafe, abstain, total, threshold, false),
  }
}

function buildTally(
  safe: number,
  unsafe: number,
  abstain: number,
  total: number,
  threshold: number,
  thresholdMet: boolean,
): ConsensusTally {
  return { safe, unsafe, abstain, total, threshold, thresholdMet }
}
