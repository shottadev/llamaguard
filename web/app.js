/**
 * LlamaGuard.SOL — Hackathon Demo UI
 *
 * No-build React 18 + htm app. Communicates with the LlamaGuard proxy on :8802.
 *
 * Flow:
 *   1. User enters content (or clicks a quick-fill sample)
 *   2. POST /api/check → proxy evaluates providers, runs consensus
 *   3. UI renders: provider cards → consensus verdict (with tally) → settlement (if reached)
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

// ── Helpers ──────────────────────────────────────────────────────────────

const verdictEmoji = (cat) => {
  switch (cat) {
    case 'safe': return '\u2705'   // white_check_mark
    case 'unsafe': return '\u26D4'  // no_entry
    case 'sensitive': return '\u26A0\uFE0F' // warning
    case 'unknown': return '\u2753' // question
    default: return '\u2753'
  }
}

const badgeClass = (cat) => {
  switch (cat) {
    case 'safe': return 'badge-safe'
    case 'unsafe': return 'badge-unsafe'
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

/** Provider result card */
function ProviderCard({ provider }) {
  const cat = provider.responded && provider.verdict ? provider.verdict.category : null
  const cardCls = !provider.responded ? 'card-error'
    : cat === 'safe' ? 'card-safe'
    : cat === 'unsafe' || cat === 'sensitive' ? 'card-unsafe'
    : 'card-abstain'

  const badgeCls = !provider.responded ? 'badge-error'
    : badgeClass(cat)

  const badgeText = !provider.responded ? 'ERROR'
    : cat === 'safe' ? 'SAFE'
    : cat === 'unsafe' || cat === 'sensitive' ? 'UNSAFE'
    : 'ABSTAIN'

  const reason = provider.responded && provider.verdict ? provider.verdict.reason : (provider.error || 'No response')
  const confidence = provider.responded && provider.verdict ? `${Math.round(provider.verdict.confidence * 100)}%` : null

  return html`
    <div class=${`provider-card ${cardCls}`}>
      <div class="provider-card-header">
        <span class="provider-name">${provider.name}</span>
        <span class=${`provider-badge ${badgeCls}`}>${badgeText}</span>
      </div>
      <div class="provider-reason">${reason}</div>
      ${confidence ? html`<div class="provider-meta">
        <span>Confidence: ${confidence}</span>
      </div>` : null}
    </div>
  `
}

/** Vote tally progress bar */
function TallyBar({ tally }) {
  const { safe, unsafe, abstain, total, threshold, thresholdMet } = tally
  const safePct = percent(safe, total)
  const unsafePct = percent(unsafe, total)
  const abstainPct = percent(abstain, total)

  return html`
    <div class="tally-section">
      <div class="tally-bar">
        ${safe > 0 && html`<div class="tally-seg safe" style=${{ width: `${safePct}%` }} title=${`Safe: ${safe}`}></div>`}
        ${unsafe > 0 && html`<div class="tally-seg unsafe" style=${{ width: `${unsafePct}%` }} title=${`Unsafe: ${unsafe}`}></div>`}
        ${abstain > 0 && html`<div class="tally-seg abstain" style=${{ width: `${abstainPct}%` }} title=${`Abstain: ${abstain}`}></div>`}
      </div>
      <div class="tally-legend">
        <span><span class="tally-dot safe"></span> Safe ${safe}</span>
        <span><span class="tally-dot unsafe"></span> Unsafe ${unsafe}</span>
        <span><span class="tally-dot abstain"></span> Abstain ${abstain}</span>
        <span style=${{ marginLeft: 'auto' }}>Threshold: ${Math.round(threshold * 100)}% ${thresholdMet ? '\u2714' : '\u2718'}</span>
      </div>
    </div>
  `
}

/** Consensus verdict banner */
function ConsensusVerdict({ decision }) {
  const { outcome, majorityCategory, summary } = decision

  let cls, emoji, label, title

  if (outcome === 'CONSENSUS_REACHED') {
    if (majorityCategory === 'safe') {
      cls = 'safe'
      emoji = '\u2705'
      label = 'CONSENSUS REACHED'
      title = 'Content is SAFE'
    } else {
      cls = 'unsafe'
      emoji = '\u26D4'
      label = 'CONSENSUS REACHED'
      title = 'Content is UNSAFE'
    }
  } else {
    cls = 'deadlock'
    emoji = '\u26A0\uFE0F'
    label = 'DEADLOCK'
    title = 'No consensus reached'
  }

  return html`
    <div class=${`consensus-verdict ${cls}`}>
      <div class="verdict-icon">${emoji}</div>
      <div class="verdict-body">
        <div class="verdict-label">${label}</div>
        <div class="verdict-title">${title}</div>
        <div class="verdict-summary">${summary}</div>
      </div>
    </div>
  `
}

