import { createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage } from 'node:http'

export interface RateLimitResult {
  allowed: boolean
  limit: number
  remaining: number
  retryAfterSeconds: number
  resetEpochSeconds: number
  mode?: 'distributed' | 'in-memory' | 'in-memory-fallback'
}

export interface RateLimiterOptions {
  maxRequests: number
  windowMs: number
}

export type RateLimitFailMode = 'open' | 'closed'

export interface RateLimitConfigStatus {
  mode: 'distributed' | 'in-memory'
  configured: boolean
  failMode: RateLimitFailMode
}

export class RateLimitUnavailableError extends Error {
  constructor(message = 'Rate limiting service is temporarily unavailable.') {
    super(message)
    this.name = 'RateLimitUnavailableError'
  }
}

const DEFAULT_MAX_REQUESTS = 20
const DEFAULT_WINDOW_MS = 60_000
const MAX_TRACKED_CLIENTS = 5_000
const REDIS_TIMEOUT_MS = 1_500
const EPHEMERAL_SALT = randomBytes(16).toString('hex')

/**
 * Atomic sliding/fixed-window counter in Redis via parameterized KEYS/ARGV.
 * Untrusted client input is never interpolated into Lua source code.
 */
const REDIS_RATE_LIMIT_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`.trim()

function extractFirstIp(headerValue: string | string[] | undefined): string | null {
  if (typeof headerValue === 'string' && headerValue.trim().length > 0) {
    const first = headerValue.split(',')[0].trim()
    return first.length > 0 ? first : null
  }
  if (Array.isArray(headerValue) && headerValue.length > 0) {
    const first = headerValue[0].split(',')[0].trim()
    return first.length > 0 ? first : null
  }
  return null
}

/**
 * Extracts the client IP, prioritizing Vercel's edge-verified
 * `x-vercel-forwarded-for` header over spoofable forwarding headers.
 */
export function getClientKey(req: IncomingMessage): string {
  const vercelIp = extractFirstIp(req.headers?.['x-vercel-forwarded-for'])
  if (vercelIp) {
    return vercelIp
  }

  const realIp = extractFirstIp(req.headers?.['x-real-ip'])
  if (realIp) {
    return realIp
  }

  const forwardedIp = extractFirstIp(req.headers?.['x-forwarded-for'])
  if (forwardedIp) {
    return forwardedIp
  }

  const socketIp = req.socket?.remoteAddress?.trim()
  return socketIp && socketIp.length > 0 ? socketIp : 'unknown'
}

export function hashClientKey(clientKey: string, salt?: string): string {
  const effectiveSalt =
    salt ?? process.env.RATE_LIMIT_SALT?.trim() ?? EPHEMERAL_SALT
  const digest = createHash('sha256')
    .update(`${effectiveSalt}:${clientKey}`)
    .digest('hex')
    .slice(0, 24)
  return `rl:analyze:${digest}`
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

export function resolveFailMode(): RateLimitFailMode {
  return process.env.RATE_LIMIT_FAIL_MODE?.trim().toLowerCase() === 'closed'
    ? 'closed'
    : 'open'
}

export interface UpstashRedisConfig {
  url: string
  token: string
}

export function resolveUpstashConfig(): UpstashRedisConfig | null {
  const rawUrl = process.env.UPSTASH_REDIS_REST_URL?.trim()
  const rawToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim()

  if (!rawUrl || !rawToken) {
    return null
  }

  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') {
      return null
    }
    return {
      url: rawUrl.replace(/\/+$/, ''),
      token: rawToken,
    }
  } catch {
    return null
  }
}

export function getRateLimitConfigStatus(): RateLimitConfigStatus {
  const upstash = resolveUpstashConfig()
  return {
    mode: upstash ? 'distributed' : 'in-memory',
    configured: upstash !== null,
    failMode: resolveFailMode(),
  }
}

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
      if (buckets.size > MAX_TRACKED_CLIENTS) {
        const oldestKey = buckets.keys().next().value
        if (oldestKey !== undefined) {
          buckets.delete(oldestKey)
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
        mode: 'in-memory',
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
      mode: 'in-memory',
    }
  }
}

export interface DistributedRateLimiterDeps {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  fallbackLimiter?: (clientKey: string, nowMs?: number) => RateLimitResult
  getUpstashConfig?: () => UpstashRedisConfig | null
  getFailMode?: () => RateLimitFailMode
  getOptions?: () => RateLimiterOptions
  salt?: string
}

export function createDistributedRateLimiter(
  deps: DistributedRateLimiterDeps = {},
) {
  const fetchImpl = deps.fetchImpl ?? fetch
  const timeoutMs = deps.timeoutMs ?? REDIS_TIMEOUT_MS
  const fallbackLimiter =
    deps.fallbackLimiter ?? createSlidingWindowRateLimiter()
  const getConfig = deps.getUpstashConfig ?? resolveUpstashConfig
  const getFailMode = deps.getFailMode ?? resolveFailMode
  const getOptions = deps.getOptions ?? resolveRateLimitOptions

  return async function checkDistributedRateLimit(
    clientKey: string,
    nowMs: number = Date.now(),
  ): Promise<RateLimitResult> {
    const hashedKey = hashClientKey(clientKey, deps.salt)
    const upstash = getConfig()

    if (!upstash) {
      return fallbackLimiter(hashedKey, nowMs)
    }

    const { maxRequests, windowMs } = getOptions()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetchImpl(upstash.url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${upstash.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          'EVAL',
          REDIS_RATE_LIMIT_LUA,
          '1',
          hashedKey,
          String(windowMs),
        ]),
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new Error(`Upstash HTTP ${response.status}`)
      }

      const payload = (await response.json()) as {
        result?: unknown
        error?: unknown
      }

      if (
        !Array.isArray(payload.result) ||
        payload.result.length < 2 ||
        typeof payload.result[0] !== 'number' ||
        typeof payload.result[1] !== 'number'
      ) {
        throw new Error('Unexpected Upstash EVAL response shape')
      }

      const count = payload.result[0]
      const ttlMs = Math.max(1_000, payload.result[1])
      const resetEpochSeconds = Math.ceil((nowMs + ttlMs) / 1_000)

      if (count > maxRequests) {
        return {
          allowed: false,
          limit: maxRequests,
          remaining: 0,
          retryAfterSeconds: Math.ceil(ttlMs / 1_000),
          resetEpochSeconds,
          mode: 'distributed',
        }
      }

      return {
        allowed: true,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - count),
        retryAfterSeconds: 0,
        resetEpochSeconds,
        mode: 'distributed',
      }
    } catch (error) {
      const failMode = getFailMode()
      const reason =
        error instanceof Error && error.name === 'AbortError'
          ? 'timeout'
          : 'unavailable'

      console.warn(
        JSON.stringify({
          event: 'rate_limit_store_error',
          reason,
          failMode,
        }),
      )

      if (failMode === 'closed') {
        throw new RateLimitUnavailableError()
      }

      const fallbackResult = fallbackLimiter(hashedKey, nowMs)
      return {
        ...fallbackResult,
        mode: 'in-memory-fallback',
      }
    } finally {
      clearTimeout(timer)
    }
  }
}

export const defaultInMemoryRateLimiter = createSlidingWindowRateLimiter()
export const defaultRateLimiter = createDistributedRateLimiter({
  fallbackLimiter: defaultInMemoryRateLimiter,
})
