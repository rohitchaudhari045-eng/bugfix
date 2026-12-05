import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import {
  InvalidJsonError,
  PayloadTooLargeError,
  readJsonBody,
  sendJson,
  type VercelRequestLike,
} from './_lib/http.ts'
import {
  ProviderInvalidOutputError,
  ProviderRateLimitError,
  ProviderUnavailableError,
} from './_lib/providers/geminiProvider.ts'
import type { AIAnalysisProvider } from './_lib/providers/types.ts'
import {
  getAIProviderStatus,
  resolveAIProvider,
} from './_lib/providers/registry.ts'
import {
  defaultRateLimiter,
  getClientKey,
  RateLimitUnavailableError,
  type RateLimitResult,
} from './_lib/rateLimit.ts'
import {
  normalizedAnalysisResponseSchema,
  type NormalizedAnalysisResponse,
} from './_lib/schema.ts'
import { parseAnalyzeRequest } from './_lib/validation.ts'

const PROVIDER_TIMEOUT_MS = 15_000

export interface AnalyzeHandlerDeps {
  resolveProvider?: () => AIAnalysisProvider | null
  timeoutMs?: number
  checkRateLimit?: (
    clientKey: string,
  ) => RateLimitResult | Promise<RateLimitResult>
}

/**
 * Vercel serverless endpoint factory: POST /api/analyze
 *
 * Security & architecture notes:
 * - User-submitted code is treated strictly as untrusted text and is NEVER executed.
 * - Submitted source code is never logged.
 * - Server-side API credentials are never exposed in responses.
 * - Enforces per-client rate limiting and returns 503 when no AI provider is configured.
 */
