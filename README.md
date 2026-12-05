# BugFix

**Find Bugs. Fix Code.**

BugFix is an AI-powered code assessment and improvement tool built with React, TypeScript, Vite, Monaco Editor, and Vercel Node.js Serverless Functions. It combines instant, zero-execution client-side static analysis for **Python** and **JavaScript** with an optional Google Gemini hybrid analysis backend (`/api/analyze`), IndexedDB scan history, and configurable rate limiting.

> **Current Verification Note:** Local static analysis, API validation, rate limiting, IndexedDB history, and mocked Gemini SDK flows are verified by automated tests. **Live Google Gemini API connectivity is not yet verified** against the live endpoint and requires configuring server-side `GEMINI_API_KEY` in `.env.local` (local) or Vercel Preview environment variables.

---

## Features

- **Monaco Code Editor:** Syntax highlighting for Python, JavaScript, Java, and C++, live line/character counter, Reset/Clear actions, and clickable `Line X:Y` jump navigation.
- **Local Static Analysis Engine (Python & JavaScript):** Purely client-side, zero-execution rule engine ([`src/engine/staticAnalyzer.ts`](src/engine/staticAnalyzer.ts)) organized into **Bugs**, **Security**, **Code Quality**, and **Suggestions** with severity (`Critical`, `High`, `Medium`, `Low`, `Info`), confidence (`high`, `medium`, `low`), code snippets, explanations, and fix suggestions (`50,000`-character input guard).
- **Hybrid AI Analysis (`POST /api/analyze`):** Optional server-side Google Gemini integration ([`api/analyze.ts`](api/analyze.ts), [`api/_lib/providers/geminiProvider.ts`](api/_lib/providers/geminiProvider.ts)) using `@google/genai` (`v1beta`, `GEMINI_RESPONSE_SCHEMA`, Zod validation, and static-first deduplication via [`mergeHybridReport`](src/engine/hybridMerger.ts)). Automatically falls back to local static results when AI is unconfigured (`503`) or unavailable.
- **Explicit Unsupported-Language Handling:** **Java** and **C++** are clearly marked `Unsupported` in both the UI and `/api/analyze` without fabricating findings or invoking Gemini.
- **IndexedDB Analysis History & Dashboard:** Persistent local history (`bugfix-history-db` in [`src/services/historyStore.ts`](src/services/historyStore.ts)) with dashboard metrics, language/severity filtering, search, and record deletion — **without storing raw submitted source code**.
- **Settings & Engine Status:** Live Monaco editor preferences (font size, tab size, minimap, word wrap, line numbers) and `/api/health` readiness inspection.

---

## Architecture Overview

1. **Client Static Pass:** User code is treated strictly as untrusted text (never executed) and scanned locally for Python or JavaScript.
2. **Health & Hybrid AI Pass:** The frontend checks `GET /api/health`. If the backend is reachable and `ai.configured` is `true`, [`requestRemoteAnalysis`](src/services/analyzeClient.ts) sends `POST /api/analyze` (`21s` client timeout), validates the JSON response at runtime, and merges unique AI findings with static findings.
3. **Serverless API (`api/`):**
   - `GET /api/health` ([`api/health.ts`](api/health.ts)): Reports service status, supported/unsupported languages, AI provider readiness (`provider`, `configured`), and rate-limit mode without exposing secrets.
   - `POST /api/analyze` ([`api/analyze.ts`](api/analyze.ts)): Enforces `POST` (`405`), `application/json` (`415`), `128 KB` body limit (`413`), Zod request validation (`400`), Upstash Redis REST / in-memory fallback rate limiting (`429`), `<untrusted_code>` prompt isolation, `15s` provider timeout (`504`), bounded transient `5xx` retry, and Zod output validation (`502`).

See [docs/BUGFIX_V1_ARCHITECTURE.md](docs/BUGFIX_V1_ARCHITECTURE.md) and [docs/BUGFIX_V1_API_SPEC.md](docs/BUGFIX_V1_API_SPEC.md) for detailed design docs.

---

## Installation & Local Development

### Prerequisites
- Node.js `22.x` or `24.x` (tested on `v24.21.0`)
- npm

### Setup
```bash
npm install
```

### Run Frontend Only (Local Static Analysis)
```bash
npm run dev
```

### Run Full-Stack Locally (Frontend + `/api/*` Serverless Functions)
1. Copy `.env.example` to `.env.local` (`.env.local` is gitignored):
   - Set `AI_PROVIDER=gemini` and enter your own `GEMINI_API_KEY=` locally, **or** set `AI_PROVIDER=none` to test without Gemini credentials.
2. Start Vercel's local dev server:
```bash
vercel dev
```

---

## Environment Variables (Server-Side Only)

Never prefix secrets with `VITE_` or commit `.env.local`. See [`.env.example`](.env.example).

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `AI_PROVIDER` | No | `none` | `gemini` to enable Gemini, or `none` to disable AI calls (`503`). |
| `GEMINI_API_KEY` | When `AI_PROVIDER=gemini` | — | Server-side Google Gemini API key (`process.env.GEMINI_API_KEY`). |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Optional Gemini model override. |
| `RATE_LIMIT_MAX_REQUESTS` | No | `20` | Max `/api/analyze` requests per window per client. |
| `RATE_LIMIT_WINDOW_MS` | No | `60000` | Rate-limit sliding window duration in milliseconds. |
| `UPSTASH_REDIS_REST_URL` | No | — | Optional HTTPS Upstash Redis REST URL for distributed rate limiting. |
| `UPSTASH_REDIS_REST_TOKEN` | No | — | Optional Upstash Redis REST token. |
| `RATE_LIMIT_SALT` | No | — | Optional salt for SHA-256 client IP hashing. |
| `RATE_LIMIT_FAIL_MODE` | No | `open` | `open` (in-memory fallback) or `closed` (`503` on Redis failure). |

---

## Verification & Testing Commands

```bash
# TypeScript checks (API/tests and app)
npx tsc -p tsconfig.node.json --noEmit --pretty false
npx tsc --noEmit --pretty false

# Lint and production build
npm run lint
npm run build

# Run all 12 unit & integration test suites (81 tests across 26 suites)
node --experimental-strip-types --test tests/jsRules.test.ts tests/pythonRules.test.ts tests/unsupportedLanguages.test.ts tests/apiAnalyze.test.ts tests/hybridGemini.test.ts tests/historyStore.test.ts tests/security.test.ts tests/phase9Polish.test.ts tests/distributedRateLimit.test.ts tests/analyzerIntelligence.test.ts tests/geminiPhase17b.test.ts tests/geminiPhase17cE2E.test.ts

# Dependency vulnerability audit
npm audit
```

---

## Security & Known Limitations

- **Zero Code Execution:** Submitted code is never executed; static rules inspect source text and Gemini prompts wrap user code inside `<untrusted_code>`.
- **No Raw Source Persistence:** IndexedDB history stores scan metadata, counts, and findings only.
- **Security Headers (`vercel.json`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- **Known Limitations:**
  - Live Gemini API connectivity is not yet verified in automated checks (all Gemini tests use mocked responses).
  - Without Upstash Redis credentials, rate limiting falls back to per-instance in-memory tracking.
  - Python and JavaScript static checks are rule/line-based; Java and C++ analysis is unsupported.

See [SECURITY.md](SECURITY.md) for the security policy and dependency audit details.
