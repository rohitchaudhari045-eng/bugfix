# BugFix V1 — Phase 14B: Distributed Rate Limiting Implementation Report

**Date:** 4 December 2026  
**Branch:** `preview/phase9-polish` (uncommitted implementation; not committed, pushed, or deployed)  
**Verdict:** **SUCCESS**

---

## 1. Files Changed & Created

- [`api/_lib/rateLimit.ts`](../api/_lib/rateLimit.ts): Added `createDistributedRateLimiter` using native Node `fetch` + Upstash Redis REST API + parameterized atomic Lua `EVAL` (`INCR` + `PEXPIRE` + `PTTL`), `1,500 ms` `AbortController` timeout, `https:` URL validation, SHA-256 salted IP hashing (`hashClientKey`), `x-vercel-forwarded-for` priority (`getClientKey`), `RATE_LIMIT_FAIL_MODE` (`open` fallback vs `closed` `503`), and `getRateLimitConfigStatus()`.
- [`api/analyze.ts`](../api/analyze.ts): Awaits `rateLimitCheck`, maps `RateLimitUnavailableError` to sanitized `503 Service Unavailable`, and emits `X-RateLimit-Mode` alongside `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After`.
- [`api/health.ts`](../api/health.ts): Exposes non-sensitive `rateLimit: { mode, configured, failMode }`.
- [`tests/distributedRateLimit.test.ts`](../tests/distributedRateLimit.test.ts): Added 8 tests with mocked Upstash REST responses covering multi-instance concurrency, window expiry, timeout/outage fail-open, fail-closed `503`, URL validation, IP extraction/hashing, and `429` headers.
- [`.env.example`](../.env.example), [`SECURITY.md`](../SECURITY.md), [`docs/BUGFIX_V1_DEPLOYMENT_GUIDE.md`](./BUGFIX_V1_DEPLOYMENT_GUIDE.md): Documented distributed rate-limit env var names and setup instructions (no real secrets).

---

## 2. Verification Results

- `npm audit`: **`found 0 vulnerabilities`** (exit code `0`, 209 audited packages; zero new dependencies added).
- `npm run build` (`tsc -b && vite build`): **PASS** (exit code `0`).
- `npm run lint` (`eslint .`): **PASS** (exit code `0`).
- `node --test tests/*.test.ts` (all 9 test files): **PASS** (**54 passed, 0 failed** across 16 suites).
- `git diff --check`: **PASS** (exit code `0`).

---

## 3. Fallback Behavior & Remaining Limitations

- **Default (`RATE_LIMIT_FAIL_MODE=open`):** If `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are unset or Redis times out (`1,500 ms`) / errors, `/api/analyze` logs `{ event: "rate_limit_store_error", reason, failMode }` (no tokens, IPs, or code) and falls back to the per-instance in-memory limiter (`X-RateLimit-Mode: in-memory` or `in-memory-fallback`).
- **Manual Setup Required:** Create an Upstash Redis database and set `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and `RATE_LIMIT_SALT` in Vercel Environment Variables to activate live distributed enforcement.
- **Limitation:** Live Upstash Redis network calls were verified via mocked `fetch` in unit tests, not against a live Upstash instance.
