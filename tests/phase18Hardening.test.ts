import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAnalyzeHandler } from '../api/analyze.ts'
import type { VercelRequestLike } from '../api/_lib/http.ts'
import {
  checkBackendHealth,
  getCachedBackendHealth,
  getGlobalEngineStatus,
  requestRemoteAnalysis,
  resetBackendHealthCache,
} from '../src/services/analyzeClient.ts'

function createMockReq(method: string, body: unknown): VercelRequestLike {
  const raw = JSON.stringify(body)
  const stream = Readable.from([Buffer.from(raw, 'utf8')]) as VercelRequestLike
  stream.method = method
  stream.headers = { 'content-type': 'application/json' }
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
    getJson: () => JSON.parse(rawText) as Record<string, unknown>,
  }
}

describe('Hardening: Health check timeout, caching & deduplication', () => {
  it('handles health timeout cleanly and does not cache unreachable health responses', async () => {
    resetBackendHealthCache()
    let calls = 0
    const flakeyFetch = (async () => {
      calls += 1
      if (calls === 1) {
        throw new Error('ECONNREFUSED')
      }
      return new Response(
        JSON.stringify({ ai: { provider: 'gemini', configured: true } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const first = await getCachedBackendHealth({ fetchImpl: flakeyFetch })
    assert.deepEqual(first, {
      reachable: false,
      aiConfigured: false,
      provider: 'none',
    })

    const second = await getCachedBackendHealth({ fetchImpl: flakeyFetch })
    assert.equal(calls, 2)
    assert.deepEqual(second, {
      reachable: true,
      aiConfigured: true,
      provider: 'gemini',
    })

    // Reachable health response IS cached
    const third = await getCachedBackendHealth({ fetchImpl: flakeyFetch })
    assert.equal(calls, 2)
    assert.deepEqual(third, second)
  })

  it('prevents duplicate simultaneous in-flight health requests', async () => {
    resetBackendHealthCache()
    let calls = 0
    const slowFetch = (async () => {
      calls += 1
      await new Promise((r) => setTimeout(r, 15))
      return new Response(
        JSON.stringify({ ai: { provider: 'none', configured: false } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as typeof fetch

    const [a, b] = await Promise.all([
      getCachedBackendHealth({ fetchImpl: slowFetch }),
      getCachedBackendHealth({ fetchImpl: slowFetch }),
    ])

    assert.equal(calls, 1)
    assert.deepEqual(a, b)
  })

  it('returns unreachable on checkBackendHealth timeout', async () => {
    const abortingFetch = ((_url: Parameters<typeof fetch>[0], init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted')
          err.name = 'AbortError'
          reject(err)
        })
      })) as typeof fetch

    const status = await checkBackendHealth(abortingFetch, 10)
    assert.deepEqual(status, {
      reachable: false,
      aiConfigured: false,
      provider: 'none',
    })
  })
})

describe('Hardening: Dynamic engine status & HTTP 502/403/404 mappings', () => {
  it('computes honest global engine status badges without false AI claims', () => {
    assert.equal(getGlobalEngineStatus(null, true).label, 'Checking Engine…')
    assert.equal(
      getGlobalEngineStatus({ reachable: false, aiConfigured: false, provider: 'none' }).label,
      'Local Static Engine',
    )
    assert.equal(
      getGlobalEngineStatus({ reachable: true, aiConfigured: false, provider: 'none' }).label,
      'Local Static Engine',
    )
    const active = getGlobalEngineStatus({
      reachable: true,
      aiConfigured: true,
      provider: 'gemini',
    })
    assert.equal(active.label, 'Hybrid AI + Static')
    assert.equal(active.isAiActive, true)
  })

  it('maps HTTP 502 to invalid_response and 403/404 safely without leaking internals', async () => {
    const res502 = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      {
        fetchImpl: (async () =>
          new Response(JSON.stringify({ error: 'Bad Gateway' }), { status: 502 })) as typeof fetch,
      },
    )
    assert.equal(res502.ok, false)
    if (!res502.ok) {
      assert.equal(res502.reason, 'invalid_response')
      assert.equal(res502.statusCode, 502)
    }

    for (const status of [403, 404]) {
      const outcome = await requestRemoteAnalysis(
        { language: 'python', code: 'x = 1' },
        {
          fetchImpl: (async () =>
            new Response(JSON.stringify({ error: 'Upstream error' }), { status })) as typeof fetch,
        },
      )
      assert.equal(outcome.ok, false)
      if (!outcome.ok) {
        assert.equal(outcome.reason, 'unavailable')
        assert.equal(outcome.statusCode, status)
      }
    }
  })

  it('logs sanitized ai_provider_error metadata on ApiError 404 without secrets or code', async () => {
    const logs: string[] = []
    const origError = console.error
    console.error = (...args: unknown[]) => {
      logs.push(args.map(String).join(' '))
    }

    try {
      const handler = createAnalyzeHandler({
        resolveProvider: () => ({
          name: 'gemini',
          isConfigured: () => true,
          getModel: () => 'gemini-3.5-flash-lite',
          analyze: async () => {
            throw Object.assign(new Error('Model not found with key AIzaSySecretValue'), {
              name: 'ApiError',
              status: 404,
            })
          },
        }),
        checkRateLimit: () => ({
          allowed: true,
          limit: 20,
          remaining: 19,
          resetEpochSeconds: 9999999999,
          retryAfterSeconds: 0,
          mode: 'in-memory',
        }),
      })

      const req = createMockReq('POST', {
        language: 'python',
        code: 'SECRET_USER_CODE = "do-not-log"',
      })
      const mockRes = createMockRes()
      await handler(req, mockRes.res)

      assert.equal(mockRes.getStatus(), 502)
      assert.equal(logs.length, 1)
      const parsed = JSON.parse(logs[0]) as Record<string, unknown>
      assert.equal(parsed.event, 'ai_provider_error')
      assert.equal(parsed.errorName, 'ApiError')
      assert.equal(parsed.status, 404)
      assert.equal(logs[0].includes('AIzaSySecretValue'), false)
      assert.equal(logs[0].includes('SECRET_USER_CODE'), false)
    } finally {
      console.error = origError
    }
  })
})

describe('Hardening: Mobile navigation accessibility attributes', () => {
  it('verifies Escape handler in Sidebar and aria-expanded/aria-controls in TopBar', () => {
    const sidebarSrc = readFileSync('src/components/Sidebar.tsx', 'utf8')
    const topbarSrc = readFileSync('src/components/TopBar.tsx', 'utf8')
    const analyzerSrc = readFileSync('src/components/CodeAnalyzerView.tsx', 'utf8')

    assert.ok(sidebarSrc.includes("event.key === 'Escape'"))
    assert.ok(sidebarSrc.includes('id="primary-sidebar"'))
    assert.ok(topbarSrc.includes('aria-expanded={isMobileMenuOpen}'))
    assert.ok(topbarSrc.includes('aria-controls="primary-sidebar"'))
    assert.ok(analyzerSrc.includes('await getCachedBackendHealth()'))
  })
})
