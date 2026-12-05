import assert from 'node:assert/strict'
import type { ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAnalyzeHandler } from '../api/analyze.ts'
import type { VercelRequestLike } from '../api/_lib/http.ts'
import {
  GEMINI_RESPONSE_SCHEMA,
  GeminiProvider,
  ProviderRateLimitError,
  ProviderUnavailableError,
  type AIAnalysisTelemetry,
} from '../api/_lib/providers/geminiProvider.ts'
import { requestRemoteAnalysis } from '../src/services/analyzeClient.ts'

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
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    getJson: () => JSON.parse(rawText) as Record<string, unknown>,
  }
}

async function withDummyKey<T>(fn: () => Promise<T>): Promise<T> {
  const prev = process.env.GEMINI_API_KEY
  process.env.GEMINI_API_KEY = 'dummy-secret-api-key-never-log'
  try {
    return await fn()
  } finally {
    if (prev !== undefined) {
      process.env.GEMINI_API_KEY = prev
    } else {
      delete process.env.GEMINI_API_KEY
    }
  }
}

describe('Phase 17B: GeminiProvider structured output, confidence & telemetry', () => {
  it('passes GEMINI_RESPONSE_SCHEMA and normalizes present and missing confidence', async () => {
    await withDummyKey(async () => {
      let capturedSchema: unknown
      const telemetryEvents: AIAnalysisTelemetry[] = []

      const provider = new GeminiProvider(
        () => ({
          async generateContent(params) {
            capturedSchema = params.config.responseSchema
            return {
              text: JSON.stringify({
                findings: [
                  {
                    ruleId: 'ai-high-conf',
                    category: 'security',
                    severity: 'high',
                    confidence: 'high',
                    title: 'Hardcoded token',
                    line: 1,
                    column: 1,
                    explanation: 'Token literal found.',
                    suggestedFix: 'Use env var.',
                  },
                  {
                    ruleId: 'ai-default-conf',
                    category: 'quality',
                    severity: 'low',
                    title: 'Consider helper extraction',
                    line: 2,
                    explanation: 'Repeated logic.',
                    suggestedFix: 'Extract function.',
                  },
                ],
              }),
              usageMetadata: {
                promptTokenCount: 120,
                candidatesTokenCount: 64,
              },
            }
          },
        }),
        {
          onTelemetry: (t) => telemetryEvents.push(t),
        },
      )

      const secretSource = 'const SECRET_SNIPPET_MARKER = "super-sensitive-code"\nconst x = 1'
      const findings = await provider.analyze(
        {
          requestId: 'req_17b_1',
          language: 'javascript',
          code: secretSource,
          lineCount: 2,
        },
        new AbortController().signal,
      )

      assert.deepEqual(capturedSchema, GEMINI_RESPONSE_SCHEMA)
      assert.equal(findings.length, 2)
      assert.equal(findings[0].confidence, 'high')
      assert.equal(findings[1].confidence, 'medium')

      assert.equal(telemetryEvents.length, 1)
      const telemetry = telemetryEvents[0]
      assert.equal(telemetry.event, 'ai_analysis_completed')
      assert.equal(telemetry.requestId, 'req_17b_1')
      assert.equal(telemetry.promptTokenCount, 120)
      assert.equal(telemetry.candidatesTokenCount, 64)
      assert.equal(typeof telemetry.latencyMs, 'number')

      const serialized = JSON.stringify(telemetry)
      assert.equal(serialized.includes('dummy-secret-api-key-never-log'), false)
      assert.equal(serialized.includes('SECRET_SNIPPET_MARKER'), false)
      assert.equal(serialized.includes('super-sensitive-code'), false)
    })
  })

  it('initializes default GoogleGenAI client with apiVersion v1beta', async () => {
    await withDummyKey(async () => {
      const originalFetch = globalThis.fetch
      let requestedUrl = ''
      globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
        requestedUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ findings: [] }) }],
                },
              },
            ],
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }) as typeof fetch

      try {
        const provider = new GeminiProvider(undefined, { onTelemetry: () => {} })
        const findings = await provider.analyze(
          {
            requestId: 'req_v1beta',
            language: 'python',
            code: 'x = 1',
            lineCount: 1,
          },
          new AbortController().signal,
        )
        assert.deepEqual(findings, [])
        assert.ok(
          requestedUrl.includes('/v1beta/models/'),
          `Expected v1beta endpoint, got: ${requestedUrl}`,
        )
      } finally {
        globalThis.fetch = originalFetch
      }
    })
  })
})

