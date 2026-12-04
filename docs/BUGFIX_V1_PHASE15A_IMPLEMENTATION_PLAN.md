# BugFix V1 — Phase 15A: Static Analyzer Improvement Plan

**Date:** 4 December 2026  
**Verdict:** **READY FOR IMPLEMENTATION**

---

## 1. Prioritized Rule & Engine Improvements

### Priority 1 — Engine Correctness & Finding Quality
1. Add `confidence?: 'high' | 'medium' | 'low'` to `AnalysisFinding` (`src/types/codeguard.ts`) and `createFinding()` (`ruleHelpers.ts`), defaulting cleanly for backward compatibility.
2. Populate 1-based `column` from regex match indices (`match.index + 1`) across Python and JS rules.
3. Prevent `js-nan-comparison` + `js-loose-equality` double-counting on `== NaN` / `!= NaN`.
4. Fix mid-line `/* ... */` block-comment state tracking in `jsRules.ts`.
5. Add a safe input-size guard in `staticAnalyzer.ts` (matching the 50,000-char API limit or capping scanned lines with a clear notice).

### Priority 2 — High-Value Python Rules (Heuristic)
- `py-unused-import` (`quality`, `low`, `medium` confidence): Detect `import name` / `from mod import name` not referenced elsewhere in non-comment lines.
- `py-unreachable-code` (`bugs`, `medium`, `medium` confidence): Detect statements immediately following `return`/`raise`/`break`/`continue` at the same indentation inside a block.
- `py-open-without-with` (`quality`, `medium`, `medium` confidence): Detect `= open(` not inside a `with ... as ...:` statement.
- `py-unsafe-yaml` (`security`, `high`, `high` confidence): Detect `yaml.load(` without `SafeLoader` / `CSafeLoader` / `Loader=`.
- `py-tls-verify-false` (`security`, `high`, `high` confidence): Detect `verify=False` in HTTP client calls.
- `py-weak-hash` (`security`, `medium`, `high` confidence): Detect `hashlib.md5(` / `hashlib.sha1(`.

### Priority 3 — High-Value JavaScript Rules (Heuristic)
- `js-unused-import` (`quality`, `low`, `medium` confidence): Detect `import ident` / `import { ident }` not referenced elsewhere in non-comment lines.
- `js-promise-async-executor` (`bugs`, `high`, `high` confidence): Detect `new Promise(async ...)` anti-pattern.
- `js-string-timer-eval` (`security`, `high`, `high` confidence): Detect `setTimeout("...")` / `setInterval("...")` with string literal first argument.
- `js-self-comparison` (`bugs`, `medium`, `high` confidence): Detect `ident === ident` / `ident == ident`.
- `js-additional-dom-sinks` (`security`, `high`, `high` confidence): Extend `js-dom-xss` to cover `.outerHTML =` and `.insertAdjacentHTML(`.

---

## 2. False-Positive Mitigations

- Mask string literals and strip comments before scanning unused imports or identifier references.
- Exclude `except` / `elif` / `else` / `finally` / `def` / `class` lines from `py-unreachable-code` when indentation decreases or a new branch starts.
- Assign `confidence: 'medium'` to heuristic checks (unused imports, unreachable code, `open()` without `with`) and `confidence: 'high'` to direct pattern matches (`eval()`, `yaml.load()`, `verify=False`, `new Promise(async)`).

---

## 3. Test Plan (Phase 15B)

Add `tests/analyzerIntelligence.test.ts` (zero code execution) covering:
1. All new Python & JS rules (positive detection + exact 1-based `line` and `column` + `severity` + `confidence`).
2. Clean code & false-positive prevention (strings, comments, docstrings, mid-line `/* ... */`, `yaml.load(..., Loader=SafeLoader)`, `with open(...)`).
3. Duplicate prevention (`== NaN` emits `js-nan-comparison` without duplicate `js-loose-equality`).
4. Malformed/incomplete code & large input (>50,000 chars) handling without throwing.
5. Full regression against all 54 existing tests, `npm run build`, and `npm run lint`.

---

## 4. Implementation Sequence

1. Extend `AnalysisFinding` with optional `confidence` and `column` support in `ruleHelpers.ts`.
2. Fix JS mid-line block comments, `== NaN` deduplication, and add `column` + Priority 2/3 rules in `pythonRules.ts` and `jsRules.ts`.
3. Render optional `confidence` badge cleanly in `ResultsPanel.tsx` and `HistoryView.tsx` (without breaking existing styles).
4. Add `tests/analyzerIntelligence.test.ts` and run full verification (`npm run build`, `npm run lint`, `node --test tests/*.test.ts`).
