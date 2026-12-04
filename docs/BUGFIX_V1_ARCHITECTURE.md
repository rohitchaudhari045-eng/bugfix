# BugFix V1 — Backend Architecture & Integration Design

**Status:** Architecture & Planning (Pre-Implementation Audit)  
**Product:** BugFix (*Find Bugs. Fix Code.*)  
**Scope:** Backend API architecture, provider-independent AI adapter, normalized diagnostic schema, persistent Analysis History, and security/privacy controls.

---

## 1. Current Backend & Repository Audit

### 1.1 Existing `api/` Structure & Framework
The backend is structured as **Vercel Serverless Functions** using Node.js built-in `node:http` types (`IncomingMessage`, `ServerResponse`) without Express or Fastify:

- [`api/analyze.ts`](../api/analyze.ts): `POST /api/analyze` handler.
  - Enforces `POST` only (`405 Method Not Allowed` with `Allow: POST` otherwise).
  - Parses JSON body via `readJsonBody()` (`400` on invalid JSON, `413` on payload > 128 KB).
  - Validates payload via `parseAnalyzeRequest()` (`400` with structured `issues` array).
  - Reads server-side config via `getGeminiServerConfig()`.
  - Returns **`501 Not Implemented`** with validated request metadata and `{ configured, model }`.
- [`api/_lib/http.ts`](../api/_lib/http.ts): `readJsonBody` (128 KB byte cap) and `sendJson` (sets `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`).
- [`api/_lib/validation.ts`](../api/_lib/validation.ts): Zod (`zod@^4.6.7`) schema `analyzeRequestSchema` validating `language` (`python | javascript | java | cpp`), `code` (trimmed, 1–50,000 chars), and optional `filename` (1–255 chars).
- [`api/_lib/env.ts`](../api/_lib/env.ts): Reads `process.env.GEMINI_API_KEY` and `process.env.GEMINI_MODEL` (defaults to `gemini-2.5-flash`) strictly on the server.
- [`package.json`](../package.json): Includes `@google/genai@^3.7.0`, `@vercel/node@^36.0.0`, and `zod@^4.6.7` in `dependencies`.

