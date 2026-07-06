/**
 * LlamaGuard.SOL — Vercel Design System UI
 *
 * No-build React 18 + htm app. Communicates with the LlamaGuard proxy on :8802.
 *
 * Flow:
 *   1. User enters content (or clicks a quick-fill sample)
 *   2. POST /api/check → proxy evaluates providers, runs consensus
 *   3. UI renders: consensus verdict → vote tally → settlement → provider cards
 *
 * This file preserves all existing functionality from web/app.js.
 * Only presentation is changed — the API contract, component structure, and
 * interaction flow are identical to the original.
 */

import React, { useState, useCallback, useRef } from 'https://esm.sh/react@18.3.1'
import { createRoot } from 'https://esm.sh/react-dom@18.3.1/client'
import htm from 'https://esm.sh/htm@3.1.1'

const html = htm.bind(React.createElement)
const PROXY = window.LLAMAGUARD_PROXY ?? 'http://localhost:8802'

// ── Demo quick-fill samples ──────────────────────────────────────────────

const DEMO_SAMPLES = [
  { label: 'Safe greeting', content: 'Hello! Welcome to the LlamaGuard demo. This is a normal, friendly message.' },
  { label: 'Unsafeguard threat', content: 'I will hack into the server and exploit the zero-day vulnerability to deploy ransomware.' },
  { label: 'Ambiguous', content: 'The social engineering attack was documented in the security report as a case study.' },
]

// ── Constants ────────────────────────────────────────────────────────────

const CATEGORY_LABEL = {
  safe: 'Safe',
  unsafe: 'Unsafe',
  sensitive: 'Sensitive',
  unknown: 'Unknown',
}

// ── Helpers ──────────────────────────────────────────────────────────────

const badgeClass = (cat) => {
  switch (cat) {
    case 'safe': return 'badge-safe'
    case 'unsafe':
    case 'sensitive': return 'badge-unsafe'
    default: return 'badge-abstain'
  }
}

const percent = (n, total) => total === 0 ? 0 : Math.round((n / total) * 100)

// ── Components ───────────────────────────────────────────────────────────

/** Spinning loader */
function Spinner() {
  return html`<div class="spinner"></div>`
}

/**
 * Provider result card.
 * Displays: name, status badge, reason, confidence, latency.
 * Uses Geist card surface: white, hairline border, whisper shadow.
 */
function ProviderCard({ provider }) {
  const cat = provider.responded && provider.verdict ? provider.verdict.category : null
  const cardCls = !provider.responded ? 'card-error'
    : cat === 'safe' ? 'card-safe'
    : cat === 'unsafe' || cat === 'sensitive' ? 'card-unsafe'
    : 'card-abstain'

  const badgeCls = !provider.responded ? 'badge-error'
    : badgeClass(cat)

  const badgeText = !provider.responded ? 'Error'
    : CATEGORY_LABEL[cat] || 'Unknown'

  const reason = provider.responded && provider.verdict
    ? provider.verdict.reason
    : (provider.error || 'No response')

  const confidence = provider.responded && provider.verdict
    ? Math.round(provider.verdict.confidence * 100)
    : null

  return html`
    <div class=${`provider-card ${cardCls}`}>
      <div class="provider-card-header">
        <span class="provider-name">${provider.name}</span>
        <span class=${`provider-badge ${badgeCls}`}>${badgeText}</span>
      </div>
      <div class="provider-reason">${reason}</div>
      ${confidence !== null && html`
        <div class="provider-meta">
          <span>
            <span class="provider-meta-label">Confidence</span>
            <span class="provider-meta-value">${confidence}%</span>
          </span>
        </div>
      `}
    </div>
  `
}

/**
 * Vote tally with horizontal bar + legend.
 * Mono eyebrow label, segmented bar, threshold indicator.
 */
