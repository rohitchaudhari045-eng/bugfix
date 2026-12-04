import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import type { ServerResponse } from 'node:http'
import { describe, it } from 'node:test'
import analyzeHandler from '../api/analyze.ts'
import healthHandler from '../api/health.ts'
import type { VercelRequestLike } from '../api/_lib/http.ts'
import {
  checkBackendHealth,
  requestRemoteAnalysis,
} from '../src/services/analyzeClient.ts'

function createMockReq(
  method: string,
  rawBody?: string,
): VercelRequestLike {
  const stream = Readable.from(
    rawBody !== undefined ? [Buffer.from(rawBody, 'utf8')] : [],
  ) as VercelRequestLike
  stream.method = method
  return stream
}

function createMockRes(): {
  res: ServerResponse
  getStatus: () => number
  getHeader: (name: string) => string | undefined
  getJson: () => Record<string, unknown>
} {
  const headers = new Map<string, string>()
  let statusCode = 200
  let rawText = ''

  const mock = {
    get statusCode() {
      return statusCode
    },
    set statusCode(code: number) {
      statusCode = code
    },
    setHeader(name: string, value: string | number | readonly string[]) {
      headers.set(name.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value))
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
    res: mock,
    getStatus: () => statusCode,
    getHeader: (name: string) => headers.get(name.toLowerCase()),
    getJson: () => JSON.parse(rawText) as Record<string, unknown>,
  }
}

describe('GET /api/health', () => {
  it('returns 200 ok and provider readiness without exposing secrets', async () => {
    const req = createMockReq('GET')
    const { res, getStatus, getJson, getHeader } = createMockRes()

    await healthHandler(req, res)

    assert.equal(getStatus(), 200)
    assert.equal(getHeader('cache-control'), 'no-store')
    const body = getJson()
    assert.equal(body.status, 'ok')
    assert.deepEqual(body.supportedLanguages, ['python', 'javascript'])
    assert.deepEqual(body.unsupportedLanguages, ['java', 'cpp'])
    assert.deepEqual(body.ai, { provider: 'none', configured: false })
  })

  it('rejects non-GET methods with 405', async () => {
    const req = createMockReq('POST')
    const { res, getStatus, getHeader } = createMockRes()

    await healthHandler(req, res)

    assert.equal(getStatus(), 405)
    assert.equal(getHeader('allow'), 'GET')
  })
})

describe('POST /api/analyze', () => {
  it('rejects non-POST methods with 405', async () => {
    const req = createMockReq('GET')
    const { res, getStatus, getHeader } = createMockRes()

    await analyzeHandler(req, res)

    assert.equal(getStatus(), 405)
    assert.equal(getHeader('allow'), 'POST')
  })

  it('returns 400 for malformed JSON', async () => {
    const req = createMockReq('POST', '{bad-json')
    const { res, getStatus, getJson } = createMockRes()

    await analyzeHandler(req, res)

    assert.equal(getStatus(), 400)
    assert.equal(getJson().error, 'Bad Request')
  })

  it('returns 413 when payload exceeds 128 KB', async () => {
    const oversized = JSON.stringify({
      language: 'python',
      code: 'a'.repeat(132 * 1024),
    })
    const req = createMockReq('POST', oversized)
    const { res, getStatus, getJson } = createMockRes()

    await analyzeHandler(req, res)

    assert.equal(getStatus(), 413)
    assert.equal(getJson().error, 'Payload Too Large')
  })

  it('returns 400 Validation Error for invalid language or empty code', async () => {
    const req = createMockReq(
      'POST',
      JSON.stringify({ language: 'ruby', code: '' }),
    )
    const { res, getStatus, getJson } = createMockRes()

    await analyzeHandler(req, res)

    assert.equal(getStatus(), 400)
    const body = getJson()
    assert.equal(body.error, 'Validation Error')
    assert.ok(Array.isArray(body.issues) && body.issues.length >= 1)
  })

  it('returns 200 status: unsupported with empty findings for Java and C++', async () => {
    for (const language of ['java', 'cpp'] as const) {
      const req = createMockReq(
        'POST',
        JSON.stringify({ language, code: 'int main() { return 0; }' }),
      )
      const { res, getStatus, getJson } = createMockRes()

      await analyzeHandler(req, res)

      assert.equal(getStatus(), 200)
      const body = getJson()
      assert.equal(body.language, language)
      assert.equal(body.status, 'unsupported')
      assert.deepEqual(body.findings, [])
      assert.deepEqual(body.counts, {
        bugs: 0,
        security: 0,
        quality: 0,
        suggestions: 0,
      })
    }
  })

  it('returns 503 Service Unavailable when no AI provider is configured', async () => {
    const req = createMockReq(
      'POST',
      JSON.stringify({ language: 'python', code: 'print(1)' }),
    )
    const { res, getStatus, getJson } = createMockRes()

    await analyzeHandler(req, res)

    assert.equal(getStatus(), 503)
    const body = getJson()
    assert.equal(body.error, 'Service Unavailable')
    assert.deepEqual(body.ai, { provider: 'none', configured: false })
  })
})

