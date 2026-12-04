# BugFix V1 — Phase 16A: Vercel Preview Deployment Checklist

**Target Branch:** `preview/phase9-polish`  
**Production Branch (Do Not Modify):** `main`  
**Repository:** `https://github.com/rohitchaudhari045-eng/bugfix`

---

## 1. Pre-Deployment Git & Code Verification

- [ ] Confirm current branch is `preview/phase9-polish` (not `main`).
- [ ] Review all 18 modified files and 11 untracked files in the working tree.
- [ ] Verify no `.env`, `.env.local`, credentials, or `node_modules` are staged.
- [ ] Verify local checks pass before pushing:
  - [ ] `npm audit` -> `found 0 vulnerabilities`
  - [ ] `npm run build` -> exits `0`
  - [ ] `npm run lint` -> exits `0`
  - [ ] `node --test tests/jsRules.test.ts tests/pythonRules.test.ts tests/unsupportedLanguages.test.ts tests/apiAnalyze.test.ts tests/hybridGemini.test.ts tests/historyStore.test.ts tests/security.test.ts tests/phase9Polish.test.ts tests/distributedRateLimit.test.ts tests/analyzerIntelligence.test.ts` -> `61` passed, `0` failed
- [ ] Commit and push the approved Phase 13B–15B changes to `origin preview/phase9-polish` (without `--force` and without touching `main`).

---

## 2. Manual Vercel Dashboard Verification

- [ ] **Git Settings:** Confirm **Production Branch** is `main` so `preview/phase9-polish` deploys strictly as a **Preview** environment.
- [ ] **Runtime:** Confirm **Node.js Version** is `22.x` or `24.x`.
- [ ] **Build Settings:** Confirm `vercel.json` overrides are respected (`Framework Preset: Vite`, `Build Command: npm run build`, `Output Directory: dist`).
- [ ] **Preview Environment Variables:**
  - [ ] Set `AI_PROVIDER=none` (recommended for initial credential-free Preview verification).
  - [ ] Optional (if testing distributed rate limiting in Preview): set `UPSTASH_REDIS_REST_URL` (`https://...`), `UPSTASH_REDIS_REST_TOKEN`, `RATE_LIMIT_SALT`, and `RATE_LIMIT_FAIL_MODE=open`.
  - [ ] Confirm no secrets use a `VITE_` prefix.
- [ ] **Repository Privacy (Hackathon Readiness):** If making the GitHub repository public, confirm `.env` / `.env.local` are ignored and no secrets exist in Git history.

---

## 3. Post-Deployment Preview Smoke Tests

After Vercel finishes building the Preview URL from `preview/phase9-polish`:

- [ ] **SPA & Security Headers:**
  - [ ] Open the Preview URL in a browser and verify the BugFix V1 UI loads cleanly with Monaco Editor.
  - [ ] Inspect response headers to confirm `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.
- [ ] **Client-Side Static Analysis (`AI_PROVIDER=none`):**
  - [ ] Run Python and JavaScript static analysis and verify findings (including severity, confidence, and line/column locations) render properly.
  - [ ] Verify inputs > `50,000` characters trigger the clean error guard rather than freezing.
  - [ ] Verify unsupported languages (`java`, `cpp`) return the clean unsupported state.
  - [ ] Verify IndexedDB history saves and reloads past analyses.
- [ ] **Serverless API Endpoints (Excluded from SPA Rewrite):**
  - [ ] `GET /api/health` returns JSON health status (not `index.html`).
  - [ ] `POST /api/analyze` with `AI_PROVIDER=none` returns HTTP `503` JSON (not `index.html` and no unhandled 500 crash).