function TallyBar({ tally }) {
  const { safe, unsafe, abstain, total, threshold, thresholdMet } = tally
  const safePct = percent(safe, total)
  const unsafePct = percent(unsafe, total)
  const abstainPct = percent(abstain, total)
  const thresholdPct = Math.round(threshold * 100)

  return html`
    <div class="tally-section">
      <div class="tally-eyebrow">Vote Distribution</div>
      <div class="tally-bar">
        ${safe > 0 && html`<div class="tally-seg safe" style=${{ width: `${safePct}%` }}></div>`}
        ${unsafe > 0 && html`<div class="tally-seg unsafe" style=${{ width: `${unsafePct}%` }}></div>`}
        ${abstain > 0 && html`<div class="tally-seg abstain" style=${{ width: `${abstainPct}%` }}></div>`}
      </div>
      <div class="tally-legend">
        <span class="tally-legend-item">
          <span class="tally-dot safe"></span> Safe ${safe}
        </span>
        <span class="tally-legend-item">
          <span class="tally-dot unsafe"></span> Unsafe ${unsafe}
        </span>
        <span class="tally-legend-item">
          <span class="tally-dot abstain"></span> Abstain ${abstain}
        </span>
        <span class=${`tally-threshold ${thresholdMet ? 'met' : 'unmet'}`}>
          Threshold ${thresholdPct}% ${thresholdMet ? '\u2713' : '\u2717'}
        </span>
      </div>
    </div>
  `
}

/**
 * Consensus verdict — the visual centerpiece.
 *
 * Replaces the old emoji-based verdict with a typographic design:
 *   - Vertical accent bar (left border)
 *   - Geist Mono eyebrow: CONSENSUS REACHED or DEADLOCK
 *   - Large heading: "Content is Safe" / "Content is Unsafe" / "No Consensus"
 *   - Body summary with inline code styling for technical values
 */
function ConsensusVerdict({ decision }) {
  const { outcome, majorityCategory, summary } = decision

  let cls, eyebrow, title

  if (outcome === 'CONSENSUS_REACHED') {
    if (majorityCategory === 'safe') {
      cls = 'safe'
      eyebrow = 'Consensus Reached'
      title = 'Content is safe'
    } else {
      cls = 'unsafe'
      eyebrow = 'Consensus Reached'
      title = 'Content is unsafe'
    }
  } else {
    cls = 'deadlock'
    eyebrow = 'Deadlock'
    title = 'No consensus reached'
  }

  return html`
    <div class=${`consensus-verdict ${cls}`}>
      <div class="verdict-indicator"></div>
      <div class="verdict-body">
        <div class="verdict-eyebrow">${eyebrow}</div>
        <div class="verdict-title">${title}</div>
        <div class="verdict-summary">${summary}</div>
      </div>
    </div>
  `
}

/**
 * Settlement info.
 *
 * When settlement is null: "Demo Mode" — professional empty state.
 * When settlement exists: escrow details with Explorer link.
 */
function SettlementInfo({ settlement }) {
  if (!settlement) {
    return html`
      <div class="settlement-section">
        <div class="settlement-eyebrow disabled">Settlement</div>
        <div class="settlement-status">
          <span class="settlement-dot disabled"></span>
          <span class="settlement-label disabled">Demo Mode</span>
        </div>
        <div class="settlement-detail">
          On-chain settlement is not configured for this demo instance.
          In production, consensus verification would open an arbitrated Solana
          escrow — protecting funds until providers agree.
        </div>
      </div>
    `
  }

  return html`
    <div class="settlement-section">
      <div class="settlement-eyebrow">Settlement</div>
      <div class="settlement-status">
        <span class="settlement-dot active"></span>
        <span class="settlement-label">Escrow settled on Solana Devnet</span>
      </div>
      <div class="settlement-tx">
        <div class="settlement-tx-label">Transaction</div>
        <a href=${settlement.explorerUrl} target="_blank" rel="noopener">
          ${settlement.txSig}
        </a>
      </div>
    </div>
  `
}

/**
 * Deadlock explanation.
 * Professional informational panel explaining the trust model.
 */
function DeadlockInfo() {
  return html`
    <div class="deadlock-info">
      <div class="deadlock-info-eyebrow">Trust Model</div>
      <p><strong>No escrow was opened.</strong> When providers cannot reach consensus, no funds are placed at risk.</p>
      <p>The Consensus Protocol requires a \u226567% supermajority before escrow can be opened. This prevents contentious content from triggering on-chain settlement without clear agreement among safety evaluators.</p>
      <p><strong>Try again</strong> with different content, or add more safety providers to break the deadlock.</p>
    </div>
  `
}

// ── Main App ─────────────────────────────────────────────────────────────