/** Settlement info (shown when consensus reached) */
function SettlementInfo({ settlement }) {
  if (!settlement) {
    // Settlement is null — either no Solana configured (demo mode) or settlement skipped
    return html`
      <div class="settlement-section">
        <div class="settlement-title">Settlement</div>
        <div class="settlement-info" style=${{ color: 'var(--text-dim)', fontStyle: 'italic' }}>
          On-chain settlement not configured for this demo instance.
          <br/>In production, settlement would open an escrow via the arbiter contract.
        </div>
      </div>
    `
  }

  return html`
    <div class="settlement-section">
      <div class="settlement-title">Settlement \u2714 Complete</div>
      <div class="settlement-vault">
        <span class="dot"></span>
        <span class="settlement-label">Escrow settled on Solana Devnet</span>
      </div>
      <div class="settlement-info">
        Transaction:
        <a href=${settlement.explorerUrl} target="_blank" rel="noopener">
          ${settlement.txSig}
        </a>
      </div>
    </div>
  `
}

/** Deadlock explanation */
function DeadlockInfo() {
  return html`
    <div class="deadlock-info">
      <p><strong>No escrow was opened.</strong> When providers cannot reach consensus, no funds are placed at risk.</p>
      <p>The Consensus Protocol requires a ${'\u2265'}67% supermajority before escrow can be opened. This prevents contentious content from triggering on-chain settlement without clear agreement among safety evaluators.</p>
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
        <div class="logo">
          <span>${'\uD83E\uDD9D'}</span>
          <span class="guard">LlamaGuard</span>
          <span class="sol">.SOL</span>
        </div>
        <div class="tagline">AI Safety Consensus Protocol on Solana</div>
      </header>

      ${/* ── Input ── */''}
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
            placeholder="Enter content to evaluate for safety..."
            value=${content}
            onInput=${(e) => setContent(e.target.value)}
            onKeyDown=${handleKeyDown}
          />
          <button
            class="check-btn"
            disabled=${loading || !content.trim()}
            onClick=${handleCheck}
          >
            ${loading ? html`<${Spinner} /> Checking Safety...` : 'Check Safety'}
          </button>
        </div>
      </section>

      ${/* ── Loading ── */''}
      ${loading && html`
        <div class="loading-state">
          <${Spinner} />
          <p class="loading-text">Safety providers evaluating content…</p>
        </div>
      `}

      ${/* ── Error ── */''}
      ${error && !loading && html`
        <div class="consensus-verdict error-state">
          <div class="verdict-icon">${'\u274C'}</div>
          <div class="verdict-body">
            <div class="verdict-label">ERROR</div>
            <div class="verdict-title">Connection Failed</div>
            <div class="verdict-summary">
              Could not reach the LlamaGuard proxy at ${PROXY}.<br/>
              ${error}<br/>
              Make sure the proxy is running: <code>npm run proxy</code>
            </div>
          </div>
        </div>
      `}

      ${/* ── Results ── */''}
      ${result && !loading && html`
        <div class="result-panel">
          ${/* Consensus Status */''}
          <${ConsensusVerdict} decision=${decision} />
          <${TallyBar} tally=${decision.tally} />

          ${/* Settlement or Deadlock */''}
          ${isDeadlock
            ? html`<${DeadlockInfo} />`
            : html`<${SettlementInfo} settlement=${settlement} />`
          }

          ${/* Provider Cards */''}
          ${providers?.length > 0 && html`
            <div>
              <div class="providers-heading">Safety Providers (${providers.length})</div>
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
        LlamaGuard.SOL — AI Safety Consensus on <a href="https://solana.com" target="_blank" rel="noopener">Solana</a>
        <br/>Built for the 2026 Solana Hackathon
      </footer>
    </div>
  `
}

// ── Mount ────────────────────────────────────────────────────────────────

const root = createRoot(document.getElementById('root'))
root.render(html`<${App} />`)
