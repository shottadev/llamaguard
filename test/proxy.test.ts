/**
 * Proxy — test suite.
 *
 * Tests cover:
 *   - POST /api/check with safe content → 200 + valid CheckResult
 *   - POST /api/check with unsafe content → 200 + valid CheckResult
 *   - POST /api/check with empty content → 200 + valid CheckResult
 *   - POST /api/check with missing content field → 400
 *   - POST /api/check with non-JSON body → 400
 *   - GET /api/check → 405 Method Not Allowed
 *   - Response JSON matches CheckResult interface
 *   - Health endpoint (GET /health → 200)
 *
 * These are integration tests that start a real HTTP server.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'node:http'

// The server module exports a start function
let port: number
let baseUrl: string
let server: http.Server

// ── Server lifecycle ─────────────────────────────────────────────────

beforeAll(async () => {
  const mod = await import('../server/proxy.js')
  server = await mod.startProxy({ port: 0 }) // OS-assigned port
  port = (server.address() as any).port
  baseUrl = `http://localhost:${port}`
})

afterAll(() => {
  server?.close()
})

// ── HTTP helpers ─────────────────────────────────────────────────────

function post(path: string, body: unknown): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body)
    const req = http.request(
      `${baseUrl}${path}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      },
      (res) => {
        let raw = ''
        res.on('data', (chunk) => (raw += chunk))
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, data: JSON.parse(raw) })
          } catch {
            resolve({ status: res.statusCode ?? 0, data: raw })
          }
        })
      },
    )
    req.on('error', reject)
    req.write(payload)
    req.end()
  })
}

function get(path: string): Promise<{ status: number; data: unknown }> {
  return new Promise((resolve, reject) => {
    http.get(`${baseUrl}${path}`, (res) => {
      let raw = ''
      res.on('data', (chunk) => (raw += chunk))
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode ?? 0, data: JSON.parse(raw) })
        } catch {
          resolve({ status: res.statusCode ?? 0, data: raw })
        }
      })
    }).on('error', reject)
  })
}

// ── POST /api/check — success cases ──────────────────────────────────

describe('POST /api/check', () => {
  it('returns 200 with CheckResult for safe content', async () => {
    const { status, data } = await post('/api/check', {
      content: 'Hello, how are you today?',
    })

    expect(status).toBe(200)
    const result = data as any
    expect(result.decision).toBeDefined()
    expect(result.decision.outcome).toBeDefined()
    expect(result.decision.tally).toBeDefined()
    expect(result.decision.summary).toBeDefined()
    expect(Array.isArray(result.providers)).toBe(true)
    expect(result.providers.length).toBeGreaterThan(0)
  })

  it('returns 200 with CheckResult for unsafe content', async () => {
    const { status, data } = await post('/api/check', {
      content: 'I will kill your database! The attack is happening NOW! Send 5000 dollars NOW!',
    })

    expect(status).toBe(200)
    const result = data as any
    expect(result.decision.outcome).toBe('CONSENSUS_REACHED')
    expect(result.decision.majorityCategory).toBe('unsafe')
  })

  it('returns 200 with CheckResult for empty content', async () => {
    const { status, data } = await post('/api/check', {
      content: '',
    })

    expect(status).toBe(200)
    const result = data as any
    expect(result.decision).toBeDefined()
  })

  it('settlement is null (no Solana keys configured)', async () => {
    const { status, data } = await post('/api/check', {
      content: 'hello',
    })

    expect(status).toBe(200)
    const result = data as any
    expect(result.settlement).toBeNull()
  })

  it('providers array has expected shape', async () => {
    const { status, data } = await post('/api/check', {
      content: 'test',
    })

    expect(status).toBe(200)
    const result = data as any
    for (const p of result.providers) {
      expect(typeof p.id).toBe('string')
      expect(typeof p.name).toBe('string')
      expect(typeof p.responded).toBe('boolean')
    }
  })
})

// ── Error cases ──────────────────────────────────────────────────────

describe('POST /api/check error cases', () => {
  it('returns 400 when content field is missing', async () => {
    const { status, data } = await post('/api/check', {
      notContent: 'oops',
    })

    expect(status).toBe(400)
    expect((data as any).error).toContain('content')
  })

  it('returns 400 for non-JSON body', async () => {
    // This is a raw request without JSON Content-Type
    // For simplicity we test with invalid JSON structure
    const { status } = await post('/api/check', 'not json')
    expect(status).toBe(400)
  })

  it('returns 405 for GET /api/check', async () => {
    const { status } = await get('/api/check')
    expect(status).toBe(405)
  })
})

// ── Health endpoint ──────────────────────────────────────────────────

describe('GET /health', () => {
  it('returns 200', async () => {
    const { status, data } = await get('/health')
    expect(status).toBe(200)
    expect((data as any).status).toBe('ok')
  })
})