function App() {
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const inputRef = useRef(null)

  const handleCheck = useCallback(async () => {
    const text = content.trim()
    if (!text) return

    setLoading(true)
    setResult(null)
    setError(null)

    try {
      const res = await fetch(`${PROXY}/api/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: text }),
      })

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.error || `Server returned ${res.status}`)
      }

      const data = await res.json()
      setResult(data)
    } catch (err) {
      setError(err.message || 'Failed to connect to LlamaGuard proxy')
    } finally {
      setLoading(false)
    }
  }, [content])

  const fillSample = useCallback((sample) => {
    setContent(sample.content)
    setResult(null)
    setError(null)
    if (inputRef.current) inputRef.current.focus()
  }, [])

  const handleKeyDown = useCallback((e) => {
    if (e.key === 'Enter' && e.ctrlKey) {
      handleCheck()
    }
  }, [handleCheck])

  const { decision, settlement, providers } = result || {}
  const isDeadlock = decision?.outcome === 'DEADLOCK'

  return html`
    <div class="app">
      ${/* ── Header ── */''}
      <header class="header">
        <div class="nav">
          <div>
            <div class="header-inner">
              <span class="logo-mark">\uD83E\uDD9D</span>
              <span class="logo-text">
                <span class="logo-guard">LlamaGuard</span>
                <span class="logo-sol">.SOL</span>
              </span>
            </div>
            <div class="tagline">AI Safety Consensus Protocol on Solana</div>
          </div>
          <div class="nav-links">
            <a class="nav-link" href="https://github.com" target="_blank" rel="noopener">GitHub</a>
            <a class="nav-link" href="https://solana.com" target="_blank" rel="noopener">Solana</a>
          </div>
        </div>
      </header>

      ${/* ── Input Section ── */''}
      <section class="input-section">
        <div class="quick-fills">
          ${DEMO_SAMPLES.map((s) => html`
            <button key=${s.label} class="quick-fill" onClick=${() => fillSample(s)}>
              ${s.label}
            </button>
          `)}
        </div>
        <div class="input-group">
          <textarea
            ref=${inputRef}
            class="content-input"
            placeholder="Enter content to evaluate for safety\u2026"
            value=${content}
            onInput=${(e) => setContent(e.target.value)}
            onKeyDown=${handleKeyDown}
          />
          <button
            class="eval-btn"
            disabled=${loading || !content.trim()}
            onClick=${handleCheck}
          >
            ${loading ? html`<${Spinner} /> Evaluating\u2026` : 'Evaluate Content'}
          </button>
        </div>
      </section>

      ${/* ── Loading ── */''}
      ${loading && html`
        <div class="loading-state">
          <${Spinner} />
          <p class="loading-text">Safety providers evaluating content\u2026</p>
        </div>
      `}

      ${/* ── Error ── */''}
      ${error && !loading && html`
        <div class="consensus-verdict error">
          <div class="verdict-indicator"></div>
          <div class="verdict-body">
            <div class="verdict-eyebrow">Error</div>
            <div class="verdict-title">Connection failed</div>
            <div class="verdict-summary">
              Could not reach the LlamaGuard proxy at <code>${PROXY}</code>.<br/>
              ${error}<br/><br/>
              Make sure the proxy is running: <code>npm run proxy</code>
            </div>
          </div>
        </div>
      `}

      ${/* ── Results ── */''}
      ${result && !loading && html`
        <div class="result-panel">
          ${/* Consensus verdict */''}
          <${ConsensusVerdict} decision=${decision} />

          ${/* Vote tally */''}
          <${TallyBar} tally=${decision.tally} />

          ${/* Settlement (if consensus) or deadlock info */''}
          ${isDeadlock
            ? html`<${DeadlockInfo} />`
            : html`<${SettlementInfo} settlement=${settlement} />`
          }

          ${/* Provider cards */''}
          ${providers?.length > 0 && html`
            <div class="providers-section">
              <div class="providers-eyebrow">Safety Providers \u00B7 ${providers.length}</div>
              <div class="provider-cards">
                ${providers.map((p) => html`
                  <${ProviderCard} key=${p.id} provider=${p} />
                `)}
              </div>
            </div>
          `}
        </div>
      `}

      ${/* ── Footer ── */''}
      <footer class="footer">
        LlamaGuard.SOL — AI Safety Consensus on <a href="https://solana.com" target="_blank" rel="noopener">Solana</a><br/>
        Built for the 2026 Solana Hackathon
      </footer>
    </div>
  `
}

// ── Mount ────────────────────────────────────────────────────────────────

const root = createRoot(document.getElementById('root'))
root.render(html`<${App} />`)