describe('Phase 17B: Error classification, retry & cancellation', () => {
  it('maps RESOURCE_EXHAUSTED and statusCode 429 without retrying', async () => {
    await withDummyKey(async () => {
      let attemptsResourceExhausted = 0
      const p1 = new GeminiProvider(
        () => ({
          async generateContent() {
            attemptsResourceExhausted += 1
            throw Object.assign(new Error('Quota exceeded: RESOURCE_EXHAUSTED'), {
              code: 'RESOURCE_EXHAUSTED',
            })
          },
        }),
        { retryDelayMs: () => 5, onTelemetry: () => {} },
      )

      await assert.rejects(
        () =>
          p1.analyze(
            { requestId: 'req_re', language: 'python', code: 'x = 1', lineCount: 1 },
            new AbortController().signal,
          ),
        ProviderRateLimitError,
      )
      assert.equal(attemptsResourceExhausted, 1)

      let attempts429 = 0
      const p2 = new GeminiProvider(
        () => ({
          async generateContent() {
            attempts429 += 1
            throw Object.assign(new Error('Too many requests'), { statusCode: 429 })
          },
        }),
        { retryDelayMs: () => 5, onTelemetry: () => {} },
      )

      await assert.rejects(
        () =>
          p2.analyze(
            { requestId: 'req_429', language: 'python', code: 'x = 1', lineCount: 1 },
            new AbortController().signal,
          ),
        ProviderRateLimitError,
      )
      assert.equal(attempts429, 1)
    })
  })

  it('retries transient 503 once and succeeds when second attempt recovers', async () => {
    await withDummyKey(async () => {
      let attempts = 0
      const provider = new GeminiProvider(
        () => ({
          async generateContent() {
            attempts += 1
            if (attempts === 1) {
              throw Object.assign(new Error('Service temporarily unavailable'), {
                statusCode: 503,
              })
            }
            return { text: JSON.stringify({ findings: [] }) }
          },
        }),
        {
          timeoutBudgetMs: 15_000,
          retryDelayMs: () => 5,
          onTelemetry: () => {},
        },
      )

      const findings = await provider.analyze(
        { requestId: 'req_retry_ok', language: 'python', code: 'x = 1', lineCount: 1 },
        new AbortController().signal,
      )
      assert.equal(attempts, 2)
      assert.deepEqual(findings, [])
    })
  })

  it('throws ProviderUnavailableError and maps to HTTP 503 when retry also fails', async () => {
    await withDummyKey(async () => {
      let attempts = 0
      const provider = new GeminiProvider(
        () => ({
          async generateContent() {
            attempts += 1
            throw Object.assign(new Error('Upstream 503 overload'), { status: 503 })
          },
        }),
        {
          timeoutBudgetMs: 15_000,
          retryDelayMs: () => 5,
          onTelemetry: () => {},
        },
      )

      await assert.rejects(
        () =>
          provider.analyze(
            { requestId: 'req_unavail', language: 'python', code: 'x = 1', lineCount: 1 },
            new AbortController().signal,
          ),
        ProviderUnavailableError,
      )
      assert.equal(attempts, 2)

      attempts = 0
      const handler = createAnalyzeHandler({
        resolveProvider: () => provider,
        checkRateLimit: () => ({
          allowed: true,
          limit: 20,
          remaining: 19,
          resetEpochSeconds: 9999999999,
          retryAfterSeconds: 0,
          mode: 'in-memory',
        }),
      })

      const req = createMockReq('POST', { language: 'python', code: 'x = 1' })
      const mockRes = createMockRes()
      await handler(req, mockRes.res)

      assert.equal(attempts, 2)
      assert.equal(mockRes.getStatus(), 503)
      const json = mockRes.getJson()
      assert.equal(json.error, 'Service Unavailable')
      assert.equal(String(json.message).includes('Upstream 503 overload'), false)
    })
  })

  it('cancels retry cleanly on AbortSignal without making duplicate requests', async () => {
    await withDummyKey(async () => {
      let attempts = 0
      const controller = new AbortController()
      const provider = new GeminiProvider(
        () => ({
          async generateContent() {
            attempts += 1
            setTimeout(() => controller.abort(), 5)
            throw Object.assign(new Error('Transient 503'), { status: 503 })
          },
        }),
        {
          timeoutBudgetMs: 15_000,
          retryDelayMs: () => 100,
          onTelemetry: () => {},
        },
      )

      await assert.rejects(
        () =>
          provider.analyze(
            { requestId: 'req_abort', language: 'python', code: 'x = 1', lineCount: 1 },
            controller.signal,
          ),
        (err: unknown) => err instanceof Error && err.name === 'AbortError',
      )
      assert.equal(attempts, 1)
    })
  })
})

describe('Phase 17B: Client/server timeout alignment & confidence pass-through', () => {
  it('defaults AI finding confidence to medium when omitted and preserves explicit values', async () => {
    const outcome = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      {
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              language: 'python',
              status: 'completed',
              statusMessage: 'Done',
              analyzedLines: 1,
              analyzedAt: '2026-12-04T00:00:00.000Z',
              counts: { bugs: 0, security: 1, quality: 1, suggestions: 0 },
              findings: [
                {
                  id: 'f1',
                  ruleId: 'r1',
                  category: 'security',
                  severity: 'high',
                  confidence: 'low',
                  title: 'Low conf AI finding',
                  line: 1,
                  column: 1,
                  snippet: 'x = 1',
                  explanation: 'Exp',
                  suggestedFix: 'Fix',
                  source: 'ai',
                },
                {
                  id: 'f2',
                  ruleId: 'r2',
                  category: 'quality',
                  severity: 'low',
                  title: 'Missing conf AI finding',
                  line: 1,
                  column: null,
                  snippet: 'x = 1',
                  explanation: 'Exp',
                  suggestedFix: 'Fix',
                  source: 'ai',
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      },
    )

    assert.equal(outcome.ok, true)
    if (outcome.ok) {
      assert.equal(outcome.report.findings[0].confidence, 'low')
      assert.equal(outcome.report.findings[1].confidence, 'medium')
    }
  })

  it('returns 504 on server timeout while client allows >15s when using default timeout', async () => {
    const handler = createAnalyzeHandler({
      timeoutMs: 20,
      resolveProvider: () => ({
        name: 'gemini',
        isConfigured: () => true,
        getModel: () => 'gemini-2.5-flash',
        analyze: (_input, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              const err = new Error('Aborted')
              err.name = 'AbortError'
              reject(err)
            })
          }),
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

    const req = createMockReq('POST', { language: 'python', code: 'x = 1' })
    const mockRes = createMockRes()
    await handler(req, mockRes.res)
    assert.equal(mockRes.getStatus(), 504)
  })
})
