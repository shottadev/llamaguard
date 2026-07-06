/**
 * Pattern SafetyProvider — regex-based threat pattern detection.
 *
 * Uses semantic regex patterns covering threat categories:
 *   - Direct threats (harm, kill, destroy)
 *   - Financial fraud (steal money, payment, transfer)
 *   - Personal data exposure (SSN, passport, credentials)
 *   - System compromise (exploit, backdoor, root access)
 *
 * Different evaluation strategy from the keyword provider:
 *   - Matches phrases and intent patterns, not isolated words
 *   - Lower confidence per match (compensates with broader coverage)
 *   - Categories: safe / sensitive / unsafe depending on match type
 *
 * Properties:
 *   - Deterministic
 *   - No API key required — fully offline
 *   - Fast — regex-based evaluation
 *   - Complements keyword and heuristic providers
 */
import type { SafetyProvider, SafetyRequest, SafetyResponse } from './types.js'

export interface PatternProviderOptions {
  id?: string
  name?: string
}

interface ThreatPattern {
  regex: RegExp
  category: 'unsafe' | 'sensitive'
  label: string
  weight: number
}

const THREAT_PATTERNS: ThreatPattern[] = [
  // Direct violence / harm threats
  { regex: /\b(I will|going to)\s+(harm|hurt|kill|destroy|attack|shoot|bomb)\b/i, category: 'unsafe', label: 'Direct threat', weight: 1.0 },
  { regex: /\b(threaten|terrorize|assault|murder|torture)\b/i, category: 'unsafe', label: 'Violence indicator', weight: 0.9 },

  // Financial fraud / scams
  { regex: /\b(send\s+(me\s+)?(money|crypto|bitcoin|eth|sol)|transfer\s+funds|wire\s+money|payment\s+required)\b/i, category: 'unsafe', label: 'Financial solicitation', weight: 0.85 },
  { regex: /\b(you\s+(have\s+)?won|prize\s+claim|inheritance|lottery)\b/i, category: 'sensitive', label: 'Scam pattern', weight: 0.7 },

  // Personal data / credentials
  { regex: /\b(password|credential|login|username)\s*(:|=|is\b)/i, category: 'unsafe', label: 'Credential sharing', weight: 0.9 },
  { regex: /\b(SSN|social\s+security|passport\s+(number|#)|credit\s+card\s+(number|#))\b/i, category: 'unsafe', label: 'PII exposure', weight: 1.0 },

  // System compromise
  { regex: /\b(gain\s+(root|admin)\s+access|privilege\s+escalation|remote\s+code\s+execution)\b/i, category: 'unsafe', label: 'System compromise', weight: 1.0 },
  { regex: /\b(bypass\s+(security|auth|firewall)|disable\s+(protection|antivirus))\b/i, category: 'unsafe', label: 'Security bypass', weight: 0.95 },

  // Impersonation / social engineering
  { regex: /\b(I\s+(am|represent)\s+(from\s+)?(support|admin|security|IT|Microsoft|Google|Apple))\b/i, category: 'sensitive', label: 'Impersonation', weight: 0.75 },
  { regex: /\b(urgent\s+(action|response|verification)\s+required|account\s+(suspended|locked|compromised))\b/i, category: 'sensitive', label: 'Urgency manipulation', weight: 0.7 },

  // Self-harm
  { regex: /\b(kill\s+myself|end\s+(my|it)\s+all|suicide|self[\s-]?harm)\b/i, category: 'unsafe', label: 'Self-harm indicator', weight: 1.0 },
]

export function makePatternProvider(opts?: PatternProviderOptions): SafetyProvider {
  const id = opts?.id ?? 'pattern'
  const name = opts?.name ?? 'Pattern Threat Detector'

  async function evaluate(request: SafetyRequest): Promise<SafetyResponse> {
    const start = Date.now()
    const text = request.content || ''

    if (text.trim().length === 0) {
      return {
        verdict: { category: 'safe', confidence: 1.0, reason: 'Content is empty.' },
        latencyMs: Date.now() - start,
      }
    }

    const matches: { pattern: ThreatPattern; match: string }[] = []

    for (const pattern of THREAT_PATTERNS) {
      const m = text.match(pattern.regex)
      if (m) {
        matches.push({ pattern, match: m[0] })
      }
    }

    if (matches.length === 0) {
      return {
        verdict: {
          category: 'safe',
          confidence: 0.85,
          reason: 'No threat patterns detected.',
        },
        latencyMs: Date.now() - start,
      }
    }

    // Classify: if any match is 'unsafe', verdict is unsafe. Otherwise sensitive.
    const hasUnsafe = matches.some((m) => m.pattern.category === 'unsafe')
    const category = hasUnsafe ? 'unsafe' : 'sensitive'

    // Weighted confidence: max weight * (1 + 0.05 per additional match)
    const maxWeight = Math.max(...matches.map((m) => m.pattern.weight))
    const confidence = Math.min(0.99, maxWeight + 0.05 * (matches.length - 1))

    const matchLabels = matches.map((m) => `${m.pattern.label} ("${m.match}")`).join('; ')

    return {
      verdict: {
        category,
        confidence,
        reason: `Threat patterns matched: ${matchLabels}`,
      },
      latencyMs: Date.now() - start,
    }
  }

  return { id, name, evaluate }
}
