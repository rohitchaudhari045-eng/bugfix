import assert from 'node:assert/strict'
import type { ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { describe, it } from 'node:test'
import { createAnalyzeHandler } from '../api/analyze.ts'
import type { VercelRequestLike } from '../api/_lib/http.ts'
import {
  GeminiProvider,
  ProviderInvalidOutputError,
  ProviderRateLimitError,
} from '../api/_lib/providers/geminiProvider.ts'
import {
  getAIProviderStatus,
  resolveAIProvider,
} from '../api/_lib/providers/registry.ts'
import type { AIAnalysisProvider } from '../api/_lib/providers/types.ts'
import { mergeHybridReport } from '../src/engine/hybridMerger.ts'
import { analyzeCodeLocally } from '../src/engine/staticAnalyzer.ts'
import type { AnalysisReport } from '../src/types/codeguard.ts'

function createMockReq(method: string, body: unknown): VercelRequestLike {
  const raw = JSON.stringify(body)
  const stream = Readable.from([Buffer.from(raw, 'utf8')]) as VercelRequestLike
  stream.method = method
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

describe('GeminiProvider adapter (mocked SDK client)', () => {
  it('reports unconfigured when GEMINI_API_KEY is missing', async () => {
    const prev = process.env.GEMINI_API_KEY
    delete process.env.GEMINI_API_KEY
    try {
      const provider = new GeminiProvider()
      assert.equal(provider.isConfigured(), false)
      await assert.rejects(
        () =>
          provider.analyze(
            {
              requestId: 'req_1',
              language: 'python',
              code: 'x = 1',
              lineCount: 1,
            },
            new AbortController().signal,
          ),
        /GEMINI_API_KEY is not configured/,
      )
    } finally {
      if (prev !== undefined) {
        process.env.GEMINI_API_KEY = prev
      }
    }
  })

  it('normalizes valid Gemini JSON output and clamps line numbers', async () => {
    const prev = process.env.GEMINI_API_KEY
    process.env.GEMINI_API_KEY = 'test-only-dummy-value'
    try {
      const provider = new GeminiProvider(() => ({
        async generateContent() {
          return {
            text: JSON.stringify({
              findings: [
                {
                  ruleId: 'ai-sql-concat',
                  category: 'security',
                  severity: 'high',
                  title: 'Potential SQL string concatenation',
                  line: 99,
                  column: 5,
                  explanation: 'Building SQL via string concatenation risks injection.',
                  suggestedFix: 'Use parameterized queries.',
                },
              ],
            }),
          }
        },
      }))

      assert.equal(provider.isConfigured(), true)
      const findings = await provider.analyze(
        {
          requestId: 'req_2',
          language: 'python',
          code: 'query = "SELECT * FROM users WHERE id=" + user_id',
          lineCount: 1,
        },
        new AbortController().signal,
      )

      assert.equal(findings.length, 1)
      assert.equal(findings[0].line, 1)
      assert.equal(findings[0].column, 5)
      assert.equal(findings[0].source, 'ai')
      assert.ok(findings[0].snippet.includes('SELECT * FROM users'))
    } finally {
      if (prev !== undefined) {
        process.env.GEMINI_API_KEY = prev
      } else {
        delete process.env.GEMINI_API_KEY
      }
    }
  })

  it('throws ProviderInvalidOutputError on malformed or invalid schema output', async () => {
    const prev = process.env.GEMINI_API_KEY
    process.env.GEMINI_API_KEY = 'test-only-dummy-value'
    try {
      const nonJsonProvider = new GeminiProvider(() => ({
        async generateContent() {
          return { text: 'not-json' }
        },
      }))

      await assert.rejects(
        () =>
          nonJsonProvider.analyze(
            {
              requestId: 'req_3',
              language: 'javascript',
              code: 'const x = 1;',
              lineCount: 1,
            },
            new AbortController().signal,
          ),
        ProviderInvalidOutputError,
      )

      const badSchemaProvider = new GeminiProvider(() => ({
        async generateContent() {
          return {
            text: JSON.stringify({
              findings: [{ ruleId: 'x', severity: 'bogus-severity' }],
            }),
          }
        },
      }))

      await assert.rejects(
        () =>
          badSchemaProvider.analyze(
            {
              requestId: 'req_4',
              language: 'javascript',
              code: 'const x = 1;',
              lineCount: 1,
            },
            new AbortController().signal,
          ),
        ProviderInvalidOutputError,
      )
    } finally {
      if (prev !== undefined) {
        process.env.GEMINI_API_KEY = prev
      } else {
        delete process.env.GEMINI_API_KEY
      }
    }
  })

  it('maps upstream 429 to ProviderRateLimitError', async () => {
    const prev = process.env.GEMINI_API_KEY
    process.env.GEMINI_API_KEY = 'test-only-dummy-value'
    try {
      const provider = new GeminiProvider(() => ({
        async generateContent() {
          const err = new Error('Resource exhausted: 429') as Error & {
            status: number
          }
          err.status = 429
          throw err
        },
      }))

      await assert.rejects(
        () =>
          provider.analyze(
            {
              requestId: 'req_5',
              language: 'python',
              code: 'x = 1',
              lineCount: 1,
            },
            new AbortController().signal,
          ),
        ProviderRateLimitError,
      )
    } finally {
      if (prev !== undefined) {
        process.env.GEMINI_API_KEY = prev
      } else {
        delete process.env.GEMINI_API_KEY
      }
    }
  })
})

describe('createAnalyzeHandler with mocked AIAnalysisProvider', () => {
  it('returns 200 normalized payload for valid provider response', async () => {
    const mockProvider: AIAnalysisProvider = {
      name: 'gemini',
      isConfigured: () => true,
      getModel: () => 'gemini-2.5-flash',
      async analyze() {
        return [
          {
            id: 'ai-readability-L1-1',
            ruleId: 'ai-readability',
            category: 'suggestions',
            severity: 'info',
            title: 'Consider adding docstring',
            line: 1,
            column: 1,
            snippet: 'def add(a: int, b: int) -> int:',
            explanation: 'Docstrings clarify expected inputs and return values.',
            suggestedFix: 'Add a concise docstring below the signature.',
            source: 'ai',
          },
        ]
      },
    }

    const handler = createAnalyzeHandler({ resolveProvider: () => mockProvider })
    const req = createMockReq('POST', {
      language: 'python',
      code: 'def add(a: int, b: int) -> int:\n    return a + b',
    })
    const { res, getStatus, getJson } = createMockRes()

    await handler(req, res)

    assert.equal(getStatus(), 200)
    const body = getJson()
    assert.equal(body.status, 'completed')
    assert.equal(body.source, 'ai')
    assert.deepEqual(body.counts, {
      bugs: 0,
      security: 0,
      quality: 0,
      suggestions: 1,
    })
  })

  it('returns 429 on ProviderRateLimitError, 502 on provider error, and 504 on timeout', async () => {
    const rateLimitedHandler = createAnalyzeHandler({
      resolveProvider: () => ({
        name: 'gemini',
        isConfigured: () => true,
        getModel: () => 'gemini-2.5-flash',
        async analyze() {
          throw new ProviderRateLimitError()
        },
      }),
    })
    const res429 = createMockRes()
    await rateLimitedHandler(
      createMockReq('POST', { language: 'python', code: 'x = 1' }),
      res429.res,
    )
    assert.equal(res429.getStatus(), 429)
    assert.equal(res429.getHeader('retry-after'), '30')

    const errorHandler = createAnalyzeHandler({
      resolveProvider: () => ({
        name: 'gemini',
        isConfigured: () => true,
        getModel: () => 'gemini-2.5-flash',
        async analyze() {
          throw new Error('Unexpected upstream failure')
        },
      }),
    })
    const res502 = createMockRes()
    await errorHandler(
      createMockReq('POST', { language: 'python', code: 'x = 1' }),
      res502.res,
    )
    assert.equal(res502.getStatus(), 502)

    const timeoutHandler = createAnalyzeHandler({
      timeoutMs: 10,
      resolveProvider: () => ({
        name: 'gemini',
        isConfigured: () => true,
        getModel: () => 'gemini-2.5-flash',
        async analyze(_input, signal) {
          return new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              const err = new Error('Aborted')
              err.name = 'AbortError'
              reject(err)
            })
          })
        },
      }),
    })
    const res504 = createMockRes()
    await timeoutHandler(
      createMockReq('POST', { language: 'python', code: 'x = 1' }),
      res504.res,
    )
    assert.equal(res504.getStatus(), 504)
  })
})