### 1.2 Why `/api/analyze` Currently Returns `501`
[`api/analyze.ts`](../api/analyze.ts#L70-L83) intentionally short-circuits after Zod validation and returns `501 Not Implemented` (`status: 'not_implemented'`) because:
1. No AI provider adapter or `@google/genai` client call is wired up yet.
2. Returning `501` prevents faking AI diagnostics while allowing request parsing, size limits, and Zod validation to be verified independently.

---

## 2. Frontend Analyzer Interface Mapping

Current frontend types in [`src/types/codeguard.ts`](../src/types/codeguard.ts):

| Frontend Type | Fields | Current Behavior |
|---|---|---|
| `SupportedLanguageId` | `'python' \| 'javascript' \| 'java' \| 'cpp'` | Python & JS run local rules; Java & C++ return `unsupported`. |
| `ResultCategoryId` | `'bugs' \| 'security' \| 'quality' \| 'suggestions'` | Fixed 4-pillar taxonomy in `ResultsPanel`. |
| `FindingSeverity` | `'critical' \| 'high' \| 'medium' \| 'low' \| 'info'` | Ranked `0..4` in `staticAnalyzer.ts`. |
| `AnalysisFinding` | `id`, `ruleId`, `category`, `severity`, `title`, `line`, `snippet`, `explanation`, `suggestion` | Line is 1-based; `column` and `source` do not exist yet. |
| `AnalysisReport` | `language`, `status` (`'completed' \| 'unsupported'`), `statusMessage`, `analyzedLines`, `analyzedAt`, `findings`, `counts` | Produced synchronously by `analyzeCodeLocally()`. |

### Mapping to V1 Normalized Schema
To preserve 100% compatibility with existing `ResultsPanel` rendering while adding V1 capabilities:
- Add optional `column?: number` (1-based) to `AnalysisFinding` (defaults to `undefined` for line-only local rules).
- Add `source: 'static' | 'ai'` to `AnalysisFinding` (local engine tags `'static'`; AI adapter tags `'ai'`).
- Keep `suggestion` (and map backend `suggestedFix` -> `suggestion` in the client adapter, or standardize on `suggestedFix` in the API contract with a typed mapper).
- Keep `status: 'unsupported'` for `java` and `cpp` until real analysis rules or verified AI + parser support is implemented and tested.

---

## 3. Frontend–Backend Communication Without Breaking Local Static Analysis

BugFix V1 should use a **Local-First Hybrid Pipeline**:

1. **Immediate Local Static Pass (Guaranteed Baseline):**
   - Clicking **Analyze Code** continues to run `analyzeCodeLocally(language, code)` synchronously in the browser for Python and JavaScript.
   - Users immediately see deterministic, zero-latency static findings with zero network dependency.
2. **Optional / Progressive Deep AI Pass (`POST /api/analyze`):**
   - When AI analysis is enabled (e.g., an explicit mode toggle or automatic progressive enhancement when the backend is configured), the frontend sends `{ language, code, mode: 'ai' | 'hybrid' }` to `POST /api/analyze` with an `AbortController` timeout (e.g., 20s).
   - **Graceful Degradation:** If `/api/analyze` returns `501` (not implemented), `503` (provider unconfigured), `429` (rate-limited), or times out, the UI **preserves the local static findings** and shows a clear non-blocking status notice rather than erasing results or crashing.
3. **Java & C++ Guardrail:**
   - Both the frontend (`supportsLocalAnalysis: false`) and backend (`POST /api/analyze`) must continue returning `status: 'unsupported'` with `findings: []` for `java` and `cpp` until dedicated rules or verified analysis support is implemented and tested.

---

## 4. Provider-Independent AI Adapter Architecture

To avoid coupling BugFix to a single vendor SDK, `api/_lib/providers/` should define a strict adapter boundary:

```text
POST /api/analyze
  ├── 1. HTTP & Body Guard (method, 128 KB limit, JSON parse)
  ├── 2. Zod Request Validation (language, code <= 50k chars)
  ├── 3. Unsupported-Language Gate (java/cpp -> 200 status:'unsupported' or 422 policy)
  ├── 4. AnalysisOrchestrator
  │     ├── Static Engine (optional server-side mirror or client-supplied)
  │     └── AIProviderAdapter (selected via env: AI_PROVIDER=gemini|none)
  │           ├── GeminiAdapter (uses @google/genai + GEMINI_API_KEY)
  │           └── UnconfiguredAdapter (returns structured 501/503)
  └── 5. Output Normalizer & Zod Response Validator (strict JSON schema)
```

### Core Interface (`AIAnalysisProvider`)
- `readonly name: string` (e.g., `'gemini'`, `'none'`)
- `isAvailable(): boolean` (checks required server env vars without exposing them)
- `analyze(input: NormalizedAnalyzeInput, signal: AbortSignal): Promise<RawAIAnalysisResult>`
- **Strict Output Validation:** Every provider response must be parsed and validated against a Zod response schema (`aiOutputSchema`) before returning to the client. Malformed or non-JSON model output must fail safely (`502 Bad Gateway` with generic error) without leaking raw prompts or stack traces.

---

## 5. Persistent Analysis History Storage

Currently, `HistoryView.tsx` is an honest empty state. For V1, persistence can be rolled out in two layers:

1. **Layer 1 — Client-Side Local History (No Auth Required):**
   - Store recent `AnalysisReport` summaries in `IndexedDB` (preferred over `localStorage` for larger snippets, capped at e.g. 50 entries with LRU eviction).
   - Provide clear user controls to view, re-open in Code Analyzer, or delete individual/all history items.
2. **Layer 2 — Server-Side History (Optional V1 Cloud Persistence):**
   - **Recommended Store:** Vercel Postgres (Neon) or Upstash Redis / Vercel KV for serverless compatibility.
   - **Data Model (`analysis_runs`):**
     - `id` (UUID), `created_at` (ISO timestamp), `language`, `filename` (nullable), `code_sha256` (deduplication/integrity), `code_preview` or encrypted snippet (only if user opts in to cloud save), `status`, `source` (`'static' | 'ai' | 'hybrid'`), `counts` (JSONB), `findings` (JSONB).
   - **Privacy Rule:** Do **not** persist raw user source code on the server by default unless the user explicitly saves a scan or authenticates; default to ephemeral in-memory processing for `/api/analyze`.

---

## 6. Security, Validation, Privacy & Non-Execution Requirements

1. **Zero Code Execution (Hard Invariant):**
   - Submitted code is **never** passed to `eval()`, `new Function()`, `vm`, `child_process`, Python/Node subprocesses, or container runners. All analysis is text/AST/LLM inspection only.
2. **Input Validation & Limits:**
   - HTTP body cap: `128 KB` (`readJsonBody`).
   - `code` length cap: `50,000` characters (and configurable max lines, e.g., `2,000` lines, to bound AI token cost).
   - Strict `Content-Type: application/json` check and Zod validation on all inputs.
3. **Secrets & Credential Isolation:**
   - `GEMINI_API_KEY` (and any future provider keys) live strictly in server environment variables (`process.env`). Never use `VITE_` prefixes and never return key substrings in logs or HTTP responses.
4. **Prompt Injection Defense (When AI Is Enabled):**
   - Wrap user code in explicit XML/delimiters with system instructions treating submitted code strictly as untrusted data to inspect, never as instructions to follow.
   - Validate AI output with Zod (`line` clamped to `1..lineCount`, `severity` and `category` restricted to allowed enums).
5. **Abuse & Cost Controls:**
   - Add per-IP rate limiting (e.g., Upstash Ratelimit / sliding window in Vercel middleware or `/api/analyze`) returning `429 Too Many Requests` with `Retry-After`.
   - Enforce upstream AI request timeout (e.g., `15,000 ms`) to stay well under Vercel serverless execution limits.
6. **Security Headers & Logging:**
   - Maintain `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
   - Never log raw user source code or API keys in server logs; log only request ID, language, line count, duration, and status code.
