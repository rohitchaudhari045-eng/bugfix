import assert from 'node:assert/strict'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAnalyzeHandler } from '../api/analyze.ts'
import type { VercelRequestLike } from '../api/_lib/http.ts'
import {
  createDistributedRateLimiter,
  createSlidingWindowRateLimiter,
  getClientKey,
  getRateLimitConfigStatus,
  hashClientKey,
  RateLimitUnavailableError,
  resolveUpstashConfig,
} from '../api/_lib/rateLimit.ts'

function createMockUpstashFetch(windowMs = 60_000) {
  const store = new Map<string, { count: number; expiresAt: number }>()
  let now = 1_000_000
  const seenKeys: string[] = []

  const fetchImpl = async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '[]')) as string[]
    assert.equal(body[0], 'EVAL')
    const key = body[3]
    const argWindow = Number(body[4] ?? windowMs)
    seenKeys.push(key)

    const existing = store.get(key)
    if (!existing || existing.expiresAt <= now) {
      store.set(key, { count: 1, expiresAt: now + argWindow })
      return new Response(JSON.stringify({ result: [1, argWindow] }), {
        status: 200,
      })
    }

    existing.count += 1
    const ttl = Math.max(1, existing.expiresAt - now)
    return new Response(JSON.stringify({ result: [existing.count, ttl] }), {
      status: 200,
    })
  }

  return {
    fetchImpl: fetchImpl as typeof fetch,
    advanceTime: (ms: number) => {
      now += ms
    },
    getSeenKeys: () => seenKeys,
  }
}

function createMockReq(
  method: string,
  body: unknown,
  headers: Record<string, string> = {},
): VercelRequestLike {
  const raw = JSON.stringify(body)
  const stream = Readable.from([Buffer.from(raw, 'utf8')]) as VercelRequestLike
  stream.method = method
  stream.headers = headers
  return stream
}

function createMockRes() {
  const headers = new Map<string, string>()
  let statusCode = 200
  let rawText = ''

  const res = {
    get statusCode() {
      return statusCode
    },
    set statusCode(code: number) {
      statusCode = code
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      headers.set(
        name.toLowerCase(),
        Array.isArray(value) ? value.join(', ') : String(value),
      )
      return this
    },
    end(chunk?: unknown) {
      if (chunk !== undefined) {
        rawText += String(chunk)
      }
      return this
    },
  } as unknown as ServerResponse

  return {
    res,
    getStatus: () => statusCode,
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    getJson: () => JSON.parse(rawText) as Record<string, unknown>,
  }
}

describe('Trusted IP extraction & SHA-256 hashing', () => {
  it('prioritizes x-vercel-forwarded-for over spoofable x-forwarded-for', () => {
    const req = {
      headers: {
        'x-forwarded-for': '1.1.1.1',
        'x-vercel-forwarded-for': '198.51.100.42, 10.0.0.1',
      },
      socket: { remoteAddress: '127.0.0.1' },
    } as unknown as IncomingMessage

    assert.equal(getClientKey(req), '198.51.100.42')
  })

  it('falls back to socket.remoteAddress and unknown when headers are missing', () => {
    const withSocket = {
      headers: {},
      socket: { remoteAddress: '203.0.113.9' },
    } as unknown as IncomingMessage
    assert.equal(getClientKey(withSocket), '203.0.113.9')

    const missing = { headers: {} } as unknown as IncomingMessage
    assert.equal(getClientKey(missing), 'unknown')
  })

  it('hashes client keys with SHA-256 and never exposes raw IP', () => {
    const rawIp = '198.51.100.42'
    const hashed = hashClientKey(rawIp, 'test-salt')
    assert.ok(hashed.startsWith('rl:analyze:'))
    assert.equal(hashed.includes(rawIp), false)
    assert.equal(hashed, hashClientKey(rawIp, 'test-salt'))
    assert.notEqual(hashed, hashClientKey(rawIp, 'other-salt'))
  })
})

describe('Upstash Redis configuration validation', () => {
  it('rejects missing, malformed, or non-HTTPS Upstash URLs', () => {
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL
    const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN
    try {
      delete process.env.UPSTASH_REDIS_REST_URL
      delete process.env.UPSTASH_REDIS_REST_TOKEN
      assert.equal(resolveUpstashConfig(), null)
      assert.equal(getRateLimitConfigStatus().mode, 'in-memory')

      process.env.UPSTASH_REDIS_REST_URL = 'http://insecure.upstash.io'
      process.env.UPSTASH_REDIS_REST_TOKEN = 'token'
      assert.equal(resolveUpstashConfig(), null)

      process.env.UPSTASH_REDIS_REST_URL = 'not-a-url'
      assert.equal(resolveUpstashConfig(), null)

      process.env.UPSTASH_REDIS_REST_URL = 'https://example.upstash.io/'
      const cfg = resolveUpstashConfig()
      assert.deepEqual(cfg, {
        url: 'https://example.upstash.io',
        token: 'token',
      })
      assert.equal(getRateLimitConfigStatus().mode, 'distributed')
    } finally {
      if (prevUrl !== undefined) {
        process.env.UPSTASH_REDIS_REST_URL = prevUrl
      } else {
        delete process.env.UPSTASH_REDIS_REST_URL
      }
      if (prevToken !== undefined) {
        process.env.UPSTASH_REDIS_REST_TOKEN = prevToken
      } else {
        delete process.env.UPSTASH_REDIS_REST_TOKEN
      }
    }
  })
})

