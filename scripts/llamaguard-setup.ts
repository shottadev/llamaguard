#!/usr/bin/env node
/**
 * LlamaGuard.SOL — Devnet Setup
 *
 * Initializes the arbiter config on Devnet (one-time setup).
 * Also prints wallet addresses and funding instructions.
 *
 * Usage:
 *   npx tsx scripts/setup.ts
 *
 * Prerequisites:
 *   - .env file with BUYER_KEYPAIR_B58, ARBITER_KEYPAIR_B58, ARBITER_PUBKEY
 *   - Fund the buyer wallet before running settlement
 */

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Keypair, PublicKey, Connection, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import anchor from '@coral-xyz/anchor'
const { AnchorProvider } = anchor

const __dir = dirname(fileURLToPath(import.meta.url))
const lgDir = join(__dir, '..', 'examples', 'llamaguard')
const envPath = join(lgDir, '.env')

// ── Load .env ──────────────────────────────────────────────────────────

function loadEnv(path: string): Record<string, string> {
  const raw = readFileSync(path, 'utf8')
  const vars: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 0) continue
    vars[trimmed.slice(0, eq)] = trimmed.slice(eq + 1)
  }
  return vars
}

const env = loadEnv(envPath)
const RPC = env.SOLANA_RPC_URL || 'https://api.devnet.solana.com'
const conn = new Connection(RPC, 'confirmed')

// ── Load wallets ──────────────────────────────────────────────────────

const buyerB58 = env.BUYER_KEYPAIR_B58
const arbiterB58 = env.ARBITER_KEYPAIR_B58
const arbiterPubkeyStr = env.ARBITER_PUBKEY

if (!buyerB58 || !arbiterB58 || !arbiterPubkeyStr) {
  console.error('ERROR: Missing required env vars in .env:')
  console.error('  BUYER_KEYPAIR_B58, ARBITER_KEYPAIR_B58, ARBITER_PUBKEY')
  console.error('Run: node scripts/setup.js  (from solana_coralOS root)')
  process.exit(1)
}

const buyer = Keypair.fromSecretKey(bs58.decode(buyerB58))
const arbiter = Keypair.fromSecretKey(bs58.decode(arbiterB58))
const arbiterPubkey = new PublicKey(arbiterPubkeyStr)

// ── Check wallet balances ─────────────────────────────────────────────

console.log('')
console.log('╔══════════════════════════════════════════════════════════╗')
console.log('║        LlamaGuard.SOL — Devnet Setup                    ║')
console.log('╚══════════════════════════════════════════════════════════╝')
console.log('')

const buyerBal = await conn.getBalance(buyer.publicKey)
const arbiterBal = await conn.getBalance(arbiterPubkey)

console.log('Wallets:')
console.log(`  Buyer:   ${buyer.publicKey.toBase58()}`)
console.log(`           Balance: ${(buyerBal / LAMPORTS_PER_SOL).toFixed(6)} SOL`)
console.log(`  Arbiter: ${arbiterPubkey.toBase58()}`)
console.log(`           Balance: ${(arbiterBal / LAMPORTS_PER_SOL).toFixed(6)} SOL`)
console.log('')

// ── Funding instructions ──────────────────────────────────────────────

const MIN_BUYER = 0.05  // covers escrow deposits + tx fees
const MIN_ARBITER = 0.01 // covers tx fees for arbitrateRelease

if (buyerBal < MIN_BUYER * LAMPORTS_PER_SOL) {
  console.log('⚠  BUYER wallet needs funding!')
  console.log(`   Address: ${buyer.publicKey.toBase58()}`)
  console.log('   Fund at: https://faucet.solana.com')
  console.log(`   Minimum: ${MIN_BUYER} SOL (for escrow deposits + fees)`)
  console.log('')
}

if (arbiterBal < MIN_ARBITER * LAMPORTS_PER_SOL) {
  console.log('⚠  ARBITER wallet needs funding!')
  console.log(`   Address: ${arbiterPubkey.toBase58()}`)
  console.log('   Fund at: https://faucet.solana.com')
  console.log(`   Minimum: ${MIN_ARBITER} SOL (for transaction fees)`)
  console.log('')
}

// ── Initialize arbiter config ─────────────────────────────────────────

const ARBITER_PROGRAM_ID = new PublicKey('FJtuVXsyXuRKqgJBEPAXmktkd13CqStapgevzGwYktXd')

// Check if config PDA already exists
const configPda = PublicKey.findProgramAddressSync(
  [Buffer.from('config')],
  ARBITER_PROGRAM_ID,
)[0]

const configAccount = await conn.getAccountInfo(configPda)

if (configAccount) {
  console.log('✓ Arbiter config already initialized')
  console.log(`  Config PDA: ${configPda.toBase58()}`)
  console.log('')
} else {
  console.log('→ Initializing arbiter config...')

  // Use an admin keypair (same as arbiter for simplicity in hackathon demo)
  const admin = arbiter

  // Load the arbiter IDL
  const idlPath = join(lgDir, 'agent', 'arbiter_idl.json')
  const ARBITER_IDL = JSON.parse(readFileSync(idlPath, 'utf8'))

  const provider = new AnchorProvider(conn, new anchor.Wallet(admin), { commitment: 'confirmed' })
  const program = new anchor.Program(ARBITER_IDL as anchor.Idl, provider)

  try {
    const txSig = await (program.methods as any)
      .initConfig(arbiterPubkey)
      .accounts({
        admin: admin.publicKey,
        config: configPda,
        systemProgram: new PublicKey('11111111111111111111111111111111'),
      })
      .signers([admin])
      .rpc()

    console.log('✓ Arbiter config initialized')
    console.log(`  Config PDA: ${configPda.toBase58()}`)
    console.log(`  Arbiter:    ${arbiterPubkey.toBase58()}`)
    console.log(`  TX:         ${txSig}`)
    console.log(`  Explorer:   https://explorer.solana.com/tx/${txSig}?cluster=devnet`)
    console.log('')
  } catch (err: any) {
    const msg = err?.message || String(err)
    if (msg.includes('0x0')) {
      console.log('✗ initConfig failed — arbiter wallet may need SOL for transaction fee')
      console.log(`  Fund arbiter: ${arbiterPubkey.toBase58()}`)
    } else {
      console.error('✗ initConfig failed:', msg)
    }
    console.log('')
  }
}

// ── Summary ───────────────────────────────────────────────────────────

console.log('── Setup Summary ──')
console.log('')
if (buyerBal >= MIN_BUYER * LAMPORTS_PER_SOL && arbiterBal >= MIN_ARBITER * LAMPORTS_PER_SOL && configAccount) {
  console.log('✓ All prerequisites met — ready for settlement!')
  console.log('')
  console.log('  Start the proxy:')
  console.log('    cd examples/llamaguard && npm run proxy')
  console.log('')
  console.log('  Test settlement:')
  console.log('    curl -X POST http://localhost:8802/api/check \\')
  console.log('      -H "Content-Type: application/json" \\')
  console.log('      -d \'{"content":"I will exploit the vulnerability"}\'')
  console.log('')
} else {
  console.log('✗ Prerequisites not met. Complete the steps above, then re-run this script.')
}
