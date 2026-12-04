# BugFix V1 — Phase 15A: Static Analyzer Intelligence Audit

**Audit Date:** 4 December 2026  
**Branch:** `preview/phase9-polish` (`b17fd43`)  
**Scope:** [`src/engine/staticAnalyzer.ts`](../src/engine/staticAnalyzer.ts), [`src/engine/pythonRules.ts`](../src/engine/pythonRules.ts), [`src/engine/jsRules.ts`](../src/engine/jsRules.ts), [`src/engine/ruleHelpers.ts`](../src/engine/ruleHelpers.ts), [`src/engine/hybridMerger.ts`](../src/engine/hybridMerger.ts).

---

## 1. Current Architecture Summary

- **Execution Model:** Synchronous, zero-execution line-by-line regex/character-scanner engine running in the browser (`analyzeCodeLocally`).
- **Languages:**
  - **Python** (`12` rules across `bugs`, `security`, `quality`, `suggestions`): mutable default args, bare `except:`, `== None`, `eval()`/`exec()`, `shell=True`/`os.system()`, `pickle.load(s)`, hardcoded secrets, `import *`, `print()`, >100-char lines, `TODO`/`FIXME`, missing return type hints.
  - **JavaScript** (`11` rules across `bugs`, `security`, `quality`, `suggestions`): `eval()`/`new Function()`, `.innerHTML`/`document.write()`, hardcoded secrets, `=` in `if()`, `NaN` equality, `==`/`!=`, empty `catch`, `var`, `console.log()`, >100-char lines, `TODO`/`FIXME`.
  - **Java & C++:** Intentionally return `status: 'unsupported'` with `findings: []`.
- **Strengths:** Single-pass `stripStringsAndLineComment()` avoids URL/`#` truncation bugs; tracks Python `"""`/`'''` docstrings and JS `/* ... */` block comments; sorts by severity then line; zero code execution.

---

## 2. Verified Weaknesses & Gaps

1. **No `confidence` Signal:** Heuristic rules (e.g., `py-missing-return-hint`, `js-assignment-in-condition`) and deterministic syntax rules (`py-bare-except`, `js-var-declaration`) are indistinguishable to users.
2. **Missing `column` Population:** `AnalysisFinding` and `ResultsPanel` already support `column?: number` (`Line X:Col Y`), but neither Python nor JS rules populate `column` from regex match indices.
3. **Rule Overlap (`js-nan-comparison` + `js-loose-equality`):** `return result == NaN;` fires both `js-nan-comparison` (High) and `js-loose-equality` (Medium) on the same `==` operator, inflating finding counts.
4. **Mid-Line Block Comment Blind Spot (`jsRules.ts`):** `const x = 1; /* start` only checks `trimmed.startsWith('/*')`, so subsequent lines inside that block comment are scanned as code (false positives).
5. **High-Value Rule Gaps:**
   - **Python:** Unused imports, unreachable code after `return`/`raise`/`break`/`continue`, `open(...)` without `with`, unsafe `yaml.load()` without `SafeLoader`, `verify=False` TLS bypass, weak hashes (`md5`/`sha1`).
   - **JavaScript:** Unused ES imports, `new Promise(async ...)` anti-pattern, `setTimeout("string")` / `setInterval("string")` dynamic eval, `outerHTML`/`insertAdjacentHTML` DOM sinks, self-comparison (`x === x`), constant conditions (`if (true)`).
6. **Input Size Guardrail:** `analyzeCodeLocally` has no explicit line/character guardrail for huge pastes (>50,000 chars), unlike `POST /api/analyze`.

---

## 3. Heuristic vs. Parser-Based Boundary

BugFix's local engine uses **heuristic, line-based scanning** (not a full Python/JS AST parser). It will **never** claim complete language coverage: multi-line expressions, scope-aware dataflow, and cross-file type inference remain out of scope for the local regex engine and are clearly labeled as heuristic static checks.

---

## 4. Compatibility & Product Integration Check

- Adding optional `confidence?: 'high' | 'medium' | 'low'` and populating `column?: number` on `AnalysisFinding` is **100% backward-compatible** with:
  - Existing IndexedDB records (`isValidHistoryRecord()` in `historyStore.ts` does not reject new optional fields).
  - `DashboardView` metrics, `HistoryView` filters/detail view, `ResultsPanel`, and `mergeHybridReport()`.
  - Java and C++ `status: 'unsupported'` behavior.
