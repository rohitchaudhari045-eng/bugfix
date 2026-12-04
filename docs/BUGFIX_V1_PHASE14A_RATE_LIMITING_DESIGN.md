# BugFix V1 — Phase 14A: Distributed Rate Limiting Architecture Design

**Date:** 4 December 2026  
**Target Endpoint:** `POST /api/analyze` ([`api/analyze.ts`](../api/analyze.ts))  
**Current Limiter:** [`api/_lib/rateLimit.ts`](../api/_lib/rateLimit.ts)  
**Status:** Design Specification (Pre-Implementation)

---

## 1. Current Implementation Findings

[`api/_lib/rateLimit.ts`](../api/_lib/rateLimit.ts) currently implements an in-memory sliding-window log (`Map<string, number[]>`):
- **Limits:** `RATE_LIMIT_MAX_REQUESTS` (default `20`) per `RATE_LIMIT_WINDOW_MS` (default `60_000`).
- **Key Extraction:** Reads first hop of `x-forwarded-for`, falling back to `req.socket?.remoteAddress ?? 'unknown'`.
- **Limitations:**
  1. **No cross-instance state:** Each cold-started or parallel Vercel serverless instance keeps an isolated `Map`. `N` warm instances allow `N × 20` requests/min.
  2. **Header spoofing risk:** `x-forwarded-for` can be client-supplied in non-edge paths; Vercel's `x-vercel-forwarded-for` (set by Vercel Edge) should be preferred when present.
  3. **Unbounded active-key growth:** Pruning (`MAX_TRACKED_CLIENTS = 5_000`) only deletes fully expired buckets; >5,000 active keys within one window can grow past the cap.
  4. **Raw IP keys:** Keys currently store raw IP strings rather than salted hashes.

---

## 2. Distributed Storage Options Comparison

| Option | Atomic Ops | Serverless Fit | Latency | Free Tier / Cost | Operational Complexity |
|---|---|---|---|---|---|
| **Upstash Redis (HTTPS REST)** | Yes (Lua / `INCR`+`PEXPIRE` / `@upstash/ratelimit`) | **Excellent** (stateless HTTP, zero TCP pool exhaustion) | ~5–20 ms (same region) | Free tier available; pay-per-request after | **Low** (2 env vars, native Vercel integration) |
| **Managed TCP Redis (`ioredis`)** | Yes (Lua scripts) | **Poor** (ephemeral Lambdas exhaust TCP connections) | ~2–10 ms (VPC) | Monthly instance cost | **High** (VPC/TLS/pool management) |
| **Vercel Postgres / Neon** | Yes (`INSERT ... ON CONFLICT DO UPDATE`) | **Fair** (requires HTTP driver/pooler) | ~20–80 ms | Free tier; compute/row contention under burst | **Medium** (schema migrations + cleanup cron) |
| **Vercel Edge Config** | **No** (read-optimized, eventual propagation) | N/A | N/A | N/A | Unsuitable for per-request rate counters |

**Recommendation:** **Upstash Redis over HTTPS REST** (implemented via a minimal `fetch`-based REST pipeline or `@upstash/ratelimit`, keeping zero TCP socket state and zero `npm audit` regressions).

---

## 3. Proposed Distributed Architecture

```text
POST /api/analyze
  ├── 1. Extract trusted client IP (x-vercel-forwarded-for > x-forwarded-for > socket.remoteAddress)
  ├── 2. Privacy hash: key = "rl:analyze:" + sha256(RATE_LIMIT_SALT + ":" + ip).slice(0, 24)
  ├── 3. RateLimiterAdapter (async)
  │     ├── If UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN are set:
  │     │     └── Atomic Redis Lua / sliding-window check (timeout: 1,500 ms)
  │     └── On unconfigured OR store timeout/error (Fail-Open Fallback):
  │           └── Fallback to per-instance in-memory sliding-window limiter
  └── 4. Emit X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset (+ Retry-After on 429)
```

### Key Design Decisions
1. **Atomic Increment & Expiry:** Use a single atomic Redis `EVAL` (Lua) sliding-window or fixed-window (`INCR` + conditional `PEXPIRE`) script so concurrent requests across multiple Vercel instances cannot race past `maxRequests`.
2. **Trusted IP Extraction:** Prefer `x-vercel-forwarded-for` -> first IP of `x-forwarded-for` -> `req.socket?.remoteAddress` -> `'unknown'`.
3. **Fail-Open with Local Fallback (Default):** If Redis is unreachable or times out (`1,500 ms`), log a single sanitized warning (`rate_limit_fallback` — never log IPs or code) and fall back to `defaultRateLimiter` (per-instance in-memory) so a Redis outage does not break `/api/analyze`. Support optional `RATE_LIMIT_FAIL_MODE=closed` if strict Gemini quota protection is ever required.
4. **Privacy:** Hash client IPs with `RATE_LIMIT_SALT` (falling back to a process-level ephemeral salt if unset) before writing keys to Redis.
5. **Compatibility:** `createAnalyzeHandler` in [`api/analyze.ts`](../api/analyze.ts) will await `checkRateLimit(clientKey)` (`Promise<RateLimitResult> | RateLimitResult`), preserving all existing `429` + `X-RateLimit-*` + `Retry-After` contracts and `vercel.json` `maxDuration: 25`.

---

## 4. Required Environment Variables (Names Only)

- `UPSTASH_REDIS_REST_URL` — Upstash Redis HTTPS endpoint (server-only)
- `UPSTASH_REDIS_REST_TOKEN` — Upstash Redis bearer token (server-only)
- `RATE_LIMIT_SALT` — Optional server-only HMAC/SHA-256 salt for IP key hashing
- `RATE_LIMIT_MAX_REQUESTS` — Already supported (default `20`)
- `RATE_LIMIT_WINDOW_MS` — Already supported (default `60000`)
- `RATE_LIMIT_FAIL_MODE` — Optional `'open'` (default, falls back to in-memory) or `'closed'` (`503` on store outage)

---

## 5. Implementation & Test Plan (For Phase 14B)

1. Refactor `RateLimiter` contract to allow async `Promise<RateLimitResult> | RateLimitResult`.
2. Implement `UpstashRestRateLimiter` with `AbortController` (`1,500 ms` timeout) and atomic Redis Lua/REST command.
3. Add `x-vercel-forwarded-for` priority and SHA-256 IP hashing in `getClientKey` / `hashClientKey`.
4. Add unit/integration tests (mocked `fetch` for Upstash REST) covering:
   - Simulated multi-instance shared state (two independent handler instances sharing one mocked Redis store).
   - Concurrent burst requests at the exact `maxRequests` boundary.
   - Redis timeout (`> 1,500 ms`) and HTTP 5xx outage -> fail-open fallback to in-memory limiter (and `closed` mode -> `503`).
   - Missing/invalid IP headers -> normalized `'unknown'` bucket.
   - Spoofed `x-forwarded-for` overridden by `x-vercel-forwarded-for`.
