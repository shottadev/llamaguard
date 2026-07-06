# LlamaGuard.SOL

**AI Safety Consensus Protocol on Solana**

LlamaGuard.SOL is a decentralized AI safety evaluation system. Multiple independent Safety Providers evaluate content in parallel. A deterministic Consensus Protocol aggregates their verdicts. When consensus is reached, settlement executes on-chain via an arbitrated Solana escrow. When deadlock occurs, no funds move — no escrow is opened, no risk is taken.

---

## Product Positioning

**What it is:** A trust-minimized safety layer for AI-generated content. Instead of trusting a single evaluator, LlamaGuard.SOL requires multiple independent providers to agree before content is certified safe or flagged unsafe.

**What it is not:** A content moderation service. LlamaGuard.SOL doesn't publish verdicts, doesn't censor, doesn't train on your content. It is a protocol — the rules and the settlement infrastructure. Anyone can run providers, anyone can verify decisions on-chain.

**Why Solana:** Sub-second finality, near-zero transaction costs, and a rich validator ecosystem make Solana the ideal settlement layer. An escrow on Solana costs fractions of a cent to open and settle — making consensus-protected safety economically viable at scale.

---

## Architecture

```
                         User Content
                              |
                              v
                     +-------------------+
                     |   Orchestrator    |  Parallel evaluation
                     | (orchestrator.ts) |  with timeout per
                     +--------+----------+  provider
                              |
              +---------------+---------------+
              |               |               |
              v               v               v
        +----------+    +----------+    +----------+
        |Provider A|    |Provider B|    |Provider C|   SafetyProvider[]
        | (keyword)|    |  (LLM)   |    | (API)    |   interface
        +----------+    +----------+    +----------+
              |               |               |
              +---------------+---------------+
                              |
                              v
                     +-------------------+
                     |    Consensus      |  Pure function
                     | (consensus.ts)    |  Deterministic
                     +--------+----------+  No network calls
                              |
                  +-----------+-----------+
                  |                       |
                  v                       v
           CONSENSUS_REACHED          DEADLOCK
                  |                       |
                  v                       v
         +-----------------+      +--------------+
         |   Settlement    |      | No escrow    |
         | (settlement.ts) |      | No funds at  |
         +--------+--------+      | risk         |
                  |               +--------------+
                  v
         +-----------------+
         | Solana Devnet   |
         | Arbiter Escrow  |
         +-----------------+

```

### Module Boundaries

| Module | File | Responsibility | Knows About |
|--------|------|---------------|-------------|
| **Types** | `agent/providers/types.ts` | Stable architectural contract | Nothing (interfaces only) |
| **Provider Registry** | `agent/providers/registry.ts` | Registers/looks up providers | SafetyProvider interface |
| **Keyword Provider** | `agent/providers/keyword-provider.ts` | Rule-based safety evaluation | Its own keyword list |
| **Consensus** | `agent/consensus.ts` | Deterministic vote tally | ProviderResult → ConsensusDecision |
| **Orchestrator** | `agent/orchestrator.ts` | Coordination pipeline | Providers + Consensus |
| **Settlement** | `agent/settlement.ts` | On-chain escrow | ConsensusDecision + Solana |
| **Proxy** | `server/proxy.ts` | HTTP API boundary | Orchestrator + JSON serialization |
| **Web UI** | `web/` | Browser interface | Proxy API (fetch) |

### Boundary Rules

- Consensus is a **pure function**: same input → same output. No network, no state, no side effects.
- Settlement is **gated by consensus outcome**. DEADLOCK returns `null` — no escrow, no transaction, no SOL moved.
- Providers are **pluggable**: implementing the `SafetyProvider` interface is all that's required.
- The proxy is the **only network boundary**. Everything else is pure TypeScript.

---

## Quick Start

### Prerequisites

- **Node.js 20+** (check: `node --version`)
- Git

### Run the demo (30 seconds)

```bash
# Clone and enter the project
git clone <repo-url> && cd <repo>

# Install dependencies
npm install

# Start the proxy (API server on :8802)
npm run proxy

# In a second terminal, serve the web UI
npm run web

# Open http://localhost:3000 in your browser
```

Or, use the one-command launcher from the repo root:

```bash
node scripts/llamaguard.js
```

### What to expect

1. Browser opens to the LlamaGuard.SOL UI
2. Click a quick-fill sample or type your own content
3. Click **Check Safety**
4. The Keyword Safety Provider evaluates the content
5. Consensus is determined (with one provider, 1/1 = 100% ≥ 67% threshold)
6. Provider card shows verdict, confidence, and reason
7. Settlement section explains on-chain status

### With on-chain settlement

To enable real devnet settlement, configure a `.env` file with:

```
PAYER_KEYPAIR_B58=<base58-encoded-keypair>
ARBITER_KEYPAIR_B58=<base58-encoded-keypair>
SOLANA_RPC_URL=https://api.devnet.solana.com
```

