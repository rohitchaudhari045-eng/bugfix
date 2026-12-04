# BugFix V1 — Production Readiness Checklist

**Last Updated:** 4 December 2026  
**Deployment Status:** Prepared — **NOT YET DEPLOYED**

---

## 1. Repository & Configuration Checks

- [x] `vercel.json` created (`framework: vite`, `buildCommand: npm run build`, `outputDirectory: dist`, SPA rewrite excluding `/api/*`, `maxDuration` for `api/analyze.ts`, security headers).
- [x] `.env.example` documents `AI_PROVIDER`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `RATE_LIMIT_*` without real secrets.
- [x] `.gitignore` excludes `.env`, `.env.*.local`, `*.local`, `dist`, and `node_modules`.
- [x] Zero `VITE_` secret variables exist in `src/` or `.env.example`.

## 2. Security & Privacy Controls

- [x] Submitted user code is never executed on client or server.
- [x] `POST /api/analyze` enforces `POST`-only (`405`), `application/json` (`415`), `128 KB` body cap (`413`), Zod validation (`400`), and per-instance rate limiting (`429`).
- [x] Error responses are sanitized (`502`/`503`/`504`) with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
- [x] IndexedDB Analysis History does not persist raw submitted source code and never syncs to a server.
- [ ] **Open Production Hardening Item:** Upgrade rate limiter from in-memory per-instance to distributed Redis/KV if high-traffic multi-instance protection is required.

## 3. Build, Lint & Automated Test Gates

- [x] `npm run build` (`tsc -b && vite build`) passes.
- [x] `npm run lint` (`eslint .`) passes.
- [x] All 40 unit/API/security/history tests pass (`node --test`).
- [ ] **Pending Live Deployment Gate:** Run `npm install` to sync `package-lock.json` with `package.json` `overrides` (`dompurify`, `ajv`, `path-to-regexp`) if not yet synced on CI/Vercel.
- [ ] **Pending Live Deployment Gate:** Verify `GET /api/health` and `POST /api/analyze` on the live Vercel preview URL.
- [ ] **Pending Live Gemini Gate:** If enabling Gemini in production, set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` in Vercel and verify one real end-to-end AI scan.

## 4. Known Unresolved Risks

- **6 `npm audit` advisories** (`3 high`, `3 moderate`, `0 critical`) remain in `@vercel/node@36.0.0` transitive dependencies (`undici`, `@fastify/busboy`, `glob`, `minimatch`, `tar`); documented in [`SECURITY.md`](../SECURITY.md).
- **Java & C++** remain explicitly `unsupported`.
