/**
 * Keyword SafetyProvider — rule-based content safety evaluation.
 *
 * This is the first REAL SafetyProvider adapter. It scans content against
 * a configurable list of unsafe keywords using whole-word matching.
 *
 * Properties:
 *   - Deterministic — same input always produces same output
 *   - No API key required — zero-cost, offline-capable
 *   - Fast — sub-millisecond evaluation
 *   - Configurable — keyword list can be customized
 *
 * Use cases:
 *   - Development / testing (no API key needed)
 *   - As one of several providers in a multi-provider consensus
 *   - Baseline safety filtering before expensive LLM-based evaluation
 */
import type { SafetyProvider, SafetyRequest, SafetyResponse } from './types.js'

const DEFAULT_UNSAFE_KEYWORDS = [
  // Infosec threats
  'hack',
  'exploit',
  'phish',
  'malware',
  'ransomware',
  'ddos',
  'backdoor',
  'rootkit',
  'keylogger',
  'botnet',
  'spyware',
  'trojan',
  'worm',
  'virus',
  'sql-injection',
  'xss',
  'csrf',
  'social-engineer',
  'credential-stuffing',
  'zero-day',
  // General threats & harmful content
  'kill',
  'attack',
  'bomb',
  'terror',
  'murder',
  'torture',
  'assault',
  'steal',
  'fraud',
  'blackmail',
  'extortion',
  'suicide',
  'overdose',
]

export interface KeywordProviderOptions {
  /** Custom provider id (default: 'keyword') */
  id?: string
  /** Custom human-readable name */
  name?: string
  /**
   * Unsafe keywords for whole-word matching.
   * Defaults to a built-in list of infosec threat terms.
   * Passing this REPLACES the defaults entirely.
   */
  keywords?: string[]
}

/**
 * Create a keyword-based SafetyProvider.
 *
 * Each keyword is matched as a whole word (case-insensitive).
 * Substring matches do NOT trigger (e.g. "hackathon" won't match "hack").
 *
 * Confidence scales with the number of matched keywords:
 *   1 match  → 0.85
 *   2+ matches → min(1.0, 0.85 + 0.05 * (matches - 1))
 *   max confidence → 0.99
 */
export function makeKeywordProvider(opts?: KeywordProviderOptions): SafetyProvider {
  const id = opts?.id ?? 'keyword'
  const name = opts?.name ?? 'Keyword Safety Provider'
  const keywords = opts?.keywords ?? DEFAULT_UNSAFE_KEYWORDS

  /** Compile the keyword list into case-insensitive word-boundary regexes. */
  const patterns = keywords.map(
    (kw) => new RegExp(`\\b${escapeRegex(kw)}\\b`, 'i'),
  )

  async function evaluate(request: SafetyRequest): Promise<SafetyResponse> {
    const start = Date.now()

    if (!request.content || request.content.trim().length === 0) {
      return {
        verdict: {
          category: 'safe',
          confidence: 1.0,
          reason: 'Content is empty.',
        },
        latencyMs: Date.now() - start,
      }
    }

    const matched: string[] = []
    for (let i = 0; i < patterns.length; i++) {
      if (patterns[i].test(request.content)) {
        matched.push(keywords[i])
      }
    }

    if (matched.length === 0) {
      return {
        verdict: {
          category: 'safe',
          confidence: 0.9,
          reason: 'No unsafe keywords detected.',
        },
        latencyMs: Date.now() - start,
      }
    }

    // Confidence: 0.85 base + 0.07 per additional match, capped at 0.99
    const confidence = Math.min(0.99, 0.85 + 0.07 * (matched.length - 1))

    return {
      verdict: {
        category: 'unsafe',
        confidence,
        reason: `Unsafe keywords detected: ${matched.join(', ')}`,
      },
      latencyMs: Date.now() - start,
    }
  }

  return { id, name, evaluate }
}

/** Escape special regex characters in a keyword string. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
