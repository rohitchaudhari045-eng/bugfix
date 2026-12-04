# BugFix V1 — Security Audit Report

**Audit Date:** 4 December 2026  
**Scope:** API endpoints (`api/`), Gemini adapter, local static engine (`src/engine/`), IndexedDB history (`src/services/historyStore.ts`), frontend (`src/`), and `npm` dependencies (`package.json`).

---

## 1. Issues Found & Fixed During Phase 5 Audit

1. **Missing Server-Side Rate Limiting Enforcement on `POST /api/analyze`**
   - **Finding:** `api/analyze.ts` previously mapped upstream `ProviderRateLimitError` to `429` but did not enforce per-client request rate limiting itself.
   - **Fix:** Added [`api/_lib/rateLimit.ts`](../api/_lib/rateLimit.ts) (`createSlidingWindowRateLimiter`, default 20 requests / 60s per client IP, configurable via `RATE_LIMIT_MAX_REQUESTS` and `RATE_LIMIT_WINDOW_MS`) and wired it into [`api/analyze.ts`](../api/analyze.ts), returning `429 Too Many Requests` with `Retry-After` and `X-RateLimit-*` headers.

2. **Pre-Parsed Body Size Bypass in `readJsonBody`**
   - **Finding:** [`api/_lib/http.ts`](../api/_lib/http.ts) enforced the `128 KB` limit when streaming chunks, but skipped the byte-length check if `req.body` was already populated by the Vercel runtime.
   - **Fix:** Added `Buffer.byteLength` enforcement on pre-parsed string and object `req.body` values, throwing `PayloadTooLargeError` (`413`).

3. **Missing `Content-Type` Validation & `Referrer-Policy` Header**
   - **Finding:** `POST /api/analyze` accepted non-JSON `Content-Type` headers, and `sendJson` omitted `Referrer-Policy`.
   - **Fix:** Enforced `415 Unsupported Media Type` when a non-JSON `Content-Type` header is sent, and added `Referrer-Policy: no-referrer` alongside `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.

---

## 2. Verified Security Controls

- **Zero Code Execution:** Neither `src/` nor `api/` executes user-submitted code (`eval`, `new Function`, `vm`, `child_process`, or subprocesses are never called on user input).
- **Secrets Isolation:** `GEMINI_API_KEY` is read exclusively in [`api/_lib/env.ts`](../api/_lib/env.ts). Scanning `src/` and `dist/` confirmed zero occurrences of `GEMINI_API_KEY` or `VITE_GEMINI_*`. Provider errors are sanitized in [`api/analyze.ts`](../api/analyze.ts) without returning stack traces, keys, or submitted code.
- **Untrusted Input & AI Output Validation:** [`GeminiProvider`](../api/_lib/providers/geminiProvider.ts) wraps submitted code in `<untrusted_code>` delimiters with explicit anti-injection instructions, validates output with Zod (`rawAiOutputSchema`), clamps `line` to `1..lineCount`, and derives `snippet` from the actual submitted source line.
- **Privacy (IndexedDB & Server):** [`historyStore.ts`](../src/services/historyStore.ts) stores normalized findings and metadata locally in browser IndexedDB without storing raw submitted source code, never transmits history to any server, and [`HistoryView.tsx`](../src/components/HistoryView.tsx) displays an explicit browser-local storage notice.
- **Frontend XSS:** Scanning `src/` confirmed zero `dangerouslySetInnerHTML` or DOM `innerHTML` writes (only the static detection regex `JS_DOM_XSS_RE` in `jsRules.ts`).

---

## 3. Dependency Audit (`npm audit`)

- **Total Vulnerabilities:** **6** (**3 high**, **3 moderate**, **0 critical**) across 384 dependencies.
- **Remediated via same-major `overrides` in `package.json`:** `dompurify` (`^3.5.1`), `ajv` (`^8.20.0`), `path-to-regexp` (`^6.3.0`).
- **Remaining Accepted Upstream Risks (see [`SECURITY.md`](../SECURITY.md)):**
  - `@vercel/node@36.0.0` -> `undici@5.28.4` -> `@fastify/busboy@2.1.1`
  - `@vercel/node@36.0.0` -> `@vercel/nft@1.10.0` -> `glob@13.0.7` -> `minimatch@10.2.6`
  - `@vercel/node@36.0.0` -> `@vercel/nft@1.10.0` -> `@mapbox/node-pre-gyp@2.0.3` -> `tar@7.5.24`
  - Major-version overrides and `npm audit fix --force` (which attempts to downgrade `@vercel/node` to `4.0.0`) were intentionally avoided. None of these `@vercel/node` transitive packages are bundled into `dist/`.

---

## 4. Production Readiness Limitations

1. **In-Memory Rate Limiter Scope:** `defaultRateLimiter` in [`api/_lib/rateLimit.ts`](../api/_lib/rateLimit.ts) is per warm serverless instance. For strict global rate limiting across scaled/cold-started Vercel instances, replace or back it with a distributed store (e.g., Upstash Redis / Vercel KV).
2. **AI Provider Unconfigured by Default:** Until `GEMINI_API_KEY` is configured in server environment variables, `/api/health` reports `configured: false` and `POST /api/analyze` returns `503 Service Unavailable`, while local static analysis continues working in the browser.
3. **Line-Based Static Engine:** Local Python and JavaScript rules are line-based regex checks rather than full AST parsers; multi-line constructs and Java/C++ analysis remain out of scope for V1.
4. **Browser-Local History:** IndexedDB history is local to one browser profile and is cleared if the user clears site data.
