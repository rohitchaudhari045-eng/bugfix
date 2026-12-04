# Security & Dependency Audit Policy

**Last Audit Date:** 4 December 2026

This document records the dependency security audit and remediation for **BugFix**.

---

## 1. Current Audit Status

- **`npm audit`:** **0 vulnerabilities** (0 critical, 0 high, 0 moderate, 0 low) across 209 audited packages.

---

## 2. Remediations Applied

1. **Client-Side `dompurify` Override (`package.json`):**
   - `dompurify` is overridden to `^3.5.1` under `monaco-editor@0.58.0` (resolves `GHSA-qm7q-q8h9-jg8q` and `GHSA-hrxw-jjj6-2g2j` without downgrading Monaco Editor).
2. **Removed Unused `@vercel/node@36.0.0` Dependency (Phase 13B):**
   - `@vercel/node` was not imported anywhere in `src/`, `api/`, or `tests/` (serverless handlers use Node's built-in `node:http` types, and Vercel provides the runtime wrapper at deploy time).
   - Removing `@vercel/node` and its scoped overrides eliminated all 6 remaining transitive advisories (`@fastify/busboy`, `undici`, `glob`, `minimatch`, `tar`) and pruned 100 unused transitive packages.
3. **Distributed Rate Limiting (Phase 14B):**
   - `api/_lib/rateLimit.ts` supports atomic Upstash Redis REST rate limiting (1,500 ms timeout, SHA-256 salted IP hashing, `x-vercel-forwarded-for` priority) with fail-open fallback to the per-instance in-memory limiter (or `RATE_LIMIT_FAIL_MODE=closed` -> `503`). Zero new npm packages were added.

---

## 3. Dependency Maintenance Policy

- **Never use `npm audit fix --force`** blindly.
- **Always re-run verification** after any dependency or lockfile change:
  ```bash
  npm audit
  npm run build
  npm run lint
  node --test tests/jsRules.test.ts tests/pythonRules.test.ts tests/unsupportedLanguages.test.ts tests/apiAnalyze.test.ts tests/hybridGemini.test.ts tests/historyStore.test.ts tests/security.test.ts tests/phase9Polish.test.ts
  ```