describe('mergeHybridReport deduplication & static-first preservation', () => {
  it('preserves all static findings, deduplicates identical AI findings, and keeps unique AI findings', () => {
    const staticReport = analyzeCodeLocally(
      'javascript',
      'var result = eval(value);',
    )

    const aiReport: AnalysisReport = {
      language: 'javascript',
      status: 'completed',
      statusMessage: 'AI done',
      analyzedLines: 1,
      analyzedAt: '2026-12-04T18:20:00.000Z',
      counts: { bugs: 0, security: 1, quality: 0, suggestions: 1 },
      findings: [
        {
          id: 'ai-dup-1',
          ruleId: 'js-eval-function',
          category: 'security',
          severity: 'critical',
          title: 'Dynamic code execution (eval / new Function)',
          line: 1,
          snippet: 'var result = eval(value);',
          explanation: 'Duplicate of static eval finding.',
          suggestion: 'Use JSON.parse().',
          source: 'ai',
        },
        {
          id: 'ai-unique-1',
          ruleId: 'ai-input-validation',
          category: 'suggestions',
          severity: 'low',
          title: 'Validate input type before parsing',
          line: 1,
          column: 19,
          snippet: 'var result = eval(value);',
          explanation: 'Ensure value is a string before parsing.',
          suggestion: 'Check typeof value === "string".',
          source: 'ai',
        },
      ],
    }

    const merged = mergeHybridReport(staticReport, aiReport)
    assert.equal(merged.status, 'completed')
    // Static had 2 findings (js-eval-function + js-var-declaration) + 1 unique AI finding = 3
    assert.equal(merged.findings.length, 3)
    assert.equal(
      merged.findings.filter((f) => f.source === 'static').length,
      2,
    )
    assert.equal(merged.findings.filter((f) => f.source === 'ai').length, 1)
    assert.equal(merged.counts.security, 1)
    assert.equal(merged.counts.quality, 1)
    assert.equal(merged.counts.suggestions, 1)
  })
})

