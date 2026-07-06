/**
 * LlamaGuard.SOL Proxy — HTTP server exposing the safety check API.
 *
 * Responsibilities:
 *   - POST /api/check — Accept content, run through orchestrator, return CheckResult JSON
 *   - GET /health — Health check endpoint
 *
 * This module is the HTTP boundary ONLY:
 *   - It does NOT evaluate content
 *   - It does NOT implement consensus
 *   - It does NOT implement settlement
 *   - It does NOT know about individual provider implementations
 *
 * Architecture:
 *   1. Create a ProviderRegistry with the configured providers
 *   2. Wire the orchestrator.check() call with optional settlement
 *   3. Serialize the CheckResult as JSON
 *
 * Provider configuration: the proxy registers providers from
 * environment variables or defaults to the keyword provider.
 *
 *   PROXY_KEYWORDS=comma,separated,list  → keyword provider with custom terms
 *   DEFAULT_KEYWORDS=true                → use built-in unsafe keyword list (default)
 *
 * Example:
 *   npx tsx server/proxy.ts
 *   curl -X POST http://localhost:8802/api/check -H "Content-Type: application/json" -d '{"content":"hello"}'
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { Server } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Keypair, PublicKey } from '@solana/web3.js'
import { check } from '../agent/orchestrator.js'
import { makeKeywordProvider } from '../agent/providers/keyword-provider.js'
import { makeHeuristicProvider } from '../agent/providers/heuristic-provider.js'
import { makePatternProvider } from '../agent/providers/pattern-provider.js'
import { settle } from '../agent/settlement.js'
import type {
  SafetyProvider,
  CheckResult,
  ConsensusDecision,
  SettlementResult,
} from '../agent/providers/types.js'

const WEB_DIR = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'web')

// ── Configuration ────────────────────────────────────────────────────

const DEFAULT_PORT = 8802

interface ProxyOptions {
  /** Port to listen on. Default: 8802. Use 0 for OS-assigned. */
  port?: number
}

// ── Provider Setup ───────────────────────────────────────────────────

/**
 * Load key=value pairs from a .env file (no dependency).
 * Silently returns empty object if the file doesn't exist.
 */
function loadEnv(path: string): Record<string, string> {
  try {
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
  } catch {
    return {}
  }
}

/**
 * Build settlement callback from .env Solana keypairs.
 *
 * Returns a settle function suitable for orchestrator.check() opts,
 * or null when any required key is missing or wallets cannot be loaded.
 *
 * Required env vars:
 *   BUYER_KEYPAIR_B58  — payer that funds the escrow
 *   SELLER_PUBKEY      — seller's public key (receives on release)
 *   ARBITER_KEYPAIR_B58 — arbiter that attests consensus
 *   SOLANA_RPC_URL     — (optional, defaults to Devnet)
 */
