# BugFix V1 — Implementation Roadmap

**Prerequisites:** Frontend MVP verified (`npm run build`, `npm run lint`, 11 unit tests, 21 Playwright browser QA checks).  
**Constraint:** Do not execute user-submitted code, do not expose API keys, and keep Java/C++ marked `unsupported` until genuinely implemented and tested.

---

## Phase 1: Shared Normalized Schema & Contracts
**Goal:** Align frontend and backend types without breaking existing static analysis.

1. Extract shared diagnostic types (or mirror Zod schemas in `api/_lib/schema.ts`) supporting `column?: number`, `source: 'static' | 'ai'`, and `suggestedFix`.
2. Update `src/engine/staticAnalyzer.ts` to tag local findings with `source: 'static'` while keeping all existing Python/JS rules and tests passing.
3. Add unit tests for `api/_lib/validation.ts` and `api/analyze.ts` (`405`, `400`, `413`, `501` responses).

**Exit Criteria:** Existing 11 unit tests pass + new API validation unit tests pass + `npm run build` and `npm run lint` pass.

---

## Phase 2: Provider-Independent AI Adapter & Gemini Integration
**Goal:** Implement the server-side `AIAnalysisProvider` abstraction behind an explicit configuration check.

1. Create `api/_lib/providers/types.ts` (`AIAnalysisProvider` interface, `NormalizedAnalyzeInput`, `AIAnalysisOutput`).
2. Implement `api/_lib/providers/geminiProvider.ts` using `@google/genai` with:
   - Server-only `requireGeminiApiKey()` from `api/_lib/env.ts`.
   - Structured JSON output + strict Zod validation of every finding (`line` clamped to `1..lineCount`, enum checks).
   - `AbortController` timeout (15s) and safe error mapping (`502` / `503` / `504`).
   - Prompt framing that treats submitted code strictly as untrusted text.
3. Implement `api/_lib/providers/registry.ts` selecting provider via `AI_PROVIDER` env var.
4. Keep `java` and `cpp` returning `status: 'unsupported'` with `findings: []`.

**Exit Criteria:** Mocked provider unit tests verify valid normalization, malformed-JSON handling (`502`), missing-key handling (`503`), and `java`/`cpp` unsupported gating.

---

## Phase 3: Frontend Hybrid Client & Graceful Fallback
**Goal:** Connect `CodeAnalyzerView` to `/api/analyze` while preserving instant local static analysis.

1. Create `src/services/analyzeClient.ts` to call `POST /api/analyze` with `AbortController` timeout.
2. In `CodeAnalyzerView.tsx`:
   - Always run `analyzeCodeLocally()` first for instant deterministic feedback.
   - Optionally trigger `/api/analyze` when deep AI mode is requested; merge/deduplicate findings tagged with `source: 'ai'` vs `'static'`.
   - On `501`, `503`, `429`, or network failure, keep local static findings intact and display a non-blocking status notice.
3. Update `ResultsPanel.tsx` to display `Line X:Col Y` (when `column` is present) and a subtle `Static` / `AI` source badge per finding.

**Exit Criteria:** Browser QA verifies local static mode works offline/with `501` backend, and AI findings render cleanly when mocked/enabled.

---

## Phase 4: Persistent Analysis History
**Goal:** Replace the `HistoryView` empty state with real, user-controlled persistence.

1. **Client-side MVP:** Add `src/services/historyStore.ts` using `IndexedDB` (with LRU cap of 50 scans) to save completed scans locally, reopen them in `CodeAnalyzerView`, or clear history.
2. **Optional Cloud Persistence:** Add `GET /api/history` and `DELETE /api/history/:id` backed by Vercel Postgres/KV if multi-device sync is needed.

**Exit Criteria:** Scans persist across page reloads in `HistoryView`, and clear/delete actions update state immediately.

---

## Phase 5: Rate Limiting, Security Hardening & End-to-End Verification
**Goal:** Harden `/api/analyze` for production Vercel deployment.

1. Add per-IP rate limiting (`429 Too Many Requests` + `Retry-After`) in `api/_lib/rateLimit.ts`.
2. Verify `GEMINI_API_KEY` is never logged or returned in any response or error stack.
3. Run full verification suite:
   - `npm run build`
   - `npm run lint`
   - `node --test tests/*.test.ts`
   - Playwright browser QA across desktop (`1440×900`, `1280×800`) and mobile (`375×812`, `390×844`).