describe('Frontend analyzeClient graceful degradation', () => {
  it('handles 501, 503, 504, and 429 responses without throwing', async () => {
    for (const [status, expectedReason] of [
      [501, 'not_implemented'],
      [503, 'unconfigured'],
      [504, 'timeout'],
      [429, 'rate_limited'],
    ] as const) {
      const mockFetch = async () =>
        new Response(JSON.stringify({ error: 'test' }), { status })

      const outcome = await requestRemoteAnalysis(
        { language: 'python', code: 'x = 1' },
        { fetchImpl: mockFetch as typeof fetch },
      )

      assert.equal(outcome.ok, false)
      if (!outcome.ok) {
        assert.equal(outcome.reason, expectedReason)
        assert.equal(outcome.statusCode, status)
      }
    }
  })

  it('validates valid /api/analyze responses and preserves AI confidence fallback', async () => {
    const validPayload = {
      language: 'python',
      status: 'completed',
      statusMessage: 'Done',
      analyzedLines: 2,
      analyzedAt: '2026-12-04T00:00:00.000Z',
      counts: { bugs: 1, security: 0, quality: 0, suggestions: 0 },
      findings: [
        {
          id: 'ai-1',
          ruleId: 'ai-null',
          category: 'bugs',
          severity: 'high',
          title: 'Possible bug',
          line: 1,
          column: null,
          snippet: 'x = 1',
          explanation: 'Details',
          suggestedFix: 'Fix it',
          source: 'ai',
        },
      ],
    }

    const outcome = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      {
        fetchImpl: (async () =>
          new Response(JSON.stringify(validPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch,
      },
    )

    assert.equal(outcome.ok, true)
    if (outcome.ok) {
      assert.equal(outcome.report.findings.length, 1)
      assert.equal(outcome.report.findings[0].confidence, 'medium')
    }
  })

  it('rejects malformed JSON and invalid /api/analyze payloads as invalid_response', async () => {
    const malformedOutcome = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      {
        fetchImpl: (async () =>
          new Response('{not-valid-json', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch,
      },
    )
    assert.equal(malformedOutcome.ok, false)
    if (!malformedOutcome.ok) {
      assert.equal(malformedOutcome.reason, 'invalid_response')
    }

    const baseFinding = {
      id: 'f1',
      ruleId: 'r1',
      category: 'bugs',
      severity: 'high',
      confidence: 'high',
      title: 'Title',
      line: 1,
      column: 1,
      snippet: 'x = 1',
      explanation: 'Exp',
      suggestedFix: 'Fix',
      source: 'ai',
    }

    const basePayload = {
      language: 'python',
      status: 'completed',
      analyzedLines: 1,
      counts: { bugs: 1, security: 0, quality: 0, suggestions: 0 },
      findings: [baseFinding],
    }

    const invalidPayloads: unknown[] = [
      { ...basePayload, findings: [{ ...baseFinding, category: 'unknown' }] },
      { ...basePayload, findings: [{ ...baseFinding, severity: 'blocker' }] },
      { ...basePayload, findings: [{ ...baseFinding, source: 'llm' }] },
      { ...basePayload, findings: [{ ...baseFinding, confidence: 'certain' }] },
      { ...basePayload, findings: [{ ...baseFinding, title: '' }] },
      { ...basePayload, findings: [{ ...baseFinding, suggestedFix: '   ' }] },
      { ...basePayload, findings: [{ ...baseFinding, line: 0 }] },
      { ...basePayload, findings: [{ ...baseFinding, column: 0 }] },
      { ...basePayload, counts: { bugs: -1, security: 0, quality: 0, suggestions: 0 } },
      { ...basePayload, counts: { bugs: 1, security: 0, quality: 0 } },
      { ...basePayload, analyzedLines: -1 },
      { ...basePayload, statusMessage: '' },
      { ...basePayload, statusMessage: '   ' },
      { ...basePayload, statusMessage: 123 },
      { ...basePayload, analyzedAt: '' },
      { ...basePayload, analyzedAt: '   ' },
      { ...basePayload, analyzedAt: 456 },
    ]

    for (const payload of invalidPayloads) {
      const outcome = await requestRemoteAnalysis(
        { language: 'python', code: 'x = 1' },
        {
          fetchImpl: (async () =>
            new Response(JSON.stringify(payload), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })) as typeof fetch,
        },
      )
      assert.equal(outcome.ok, false)
      if (!outcome.ok) {
        assert.equal(outcome.reason, 'invalid_response')
      }
    }
  })

  it('accepts missing statusMessage and analyzedAt using fallbacks and accepts valid non-empty values', async () => {
    const minimalPayload = {
      language: 'python',
      status: 'completed',
      counts: { bugs: 0, security: 0, quality: 0, suggestions: 0 },
      findings: [],
    }

    const minimalOutcome = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      {
        fetchImpl: (async () =>
          new Response(JSON.stringify(minimalPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch,
      },
    )
    assert.equal(minimalOutcome.ok, true)
    if (minimalOutcome.ok) {
      assert.equal(minimalOutcome.report.statusMessage, 'Analysis completed.')
      assert.ok(minimalOutcome.report.analyzedAt.length > 0)
    }

    const explicitPayload = {
      ...minimalPayload,
      statusMessage: 'Custom completion message',
      analyzedAt: '2026-12-04T12:00:00.000Z',
    }

    const explicitOutcome = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      {
        fetchImpl: (async () =>
          new Response(JSON.stringify(explicitPayload), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })) as typeof fetch,
      },
    )
    assert.equal(explicitOutcome.ok, true)
    if (explicitOutcome.ok) {
      assert.equal(explicitOutcome.report.statusMessage, 'Custom completion message')
      assert.equal(explicitOutcome.report.analyzedAt, '2026-12-04T12:00:00.000Z')
    }
  })

  it('classifies network failures in requestRemoteAnalysis as unavailable', async () => {
    const failingFetch = async () => {
      throw new Error('ECONNREFUSED')
    }

    const outcome = await requestRemoteAnalysis(
      { language: 'python', code: 'x = 1' },
      { fetchImpl: failingFetch as typeof fetch },
    )
    assert.equal(outcome.ok, false)
    if (!outcome.ok) {
      assert.equal(outcome.reason, 'unavailable')
    }
  })

  it('handles request timeouts gracefully', async () => {
    const slowFetch = (_input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('The operation was aborted.')
          err.name = 'AbortError'
          reject(err)
        })
      })

    const outcome = await requestRemoteAnalysis(
      { language: 'javascript', code: 'const x = 1;' },
      { fetchImpl: slowFetch as typeof fetch, timeoutMs: 15 },
    )

    assert.equal(outcome.ok, false)
    if (!outcome.ok) {
      assert.equal(outcome.reason, 'timeout')
    }
  })

  it('checkBackendHealth returns unreachable on network failure', async () => {
    const failingFetch = async () => {
      throw new Error('ECONNREFUSED')
    }

    const health = await checkBackendHealth(failingFetch as typeof fetch, 50)
    assert.deepEqual(health, {
      reachable: false,
      aiConfigured: false,
      provider: 'none',
    })
  })
})
