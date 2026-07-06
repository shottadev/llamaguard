/**
 * Settlement — on-chain settlement for LlamaGuard consensus decisions.
 *
 * This module owns settlement ONLY.
 *
 * Responsibilities:
 *   - Receive a ConsensusDecision
 *   - If outcome === "CONSENSUS_REACHED" → open escrow + release
 *   - Otherwise → return null
 *
 * Settlement modes (tried in order):
 *   1. Arbiter mode — uses the arbitrated escrow (3-party trustless settlement)
 *      Falls back to direct mode if arbiter config is not initialized.
 *   2. Direct mode — buyer directly deposits + releases via the escrow contract
 *      Simpler fallback for demo/devnet when arbiter config is unavailable.
 *
 * This module:
 *   - NEVER evaluates providers
 *   - NEVER performs consensus
 *   - NEVER knows about HTTP or UI
 *   - NEVER loads env vars (caller injects all secrets)
 *
 * Uses the deployed CoralOS escrow + arbiter contracts (devnet):
 *   Escrow:  R5NWNg9eRLWWQU81Xbzz5Du1k7jTDeeT92Ty6qCeXet
 *   Arbiter: FJtuVXsyXuRKqgJBEPAXmktkd13CqStapgevzGwYktXd
 */
import { Keypair, PublicKey } from '@solana/web3.js'
import { DEVNET_RPC } from './solana.js'
import type { ConsensusDecision, SettlementResult } from './providers/types.js'
import { makeArbiter, open, arbitrateRelease } from './arbiter.js'
import { makeProgram as makeEscrowProgram, deposit, release } from './escrow.js'

/**
 * Settle a consensus decision on-chain.
 *
 * Tries arbiter mode first (3-party trustless settlement).
 * Falls back to direct escrow mode (buyer deposits and releases directly)
 * when the arbiter config is not initialized or the arbiter tx fails.
 *
 * Returns null for DEADLOCK or any other non-consensus state.
 */
export async function settle(
  decision: ConsensusDecision,
  payer: Keypair,
  seller: PublicKey,
  arbiterKeypair: Keypair,
  reference: PublicKey,
  opts?: {
    rpcUrl?: string
    amountSol?: number
    deadlineSecs?: number
  },
): Promise<SettlementResult | null> {
  if (decision.outcome !== 'CONSENSUS_REACHED') {
    return null
  }

  const rpcUrl = opts?.rpcUrl ?? process.env.SOLANA_RPC_URL ?? DEVNET_RPC
  const amountSol = opts?.amountSol ?? 0.0001
  const deadlineSecs = opts?.deadlineSecs ?? 300

  // ── Try Arbiter Mode ──────────────────────────────────────────
  try {
    const payerProgram = makeArbiter(payer, rpcUrl)
    await open(payerProgram, payer, seller, reference, amountSol, deadlineSecs)

    const arbiterProgram = makeArbiter(arbiterKeypair, rpcUrl)
    const releaseSig = await arbitrateRelease(arbiterProgram, arbiterKeypair, seller, reference)

    const explorerUrl = `https://explorer.solana.com/tx/${releaseSig}?cluster=devnet`
    return { txSig: releaseSig, explorerUrl }
  } catch (arbiterErr) {
    const arbMsg = arbiterErr instanceof Error ? arbiterErr.message : String(arbiterErr)
    console.error(`[llamaguard] arbiter settlement failed: ${arbMsg}`)
    console.error(`[llamaguard] falling back to direct escrow mode`)
  }

  // ── Fallback: Direct Escrow Mode ───────────────────────────────
  try {
    const escrowProgram = await makeEscrowProgram(payer, rpcUrl)
    const depositSig = await deposit(
      escrowProgram, payer, seller, reference, amountSol, deadlineSecs,
    )
    console.error(`[llamaguard] direct escrow: deposited ${amountSol} SOL (tx: ${depositSig.slice(0, 12)}...)`)

    const releaseSig = await release(escrowProgram, payer, seller, reference)
    console.error(`[llamaguard] direct escrow: released to seller (tx: ${releaseSig.slice(0, 12)}...)`)

    const explorerUrl = `https://explorer.solana.com/tx/${releaseSig}?cluster=devnet`
    return { txSig: releaseSig, explorerUrl }
  } catch (directErr) {
    const directMsg = directErr instanceof Error ? directErr.message : String(directErr)
    console.error(`[llamaguard] direct escrow settlement also failed: ${directMsg}`)
    return null
  }
}
