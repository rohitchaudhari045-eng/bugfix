import type { ServerResponse } from 'node:http'
import { sendJson, type VercelRequestLike } from './_lib/http.ts'
import { getAIProviderStatus } from './_lib/providers/registry.ts'
import { getRateLimitConfigStatus } from './_lib/rateLimit.ts'

/**
 * Vercel serverless endpoint: GET /api/health
 * Reports service and AI provider readiness without exposing secrets.
 */
export default async function handler(
  req: VercelRequestLike,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    sendJson(res, 405, {
      error: 'Method Not Allowed',
      message: 'Only GET requests are supported on /api/health.',
    })
    return
  }

  const aiStatus = getAIProviderStatus()
  const rateLimitStatus = getRateLimitConfigStatus()

  sendJson(res, 200, {
    status: 'ok',
    supportedLanguages: ['python', 'javascript'],
    unsupportedLanguages: ['java', 'cpp'],
    ai: {
      provider: aiStatus.provider,
      configured: aiStatus.configured,
    },
    rateLimit: rateLimitStatus,
  })
}