export function createAnalyzeHandler(deps: AnalyzeHandlerDeps = {}) {
  const getProvider = deps.resolveProvider ?? resolveAIProvider
  const timeoutMs = deps.timeoutMs ?? PROVIDER_TIMEOUT_MS
  const rateLimitCheck = deps.checkRateLimit ?? defaultRateLimiter

  return async function handler(
    req: VercelRequestLike,
    res: ServerResponse,
  ): Promise<void> {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      sendJson(res, 405, {
        error: 'Method Not Allowed',
        message: 'Only POST requests are supported on /api/analyze.',
      })
      return
    }

    const contentType = req.headers?.['content-type']
    if (
      typeof contentType === 'string' &&
      !contentType.toLowerCase().includes('application/json')
    ) {
      sendJson(res, 415, {
        error: 'Unsupported Media Type',
        message: 'Content-Type must be application/json.',
      })
      return
    }

    let rateLimit: RateLimitResult
    try {
      rateLimit = await rateLimitCheck(getClientKey(req))
    } catch (error) {
      if (error instanceof RateLimitUnavailableError) {
        sendJson(res, 503, {
          error: 'Service Unavailable',
          message: error.message,
        })
        return
      }
      sendJson(res, 503, {
        error: 'Service Unavailable',
        message: 'Rate limiting service is temporarily unavailable.',
      })
      return
    }

    res.setHeader('X-RateLimit-Limit', String(rateLimit.limit))
    res.setHeader('X-RateLimit-Remaining', String(rateLimit.remaining))
    res.setHeader('X-RateLimit-Reset', String(rateLimit.resetEpochSeconds))
    if (rateLimit.mode) {
      res.setHeader('X-RateLimit-Mode', rateLimit.mode)
    }

    if (!rateLimit.allowed) {
      res.setHeader('Retry-After', String(rateLimit.retryAfterSeconds))
      sendJson(res, 429, {
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please retry later.',
      })
      return
    }

  let rawBody: unknown
  try {
    rawBody = await readJsonBody(req)
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      sendJson(res, 413, {
        error: 'Payload Too Large',
        message: error.message,
      })
      return
    }
    if (error instanceof InvalidJsonError) {
      sendJson(res, 400, {
        error: 'Bad Request',
        message: error.message,
      })
      return
    }
    sendJson(res, 400, {
      error: 'Bad Request',
      message: 'Unable to read request body.',
    })
    return
  }

  const parsed = parseAnalyzeRequest(rawBody)
  if (!parsed.success) {
    sendJson(res, 400, {
      error: 'Validation Error',
      message: 'Invalid analysis request payload.',
      issues: parsed.issues,
    })
    return
  }

  const requestId = `req_${randomUUID()}`
  const { language, code, filename } = parsed.data
  const analyzedLines = code.replace(/\r\n/g, '\n').split('\n').length
  const analyzedAt = new Date().toISOString()

  if (language === 'java' || language === 'cpp') {
    const label = language === 'java' ? 'Java' : 'C++'
    const unsupportedPayload: NormalizedAnalysisResponse = {
      requestId,
      language,
      status: 'unsupported',
      statusMessage: `Advanced analysis for ${label} is not yet supported.`,
      source: 'static',
      analyzedLines,
      analyzedAt,
      counts: { bugs: 0, security: 0, quality: 0, suggestions: 0 },
      findings: [],
    }
    sendJson(res, 200, unsupportedPayload)
    return
  }

  const provider = getProvider()
  if (!provider || !provider.isConfigured()) {
    const aiStatus = getAIProviderStatus()
    sendJson(res, 503, {
      error: 'Service Unavailable',
      message: 'No AI analysis provider is configured on the server.',
      requestId,
      ai: {
        provider: aiStatus.provider,
        configured: false,
      },
    })
    return
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const findings = await provider.analyze(
      {
        requestId,
        language,
        code,
        filename,
        lineCount: analyzedLines,
      },
      controller.signal,
    )

    const counts = { bugs: 0, security: 0, quality: 0, suggestions: 0 }
    for (const finding of findings) {
      counts[finding.category] += 1
    }

    const candidate: NormalizedAnalysisResponse = {
      requestId,
      language,
      status: 'completed',
      statusMessage: `Completed ${provider.name} analysis across ${analyzedLines} lines — ${findings.length} ${findings.length === 1 ? 'finding' : 'findings'} detected.`,
      source: 'ai',
      analyzedLines,
      analyzedAt,
      counts,
      findings,
    }

    const validated = normalizedAnalysisResponseSchema.safeParse(candidate)
    if (!validated.success) {
      sendJson(res, 502, {
        error: 'Bad Gateway',
        message: 'AI provider returned an invalid analysis payload.',
        requestId,
      })
      return
    }

    sendJson(res, 200, validated.data)
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      sendJson(res, 504, {
        error: 'Gateway Timeout',
        message: 'Analysis request timed out before the provider responded.',
        requestId,
      })
      return
    }

    if (error instanceof ProviderRateLimitError) {
      res.setHeader('Retry-After', '30')
      sendJson(res, 429, {
        error: 'Too Many Requests',
        message: error.message,
        requestId,
      })
      return
    }

    if (error instanceof ProviderInvalidOutputError) {
      sendJson(res, 502, {
        error: 'Bad Gateway',
        message: error.message,
        requestId,
      })
      return
    }

    if (error instanceof ProviderUnavailableError) {
      sendJson(res, 503, {
        error: 'Service Unavailable',
        message: error.message,
        requestId,
      })
      return
    }

    const errObj =
      error && typeof error === 'object'
        ? (error as Record<string, unknown>)
        : null
    const nestedErr =
      errObj?.error && typeof errObj.error === 'object'
        ? (errObj.error as Record<string, unknown>)
        : null
    const status =
      typeof errObj?.status === 'number'
        ? errObj.status
        : typeof errObj?.statusCode === 'number'
          ? errObj.statusCode
          : typeof nestedErr?.code === 'number'
            ? nestedErr.code
            : null
    const rawCode = errObj?.code ?? nestedErr?.status
    const safeCode =
      typeof rawCode === 'number'
        ? rawCode
        : typeof rawCode === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(rawCode)
          ? rawCode
          : null

    console.error(
      JSON.stringify({
        event: 'ai_provider_error',
        requestId,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        status,
        code: safeCode,
      }),
    )

    sendJson(res, 502, {
      error: 'Bad Gateway',
      message: 'AI analysis provider failed to process the request.',
      requestId,
    })
  } finally {
    clearTimeout(timeoutId)
  }
  }
}

export default createAnalyzeHandler()