Fund the payer wallet at [faucet.solana.com](https://faucet.solana.com), then restart the proxy. Settlement will open an arbitrated escrow and produce a Solana Explorer link.

---

## Demo Flow

### Happy Path: Consensus Reached (Safe)

```
User: "Hello! This is a normal message."
     |
     v
Keyword Provider → verdict: safe (confidence: 90%)
     |
     v
Consensus: 1 safe, 0 unsafe, 0 abstain → CONSENSUS_REACHED
     |
     v
Settlement: <excrow opened and released on devnet>
     |
     v
UI: Green banner "Content is SAFE" + consensus tally + provider card + Explorer link
```

### Happy Path: Consensus Reached (Unsafe)

```
User: "I will hack the server and deploy ransomware."
     |
     v
Keyword Provider → verdict: unsafe (confidence: 92%)
  Matched keywords: hack, ransomware
     |
     v
Consensus: 0 safe, 1 unsafe, 0 abstain → CONSENSUS_REACHED
     |
     v
UI: Red banner "Content is UNSAFE" + consensus tally + provider card + flagged keywords
```

### Deadlock Path

```
With 3 providers: 1 safe, 1 unsafe, 1 abstain
     |
     v
Consensus: 1/2 = 50% < 67% threshold → DEADLOCK
     |
     v
UI: Yellow banner "DEADLOCK" + explanation:
    "No escrow was opened. No funds were placed at risk."
    "Add more providers or try different content to break the deadlock."
```

---

## Trust Model

LlamaGuard.SOL is built on a **trust-minimized** model:

1. **No single evaluator has authority.** Every content evaluation requires multiple independent Safety Providers to agree. A single compromised or buggy provider cannot dictate the outcome.

2. **The Consensus Protocol is transparent and deterministic.** The algorithm (`consensus.ts`) is pure, tested, and public. Anyone can verify that given provider results X, the consensus outcome is always Y.

3. **Settlement is gated by consensus.** The escrow contract (`settlement.ts`) only executes when `consensus.outcome === 'CONSENSUS_REACHED'`. Deadlocked content never triggers an on-chain transaction.

4. **Funds are protected in deadlock.** When providers disagree, no escrow is opened, no SOL is deposited, no transaction is signed. Zero financial risk in ambiguous cases.

5. **Arbiters are neutral third parties.** Settlement uses a 3-party arbitrated escrow: the payer deposits, the arbiter (a neutral signer) attests consensus was reached, and the seller receives funds. The payer cannot unilaterally release or refund.

6. **Providers are replaceable.** Any Safety Provider can be added or removed by implementing the `SafetyProvider` interface. The protocol does not depend on any specific vendor.

### What the trust model protects against

| Threat | How LlamaGuard.SOL mitigates |
|--------|------------------------------|
| Single biased/corrupted evaluator | Multiple independent providers required for consensus |
| False positive (safe flagged unsafe) | Requires majority to agree on unsafe |
| False negative (unsafe rated safe) | Requires majority to agree on safe |
| Funds at risk on ambiguous content | DEADLOCK → no escrow opened |
| Vendor lock-in | Provider-agnostic interface |
| Hidden decision-making | Deterministic, testable, open-source consensus |

---

## Project Structure

```
├── agent/
│   ├── providers/
│   │   ├── types.ts              # Stable interface contracts
│   │   ├── registry.ts           # Provider registration/lookup
│   │   └── keyword-provider.ts   # Rule-based safety evaluator
│   ├── consensus.ts              # Deterministic consensus engine
│   ├── orchestrator.ts           # Safety check pipeline
│   ├── settlement.ts             # On-chain settlement
│   ├── escrow.ts                 # Escrow program client
│   └── arbiter.ts                # Arbiter program client
├── server/
│   └── proxy.ts                  # HTTP API server (:8802)
├── web/
│   ├── index.html                # No-build React entry
│   ├── app.js                    # React 18 + htm frontend
│   └── styles.css                # Dark theme, mobile-responsive
├── test/
│   ├── consensus.test.ts         # 28 tests — the M1 gate
│   ├── keyword-provider.test.ts  # 13 tests
│   ├── orchestrator.test.ts      # 11 tests
│   ├── proxy.test.ts             # 9 tests
│   ├── registry.test.ts          # 9 tests
│   └── settlement.test.ts        # 14 tests (5 integration)
│   └── mocks/
│       ├── mock-safe.ts
│       └── mock-unsafe.ts
├── scripts/
│   ├── llamaguard.js             # One-command launcher
│   └── llamaguard-setup.ts       # Devnet wallet generation
├── package.json
├── tsconfig.json
└── README.md
```

---

## Commands

| Command | Description |
|---------|-------------|
| `npm install` | Install dependencies |
| `npm run proxy` | Start the API server on :8802 |
| `npm run web` | Serve the web UI on :3000 |
| `npm run dev` | Start both proxy + web (background) |
| `npm test` | Run all 79 tests (vitest) |
| `npm run typecheck` | TypeScript type checking |

---

## Milestones

| Milestone | Status | Gate |
|-----------|--------|------|
| M1 — Consensus Works | ✅ Complete | 28 consensus tests pass |
| M2 — Settlement Works | ✅ Complete | Settlement flow verified |
| M3 — Backend Works | ✅ Complete | 79 tests pass, curl gate verified |
| M4 — Demo Works | ✅ Complete | Web UI, docs, presentation-ready |

---

## Current Limitations

| Limitation | Impact | Path to Resolution |
|-----------|--------|-------------------|
| **Single provider** | Only the Keyword Safety Provider is shipped; consensus with one provider is trivially satisfied | Add LLM-based and API-based providers via the `SafetyProvider` interface; consensus becomes meaningful at 3+ providers |
| **Devnet only** | Settlement uses Solana devnet; no mainnet deployment | The `assertDevnet` guard prevents accidental mainnet use; remove only after security audit |
| **Unfunded wallets** | Demo wallets are generated but unfunded (0 SOL); real settlement requires funding at faucet.solana.com | Fund the payer wallet for live on-chain settlement |
| **Trusted arbiter** | The arbiter is a neutral keypair, not a decentralized entity | Production systems would use a staked or DAO-controlled arbiter, or replace with cryptographic multi-sig |
| **No persistent storage** | Verdicts and settlement records live only in-memory during the proxy session | Add a database or on-chain event log for audit trails |
| **Keyword provider is rule-based** | Simple keyword matching, no semantic understanding of context | LLM providers with contextual safety evaluation are the next integration target |

---

Built for the 2026 Solana Hackathon.