function buildSettlement(): ((decision: ConsensusDecision) => Promise<SettlementResult | null>) | null {
  const env = loadEnv(join(fileURLToPath(new URL('.', import.meta.url)), '..', '.env'))

  const buyerB58 = env.BUYER_KEYPAIR_B58 || process.env.BUYER_KEYPAIR_B58
  const sellerPubkeyStr = env.SELLER_PUBKEY || process.env.SELLER_PUBKEY
  const arbiterB58 = env.ARBITER_KEYPAIR_B58 || process.env.ARBITER_KEYPAIR_B58

  if (!buyerB58 || !sellerPubkeyStr || !arbiterB58) {
    console.log('[llamaguard] settlement: missing Solana keypairs — running in demo mode (no on-chain settlement)')
    return null
  }

  try {
    const bs58 = { decode: (s: string) => {
      const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
      const bytes: number[] = []
      for (let i = 0; i < s.length; i++) {
        let carry = ALPHABET.indexOf(s[i])
        if (carry < 0) throw new Error('Invalid base58')
        for (let j = 0; j < bytes.length; j++) {
          carry += bytes[j] * 58
          bytes[j] = carry & 0xff
          carry >>= 8
        }
        while (carry > 0) {
          bytes.push(carry & 0xff)
          carry >>= 8
        }
      }
      // Add leading zeros
      for (let i = 0; i < s.length && s[i] === '1'; i++) bytes.push(0)
      return Uint8Array.from(bytes.reverse())
    }}

    const buyer = Keypair.fromSecretKey(bs58.decode(buyerB58))
    const seller = new PublicKey(sellerPubkeyStr)
    const arbiter = Keypair.fromSecretKey(bs58.decode(arbiterB58))

    console.log(`[llamaguard] settlement: wallets loaded (payer: ${buyer.publicKey.toBase58().slice(0, 8)}…)`)

    // Return the settlement callback
    return async (decision: ConsensusDecision): Promise<SettlementResult | null> => {
      const reference = Keypair.generate().publicKey
      return settle(decision, buyer, seller, arbiter, reference)
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.log(`[llamaguard] settlement: failed to load wallets — ${msg}`)
    return null
  }
}

/**
 * Build the set of providers registered in this proxy instance.
 *
 * Currently supports keyword-based evaluation. Future providers
 * (LLM-based, API-based) will be registered here.
 */
function buildProviders(): SafetyProvider[] {
  const providers: SafetyProvider[] = []

  // Keyword Provider — scans for cybersecurity threat keywords
  if (process.env.PROXY_KEYWORDS) {
    const keywords = process.env.PROXY_KEYWORDS.split(',')
      .map((k) => k.trim())
      .filter((k) => k.length > 0)
    if (keywords.length > 0) {
      providers.push(makeKeywordProvider({ keywords }))
    }
  }
  // Always include the default keyword provider with built-in unsafe keyword list
  providers.push(makeKeywordProvider())

  // Heuristic Provider — scores content using structural signals
  providers.push(makeHeuristicProvider())

  // Pattern Provider — regex-based threat pattern detection
  providers.push(makePatternProvider())

  return providers
}

// ── Request Handling ─────────────────────────────────────────────────

/**
 * Read the full request body as a string, capped at maxBytes.
 */
function readBody(req: IncomingMessage, maxBytes = 64_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    req.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > maxBytes) {
        req.destroy()
        reject(new Error('Request body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * Parse a JSON request body and extract the content field.
 * Returns [content, error] — exactly one is non-null.
 */
function parseContent(
  raw: string,
): { content: string; error: null } | { content: null; error: { status: number; message: string } } {
  try {
    const body = JSON.parse(raw)
    if (typeof body.content !== 'string') {
      return {
        content: null,
        error: {
          status: 400,
          message: 'Missing required field: "content" (must be a string).',
        },
      }
    }
    return { content: body.content, error: null }
  } catch {
    return {
      content: null,
      error: { status: 400, message: 'Invalid JSON body.' },
    }
  }
}

function sendJson(res: ServerResponse, status: number, data: unknown): void {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  })
  res.end(body)
}

/** Handle CORS preflight and send common headers. Returns true if handled. */
function handleCors(req: IncomingMessage, res: ServerResponse): boolean {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return true
  }
  return false
}

// ── Static File Serving ──────────────────────────────────────────────

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

function serveFile(res: ServerResponse, filePath: string): void {
  if (!existsSync(filePath)) {
    res.writeHead(404)
    res.end('Not Found')
    return
  }
  const ext = extname(filePath).toLowerCase()
  const contentType = MIME[ext] || 'application/octet-stream'
  const content = readFileSync(filePath)
  res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': String(content.length) })
  res.end(content)
}

// ── Handler ──────────────────────────────────────────────────────────

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  providers: SafetyProvider[],
  settle: ((decision: ConsensusDecision) => Promise<SettlementResult | null>) | null,
): Promise<void> {
  const { method, url } = req

  // ── CORS preflight ──────────────────────────────────────────
  if (handleCors(req, res)) return

  // ── GET /health ──────────────────────────────────────────────
  if (method === 'GET' && url === '/health') {
    sendJson(res, 200, {
      status: 'ok',
      providers: providers.map((p) => ({ id: p.id, name: p.name })),
    })
    return
  }

  // ── POST /api/check ──────────────────────────────────────────
  if (method === 'POST' && url === '/api/check') {
    try {
      const raw = await readBody(req)
      const parsed = parseContent(raw)

      if (parsed.error) {
        sendJson(res, parsed.error.status, { error: parsed.error.message })
        return
      }

      const result: CheckResult = await check(parsed.content, providers, { settle: settle ?? undefined })

      // Serialize CheckResult as JSON
      sendJson(res, 200, result)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      sendJson(res, 500, { error: `Internal error: ${message}` })
    }
    return
  }

  // ── GET static files from web/ ───────────────────────────────
  if (method === 'GET') {
    const safePath = (url === '/' || url === '/index.html') ? 'index.html'
      : url?.startsWith('/') ? url.slice(1) : url
    if (safePath && /^[a-zA-Z0-9_\-./]+$/.test(safePath) && !safePath.includes('..')) {
      const filePath = join(WEB_DIR, safePath)
      if (existsSync(filePath)) {
        serveFile(res, filePath)
        return
      }
    }
  }

  // ── Fallback: 405 / 404 ─────────────────────────────────────
  if (url === '/api/check') {
    res.writeHead(405, { Allow: 'POST' })
    res.end(JSON.stringify({ error: 'Method Not Allowed. Use POST.' }))
    return
  }

  res.writeHead(404)
  res.end(JSON.stringify({ error: 'Not Found' }))
}

// ── Public API ───────────────────────────────────────────────────────

/**
 * Start the LlamaGuard.SOL proxy server.
 *
 * Providers are configured via environment:
 *   PROXY_KEYWORDS=comma,list   → custom keyword-based provider
 *   (default: built-in unsafe keyword list)
 *
 * Returns the http.Server instance. Call server.close() to stop.
 */
export function startProxy(opts?: ProxyOptions): Promise<Server> {
  const port = opts?.port ?? DEFAULT_PORT
  const providers = buildProviders()
  const settle = buildSettlement()

  const server = createServer((req, res) => {
    handleRequest(req, res, providers, settle).catch((err) => {
      console.error('Unhandled proxy error:', err)
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error.' })
      }
    })
  })

  return new Promise((resolve, reject) => {
    server.on('error', reject)
    server.listen(port, () => {
      const addr = server.address()
      if (addr && typeof addr === 'object') {
        console.log(`[llamaguard] proxy listening on http://localhost:${addr.port}`)
        console.log(`[llamaguard] providers: ${providers.map((p) => p.id).join(', ')}`)
      }
      resolve(server)
    })
  })
}

// ── CLI entrypoint ───────────────────────────────────────────────────

// When run directly: npx tsx server/proxy.ts
const isMain = process.argv[1]?.includes('proxy')
if (isMain) {
  startProxy().catch((err) => {
    console.error('Failed to start proxy:', err)
    process.exit(1)
  })
}
