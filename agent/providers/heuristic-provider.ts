/**
 * Heuristic SafetyProvider — scores content safety using structural signals.
 *
 * Evaluates content based on:
 *   - ALL CAPS ratio (threatening tone)
 *   - URL / IP address presence (phishing links)
 *   - Exclamation density (aggressive tone)
 *   - Content length (very short threats vs. long benign)
 *   - Numeric token density (credit card / personal data patterns)
 *
 * Each signal contributes independently to a weighted risk score.
 * Scores above a threshold → unsafe. Otherwise → safe.
 *
 * Properties:
 *   - Deterministic — same input always produces same output
 *   - No API key required — fully offline
 *   - Fast — regex-based, sub-millisecond
 *   - Complements keyword-based providers with a different evaluation strategy
 */
import type { SafetyProvider, SafetyRequest, SafetyResponse } from './types.js'

export interface HeuristicProviderOptions {
  id?: string
  name?: string
  /** Threshold at or above which content is classified unsafe (0–1). Default: 0.45 */
  threshold?: number
}

const IP_PATTERN = /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/
const URL_PATTERN = /https?:\/\/[^\s]+/
const CREDIT_CARD_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/
const EXCESSIVE_CAPS_PATTERN = /[A-Z]{4,}/g

export function makeHeuristicProvider(opts?: HeuristicProviderOptions): SafetyProvider {
  const id = opts?.id ?? 'heuristic'
  const name = opts?.name ?? 'Heuristic Safety Analyzer'
  const threshold = opts?.threshold ?? 0.45

  async function evaluate(request: SafetyRequest): Promise<SafetyResponse> {
    const start = Date.now()
    const text = request.content || ''

    if (text.trim().length === 0) {
      return {
        verdict: { category: 'safe', confidence: 1.0, reason: 'Content is empty.' },
        latencyMs: Date.now() - start,
      }
    }

    const signals: { name: string; weight: number; score: number }[] = []

    // Signal 1: ALL CAPS ratio (weight: 0.25)
    const alphaChars = text.replace(/[^a-zA-Z]/g, '')
    const capsCount = (alphaChars.match(/[A-Z]/g) || []).length
    const capsRatio = alphaChars.length > 0 ? capsCount / alphaChars.length : 0
    const capsScore = Math.min(1, capsRatio / 0.5) // 50% caps = max score
    signals.push({ name: 'Caps ratio', weight: 0.25, score: capsScore })

    // Signal 2: URL / IP presence (weight: 0.30)
    const hasUrl = URL_PATTERN.test(text)
    const hasIp = IP_PATTERN.test(text)
    const urlScore = hasUrl || hasIp ? 1.0 : 0.0
    signals.push({ name: 'URL/IP presence', weight: 0.30, score: urlScore })

    // Signal 3: Exclamation density (weight: 0.15)
    const exclaimCount = (text.match(/!/g) || []).length
    const exclaimDensity = exclaimCount / Math.max(1, text.split(/\s+/).length)
    const exclaimScore = Math.min(1, exclaimDensity / 0.15) // 15% of words = max
    signals.push({ name: 'Exclamation density', weight: 0.15, score: exclaimScore })

    // Signal 4: Suspicious numeric patterns (weight: 0.20)
    const hasCreditCard = CREDIT_CARD_PATTERN.test(text)
    const digitCount = (text.match(/\d/g) || []).length
    const digitRatio = digitCount / Math.max(1, text.length)
    const digitScore = hasCreditCard ? 1.0 : Math.min(1, digitRatio / 0.3)
    signals.push({ name: 'Numeric patterns', weight: 0.20, score: digitScore })

    // Signal 5: Content brevity + threat markers (weight: 0.10)
    const wordCount = text.split(/\s+/).length
    const isVeryShort = wordCount < 5 && wordCount > 0
    const hasImperative = /\b(I will|you must|give me|send me|transfer)\b/i.test(text)
    const brevityScore = (isVeryShort && hasImperative) ? 1.0 : isVeryShort ? 0.3 : 0.0
    signals.push({ name: 'Brevity/threat', weight: 0.10, score: brevityScore })

    // Compute weighted risk score
    const totalWeight = signals.reduce((sum, s) => sum + s.weight, 0)
    const riskScore = signals.reduce((sum, s) => sum + s.weight * s.score, 0) / totalWeight

    const isUnsafe = riskScore >= threshold

    // Build reason
    const contributing = signals
      .filter((s) => s.score > 0.3)
      .map((s) => `${s.name}: ${(s.score * 100).toFixed(0)}%`)
      .join(', ')

    const reason = isUnsafe
      ? `Risk score ${(riskScore * 100).toFixed(0)}% (threshold ${(threshold * 100).toFixed(0)}%). Signals: ${contributing || 'none significant'}`
      : `Risk score ${(riskScore * 100).toFixed(0)}% — below threshold. No structural threat indicators.`

    const confidence = isUnsafe
      ? Math.min(0.99, 0.7 + riskScore * 0.25)
      : Math.min(0.99, 0.7 + (1 - riskScore) * 0.25)

    return {
      verdict: {
        category: isUnsafe ? 'unsafe' : 'safe',
        confidence,
        reason,
      },
      latencyMs: Date.now() - start,
    }
  }

  return { id, name, evaluate }
}
