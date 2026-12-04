# BugFix V1 — Phase 11A: Vercel Preview Deployment Readiness Audit

**Audit Date:** 4 December 2026  
**GitHub Repository:** `https://github.com/rohitchaudhari045-eng/bugfix`  
**Preview Branch:** `preview/phase9-polish` (`b17fd4369dbce894282f4dd10db9b5432fede5a1`)  
**Production Branch:** `main` (`45220cdc76c6e4b2d045abd98f5fd4434bed01bb`)  
**Final Verdict:** **READY FOR MANUAL VERCEL SETUP**

---

## 1. Verified Repository Facts

- **Vercel Configuration ([`vercel.json`](../vercel.json)):**
  - `framework`: `"vite"`
  - `buildCommand`: `"npm run build"` (`tsc -b && vite build`)
  - `outputDirectory`: `"dist"`
  - `functions`: `api/analyze.ts` (`maxDuration: 25`s), `api/health.ts` (`maxDuration: 10`s)
  - `rewrites`: `"/((?!api/).*)"` -> `"/index.html"` (excludes `/api/*` routes from SPA fallback)
  - `headers`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`
- **Environment & Secrets Hygiene:**
  - `git ls-files ".env*"` confirms only [`.env.example`](../.env.example) is tracked (no `.env` or `.env.local` in Git).
  - [`.env.example`](../.env.example) documents `AI_PROVIDER=none`, `GEMINI_API_KEY=`, and optional `GEMINI_MODEL`, `RATE_LIMIT_MAX_REQUESTS`, `RATE_LIMIT_WINDOW_MS` with no real secrets and no `VITE_` prefixes.
  - [`api/_lib/providers/registry.ts`](../api/_lib/providers/registry.ts) confirms `AI_PROVIDER=none` disables external AI calls and returns `null`, causing `POST /api/analyze` to return `503` while the browser's `analyzeCodeLocally()` (Python & JavaScript) and IndexedDB History continue working without Gemini credentials.
- **How Vercel Distinguishes Production vs. Preview:**
  - Vercel deploys commits on the configured **Production Branch** (`main`) to the Production domain, and deploys commits on all other branches (such as `preview/phase9-polish`) to isolated **Preview** URLs.

---

## 2. Settings Requiring Vercel Dashboard Confirmation

These cannot be verified from the local repository alone and must be confirmed in the Vercel Dashboard during setup:
1. **Production Branch Setting:** Confirm `Settings -> Git -> Production Branch` is set to `main` (so `preview/phase9-polish` is treated strictly as a Preview branch).
2. **Node.js Runtime Version:** Confirm `Settings -> General -> Node.js Version` is set to **22.x** or **24.x** (matching local Node `v24.21.0`).
3. **Preview Environment Variables:** Confirm `AI_PROVIDER=none` (or `gemini` + `GEMINI_API_KEY` only if explicitly enabling AI) is scoped to **Preview** (and not leaked to client `VITE_*` variables).
4. **Auto-Deploy Behavior on Import:** Importing a GitHub repository in Vercel triggers an initial Production build from the Production Branch (`main`) unless paused or configured; do not trigger deployment until you explicitly approve.

---

## 3. Step-by-Step Manual Vercel Setup Plan (Preview First)

1. In Vercel Dashboard, click **Add New -> Project** and import `rohitchaudhari045-eng/bugfix`.
2. Verify **Framework Preset** (`Vite`), **Root Directory** (`.`), **Build Command** (`npm run build`), and **Output Directory** (`dist`) match `vercel.json`.
3. Under **Environment Variables**, set **Preview** variables:
   - `AI_PROVIDER` = `none` (safe default; static analysis works without Gemini keys).
   - *(Optional later)* `GEMINI_API_KEY` = server-only key if/when switching `AI_PROVIDER` to `gemini`.
4. After project creation, open **Settings -> Git** and verify **Production Branch** is `main`, and **Settings -> General -> Node.js Version** is `22.x` or `24.x`.
5. Trigger/inspect a **Preview** deployment for `preview/phase9-polish` (`b17fd43`) — do **not** merge into `main` until the Preview URL passes `/api/health`, `/api/analyze`, Python/JS static analysis, Java/C++ unsupported checks, Dashboard metrics, History, and Settings verification.

---

## 4. Known Risks & Limitations

- **6 `npm audit` advisories** (`3 moderate`, `3 high`, `0 critical`) remain in `@vercel/node@36.0.0` transitive chains (`@fastify/busboy`, `undici`, `glob`, `minimatch`, `tar`), documented in [`SECURITY.md`](../SECURITY.md).
- **Per-Instance Rate Limiting:** [`api/_lib/rateLimit.ts`](../api/_lib/rateLimit.ts) uses an in-memory sliding window per warm serverless instance (not globally distributed across cold starts).
- **Live Gemini Unverified:** Real Gemini API responses have not yet been tested against a live `GEMINI_API_KEY`.
