import type { IncomingMessage } from 'node:http'

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSeconds: number
  resetEpochSeconds: number
}

export interface RateLimiterOptions {
  maxRequests: number
  windowMs: number
}

const DEFAULT_MAX_REQUESTS = 20
const DEFAULT_WINDOW_MS = 60_000
const MAX_TRACKED_CLIENTS = 5_000

export function getClientKey(req: IncomingMessage): string {
  const forwarded = req.headers?.['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0].trim()
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0].split(',')[0].trim()
  }
  return req.socket?.remoteAddress ?? 'unknown'
}

export function resolveRateLimitOptions(): RateLimiterOptions {
  const parsedMax = Number(process.env.RATE_LIMIT_MAX_REQUESTS)
  const parsedWindow = Number(process.env.RATE_LIMIT_WINDOW_MS)

  return {
    maxRequests:
      Number.isFinite(parsedMax) && parsedMax > 0
        ? Math.floor(parsedMax)
        : DEFAULT_MAX_REQUESTS,
    windowMs:
      Number.isFinite(parsedWindow) && parsedWindow >= 1_000
        ? Math.floor(parsedWindow)
        : DEFAULT_WINDOW_MS,
  }
}

/**
 * In-memory sliding-window rate limiter per serverless instance.
 * Note: For strict global enforcement across cold-started instances,
 * pair with a distributed store (e.g., Upstash Redis / Vercel KV).
 */
export function createSlidingWindowRateLimiter(
  defaultOptions?: Partial<RateLimiterOptions>,
) {
  const buckets = new Map<string, number[]>()

  return function checkRateLimit(
    clientKey: string,
    nowMs: number = Date.now(),
  ): RateLimitResult {
    const resolved = resolveRateLimitOptions()
    const maxRequests = defaultOptions?.maxRequests ?? resolved.maxRequests
    const windowMs = defaultOptions?.windowMs ?? resolved.windowMs
    const windowStart = nowMs - windowMs

    if (buckets.size > MAX_TRACKED_CLIENTS) {
      for (const [key, timestamps] of buckets.entries()) {
        if (timestamps.every((ts) => ts <= windowStart)) {
          buckets.delete(key)
        }
      }
    }

    const recent = (buckets.get(clientKey) ?? []).filter(
      (ts) => ts > windowStart,
    )

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0] ?? nowMs
      const retryAfterMs = Math.max(1_000, oldestInWindow + windowMs - nowMs)
      const resetEpochSeconds = Math.ceil((oldestInWindow + windowMs) / 1_000)
      buckets.set(clientKey, recent)

      return {
        allowed: false,
        limit: maxRequests,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
        resetEpochSeconds,
      }
    }

    recent.push(nowMs)
    buckets.set(clientKey, recent)

    const oldestInWindow = recent[0] ?? nowMs
    return {
      allowed: true,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - recent.length),
      retryAfterSeconds: 0,
      resetEpochSeconds: Math.ceil((oldestInWindow + windowMs) / 1_000),
    }
  }
}

export const defaultRateLimiter = createSlidingWindowRateLimiter()
