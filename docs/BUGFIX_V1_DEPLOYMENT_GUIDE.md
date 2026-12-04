# BugFix V1 — Deployment Guide

**Product:** BugFix (*Find Bugs. Fix Code.*)  
**Target Platform:** Vercel (Vite Static Frontend + Node.js Serverless Functions)  
**Status:** Prepared for deployment (not yet deployed).

---

## 1. Architecture & Build Configuration

- **Frontend Build:** `npm run build` (`tsc -b && vite build`) outputs static assets to `dist/`.
- **Serverless API Routes:**
  - `GET /api/health` -> [`api/health.ts`](../api/health.ts)
  - `POST /api/analyze` -> [`api/analyze.ts`](../api/analyze.ts)
- **Vercel Configuration ([`vercel.json`](../vercel.json)):**
  - `framework: "vite"`, `buildCommand: "npm run build"`, `outputDirectory: "dist"`.
  - `functions`: `api/analyze.ts` (`maxDuration: 25`s to accommodate the 15s provider timeout), `api/health.ts` (`maxDuration: 10`s).
  - `rewrites`: SPA fallback `/((?!api/).*) -> /index.html` (preserves `/api/*` routes).
  - `headers`: Sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin` on frontend responses.

---

## 2. Hosting Setup Instructions (Vercel)

1. **Runtime:** Set **Node.js Version** in Vercel Project Settings to **22.x** or **24.x** (verified locally on Node `v24.21.0`).
2. **Root Directory:** Project root (`.`).
3. **Install / Build Commands:** Keep defaults (`npm install`, `npm run build`, output `dist`).

---

## 3. Environment Variable Setup

Configure these **server-side** environment variables in Vercel Project Settings -> Environment Variables (never prefix with `VITE_`):

| Variable | Required? | Default | Notes |
|---|---|---|---|
| `AI_PROVIDER` | Recommended | `none` | Set to `none` for static-only mode, or `gemini` to enable Gemini. |
| `GEMINI_API_KEY` | Only if `AI_PROVIDER=gemini` | — | Server-only secret. Never expose in client code or logs. |
| `GEMINI_MODEL` | Optional | `gemini-2.5-flash` | Override Gemini model ID if needed. |
| `RATE_LIMIT_MAX_REQUESTS` | Optional | `20` | Max requests per client per window. |
| `RATE_LIMIT_WINDOW_MS` | Optional | `60000` | Sliding-window duration in milliseconds. |
| `UPSTASH_REDIS_REST_URL` | Optional (Prod recommended) | — | HTTPS Upstash Redis REST endpoint for distributed rate limiting. |
| `UPSTASH_REDIS_REST_TOKEN` | Optional (Prod recommended) | — | Server-only Upstash Redis REST bearer token. |
| `RATE_LIMIT_SALT` | Optional | Ephemeral | Server-only salt for SHA-256 IP key hashing. |
| `RATE_LIMIT_FAIL_MODE` | Optional | `open` | `'open'` falls back to in-memory limiter; `'closed'` returns `503` on store outage. |

---

## 4. Pre-Deployment Verification Commands

Run locally before pushing or deploying:

```powershell
npm run build
npm run lint
node --test tests/jsRules.test.ts tests/pythonRules.test.ts tests/unsupportedLanguages.test.ts tests/apiAnalyze.test.ts tests/hybridGemini.test.ts tests/historyStore.test.ts tests/security.test.ts
npm audit
```

---

## 5. Post-Deployment Verification Steps

1. **API Health Check (`GET /api/health`):**
   ```bash
   curl -i https://<your-deployment-domain>/api/health
   ```
   - Expect `200 OK` with `{"status":"ok","supportedLanguages":["python","javascript"],"unsupportedLanguages":["java","cpp"],"ai":{"provider":"...","configured":false|true}}`.
   - Confirm no API keys or environment dumps appear.

2. **Static Analysis Verification (Browser):**
   - Open `https://<your-deployment-domain>/`, select **Python** and **JavaScript**, run **Analyze Code**, and confirm local static findings render immediately with `Static` badges and save to **Analysis History** (IndexedDB).

3. **Unsupported Language Verification:**
   - Select **Java** and **C++** in the UI -> confirm `Unsupported` badge, warning notice, and `N/A` category badges.
   - Verify via API:
     ```bash
     curl -i -X POST https://<your-deployment-domain>/api/analyze \
       -H "Content-Type: application/json" \
       -d '{"language":"java","code":"class A {}"}'
     ```
     Expect `200 OK` with `"status":"unsupported"` and `"findings":[]`.

4. **Gemini Configuration Verification:**
   - **When `AI_PROVIDER=none` or `GEMINI_API_KEY` is unset:** `POST /api/analyze` for Python/JS must return `503 Service Unavailable`, and the UI must continue showing local static findings.
   - **When `AI_PROVIDER=gemini` and `GEMINI_API_KEY` is set:** Run a real Python/JS scan in the UI and verify `AI` badges appear alongside `Static` findings without console or `5xx` errors.

---

## 6. Rollback Plan

1. **Immediate Feature Kill-Switch (No Redeploy Needed if Env-Controlled, or 1-Click Redeploy):**
   - Set `AI_PROVIDER=none` in Vercel Environment Variables and trigger a redeploy (or promote the previous healthy deployment in Vercel Deployments -> **Instant Rollback**).
   - Local static analysis and IndexedDB history remain 100% functional even with `AI_PROVIDER=none`.
2. **Full Deployment Rollback:**
   - Use Vercel Dashboard -> Deployments -> select previous verified deployment -> **Promote to Production**.

---

## 7. Known Production Limitations

- **Distributed Rate Limiting:** Configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in Vercel for shared cross-instance rate limiting; without them, `api/_lib/rateLimit.ts` operates in per-warm-instance `in-memory` mode.
- **Dependency Advisories:** `npm audit` currently reports 6 vulnerabilities (`3 high`, `3 moderate`, `0 critical`) in `@vercel/node@36.0.0` transitive dependencies (`undici`, `@fastify/busboy`, `glob`, `minimatch`, `tar`). See [`SECURITY.md`](../SECURITY.md).
- **Local-Only History:** Analysis History is stored in browser IndexedDB (not synced across devices) and is cleared if site data is cleared.
- **Language Scope:** Java and C++ analysis remain intentionally unsupported.