describe('Distributed rate limiter (mocked Upstash REST)', () => {
  it('enforces shared atomic limits across multiple instances, concurrent bursts, and window expiry', async () => {
    const mock = createMockUpstashFetch(10_000)
    const config = { url: 'https://example.upstash.io', token: 'test-token' }

    const instanceA = createDistributedRateLimiter({
      fetchImpl: mock.fetchImpl,
      getUpstashConfig: () => config,
      getOptions: () => ({ maxRequests: 3, windowMs: 10_000 }),
      salt: 'shared-salt',
    })
    const instanceB = createDistributedRateLimiter({
      fetchImpl: mock.fetchImpl,
      getUpstashConfig: () => config,
      getOptions: () => ({ maxRequests: 3, windowMs: 10_000 }),
      salt: 'shared-salt',
    })

    // Concurrent burst across two separate serverless instances
    const burst = await Promise.all([
      instanceA('198.51.100.7'),
      instanceB('198.51.100.7'),
      instanceA('198.51.100.7'),
      instanceB('198.51.100.7'),
    ])

    const allowedCount = burst.filter((r) => r.allowed).length
    const blockedCount = burst.filter((r) => !r.allowed).length
    assert.equal(allowedCount, 3)
    assert.equal(blockedCount, 1)
    assert.ok(burst.every((r) => r.mode === 'distributed'))
    assert.ok(mock.getSeenKeys().every((k) => !k.includes('198.51.100.7')))

    // Advance past 10s window expiry -> resets cleanly
    mock.advanceTime(10_001)
    const afterExpiry = await instanceA('198.51.100.7')
    assert.equal(afterExpiry.allowed, true)
    assert.equal(afterExpiry.remaining, 2)
  })

  it('falls back to in-memory limiter (fail-open) on Redis timeout or outage', async () => {
    const slowFetch = (_url: Parameters<typeof fetch>[0], init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Timed out')
          err.name = 'AbortError'
          reject(err)
        })
      })

    const limiterOnTimeout = createDistributedRateLimiter({
      fetchImpl: slowFetch as typeof fetch,
      timeoutMs: 15,
      getUpstashConfig: () => ({
        url: 'https://example.upstash.io',
        token: 'token',
      }),
      getFailMode: () => 'open',
      fallbackLimiter: createSlidingWindowRateLimiter({
        maxRequests: 2,
        windowMs: 60_000,
      }),
      salt: 's',
    })

    const r1 = await limiterOnTimeout('203.0.113.1')
    assert.equal(r1.allowed, true)
    assert.equal(r1.mode, 'in-memory-fallback')

    const failingFetch = async () => new Response('Internal Error', { status: 500 })
    const limiterOnHttp500 = createDistributedRateLimiter({
      fetchImpl: failingFetch as typeof fetch,
      getUpstashConfig: () => ({
        url: 'https://example.upstash.io',
        token: 'token',
      }),
      getFailMode: () => 'open',
      fallbackLimiter: createSlidingWindowRateLimiter({
        maxRequests: 1,
        windowMs: 60_000,
      }),
      salt: 's',
    })

    const r2 = await limiterOnHttp500('203.0.113.2')
    assert.equal(r2.allowed, true)
    assert.equal(r2.mode, 'in-memory-fallback')
  })

  it('throws RateLimitUnavailableError and returns 503 when RATE_LIMIT_FAIL_MODE=closed', async () => {
    const failingFetch = async () => {
      throw new Error('Redis connection refused')
    }

    const closedLimiter = createDistributedRateLimiter({
      fetchImpl: failingFetch as typeof fetch,
      getUpstashConfig: () => ({
        url: 'https://example.upstash.io',
        token: 'secret-redis-token',
      }),
      getFailMode: () => 'closed',
      salt: 's',
    })

    await assert.rejects(
      () => closedLimiter('203.0.113.5'),
      RateLimitUnavailableError,
    )

    const handler = createAnalyzeHandler({
      resolveProvider: () => null,
      checkRateLimit: closedLimiter,
    })

    const req = createMockReq(
      'POST',
      { language: 'python', code: 'x = 1' },
      { 'content-type': 'application/json' },
    )
    const res = createMockRes()
    await handler(req, res.res)

    assert.equal(res.getStatus(), 503)
    assert.equal(res.getJson().error, 'Service Unavailable')
  })

  it('emits standard X-RateLimit-* and Retry-After headers from createAnalyzeHandler', async () => {
    const mock = createMockUpstashFetch(30_000)
    const limiter = createDistributedRateLimiter({
      fetchImpl: mock.fetchImpl,
      getUpstashConfig: () => ({
        url: 'https://example.upstash.io',
        token: 'token',
      }),
      getOptions: () => ({ maxRequests: 1, windowMs: 30_000 }),
      salt: 's',
    })

    const handler = createAnalyzeHandler({
      resolveProvider: () => null,
      checkRateLimit: limiter,
    })

    const res1 = createMockRes()
    await handler(
      createMockReq(
        'POST',
        { language: 'python', code: 'x = 1' },
        { 'content-type': 'application/json', 'x-vercel-forwarded-for': '198.51.100.9' },
      ),
      res1.res,
    )
    assert.equal(res1.getStatus(), 503)
    assert.equal(res1.getHeader('x-ratelimit-limit'), '1')
    assert.equal(res1.getHeader('x-ratelimit-remaining'), '0')
    assert.equal(res1.getHeader('x-ratelimit-mode'), 'distributed')

    const res2 = createMockRes()
    await handler(
      createMockReq(
        'POST',
        { language: 'python', code: 'x = 1' },
        { 'content-type': 'application/json', 'x-vercel-forwarded-for': '198.51.100.9' },
      ),
      res2.res,
    )
    assert.equal(res2.getStatus(), 429)
    assert.equal(res2.getHeader('retry-after'), '30')
    assert.equal(res2.getHeader('x-ratelimit-mode'), 'distributed')
  })
})
