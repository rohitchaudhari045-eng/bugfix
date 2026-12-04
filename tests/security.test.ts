import assert from 'node:assert/strict'
import type { ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAnalyzeHandler } from '../api/analyze.ts'
import {
  PayloadTooLargeError,
  readJsonBody,
  type VercelRequestLike,
} from '../api/_lib/http.ts'
import { createSlidingWindowRateLimiter } from '../api/_lib/rateLimit.ts'

function createMockReq(
  method: string,
  body: unknown,
  headers: Record<string, string> = {},
): VercelRequestLike {
  const raw = typeof body === 'string' ? body : JSON.stringify(body)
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
    getRawText: () => rawText,
    getJson: () => JSON.parse(rawText) as Record<string, unknown>,
  }
}

describe('API Security & Rate Limiting', () => {
  it('enforces per-client sliding-window rate limit and recovers after window', async () => {
    const limiter = createSlidingWindowRateLimiter({
      maxRequests: 2,
      windowMs: 10_000,
    })

    let now = 1_000_000
    const handler = createAnalyzeHandler({
      resolveProvider: () => null,
      checkRateLimit: (key) => limiter(key, now),
    })

    const makeClientReq = () =>
      createMockReq(
        'POST',
        { language: 'python', code: 'x = 1' },
        { 'x-forwarded-for': '203.0.113.10', 'content-type': 'application/json' },
      )

    const r1 = createMockRes()
    await handler(makeClientReq(), r1.res)
    assert.equal(r1.getStatus(), 503)
    assert.equal(r1.getHeader('x-ratelimit-remaining'), '1')

    const r2 = createMockRes()
    await handler(makeClientReq(), r2.res)
    assert.equal(r2.getStatus(), 503)
    assert.equal(r2.getHeader('x-ratelimit-remaining'), '0')

    const r3 = createMockRes()
    await handler(makeClientReq(), r3.res)
    assert.equal(r3.getStatus(), 429)
    assert.equal(r3.getHeader('retry-after'), '10')
    assert.equal(r3.getJson().error, 'Too Many Requests')

    // Advance past 10s window
    now += 10_001
    const r4 = createMockRes()
    await handler(makeClientReq(), r4.res)
    assert.equal(r4.getStatus(), 503)
  })

  it('rejects non-JSON Content-Type with 415 Unsupported Media Type', async () => {
    const handler = createAnalyzeHandler({ resolveProvider: () => null })
    const req = createMockReq(
      'POST',
      'language=python&code=x=1',
      { 'content-type': 'application/x-www-form-urlencoded' },
    )
    const res = createMockRes()

    await handler(req, res.res)
    assert.equal(res.getStatus(), 415)
    assert.equal(res.getJson().error, 'Unsupported Media Type')
  })

  it('enforces 128 KB limit on pre-parsed req.body payloads', async () => {
    const oversizedReq = {
      body: { language: 'python', code: 'a'.repeat(132 * 1024) },
    } as unknown as VercelRequestLike

    await assert.rejects(() => readJsonBody(oversizedReq), PayloadTooLargeError)
  })

  it('sanitizes provider errors and never leaks secrets or submitted code', async () => {
    const secretMarker = 'FAKE_SECRET_DO_NOT_LEAK_9988'
    const submittedCode = 'password = "user_private_snippet_123"'

    const handler = createAnalyzeHandler({
      resolveProvider: () => ({
        name: 'gemini',
        isConfigured: () => true,
        getModel: () => 'gemini-2.5-flash',
        async analyze() {
          throw new Error(`SDK failure with key=${secretMarker} and code=${submittedCode}`)
        },
      }),
    })

    const req = createMockReq(
      'POST',
      { language: 'python', code: submittedCode },
      { 'content-type': 'application/json' },
    )
    const res = createMockRes()

    await handler(req, res.res)
    assert.equal(res.getStatus(), 502)
    assert.equal(res.getHeader('referrer-policy'), 'no-referrer')
    assert.equal(res.getRawText().includes(secretMarker), false)
    assert.equal(res.getRawText().includes(submittedCode), false)
  })
})