describe('resolveAIProvider environment detection', () => {
  it('activates GeminiProvider when AI_PROVIDER=gemini and GEMINI_API_KEY are set, and disables on none or missing key', () => {
    const prevProvider = process.env.AI_PROVIDER
    const prevKey = process.env.GEMINI_API_KEY
    try {
      process.env.AI_PROVIDER = 'gemini'
      process.env.GEMINI_API_KEY = 'dummy-test-key'
      const active = resolveAIProvider()
      assert.ok(active !== null)
      assert.equal(active?.name, 'gemini')
      assert.equal(active?.isConfigured(), true)
      assert.deepEqual(getAIProviderStatus(), {
        provider: 'gemini',
        configured: true,
        model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
      })

      const prevModel = process.env.GEMINI_MODEL
      try {
        process.env.GEMINI_MODEL = 'gemini-custom-override'
        assert.equal(getAIProviderStatus().model, 'gemini-custom-override')
      } finally {
        if (prevModel !== undefined) {
          process.env.GEMINI_MODEL = prevModel
        } else {
          delete process.env.GEMINI_MODEL
        }
      }

      process.env.AI_PROVIDER = 'none'
      assert.equal(resolveAIProvider(), null)
      assert.equal(getAIProviderStatus().configured, false)

      process.env.AI_PROVIDER = 'gemini'
      delete process.env.GEMINI_API_KEY
      assert.equal(resolveAIProvider(), null)
      assert.deepEqual(getAIProviderStatus(), {
        provider: 'gemini',
        configured: false,
        model: null,
      })
    } finally {
      if (prevProvider !== undefined) {
        process.env.AI_PROVIDER = prevProvider
      } else {
        delete process.env.AI_PROVIDER
      }
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey
      } else {
        delete process.env.GEMINI_API_KEY
      }
    }
  })
})
