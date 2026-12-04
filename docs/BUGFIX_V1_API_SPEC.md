# BugFix V1 — API Specification

**Base Path:** `/api`  
**Transport:** HTTPS / JSON (`Content-Type: application/json; charset=utf-8`)  
**Current Implementation Status:** `POST /api/analyze` validates requests and returns `501 Not Implemented`. All V1 schemas below define the target contract.

---

## 1. Endpoints Overview

| Method | Path | Purpose | Current Status |
|---|---|---|---|
| `POST` | `/api/analyze` | Validate and analyze code snippet | Implemented as `501` validation scaffold |
| `GET` | `/api/health` | Report service & provider readiness (no secrets) | Planned (V1) |
| `GET` | `/api/history` | List saved analysis runs (if cloud persistence enabled) | Planned (V1) |
| `DELETE` | `/api/history/:id` | Delete a saved analysis run | Planned (V1) |

---

## 2. `POST /api/analyze`

### 2.1 Request Headers
- `Content-Type: application/json`
- Max raw body size: `131,072` bytes (`128 KB`).

### 2.2 Request Body Schema (Zod)

```json
{
  "language": "python | javascript | java | cpp",
  "code": "string (trimmed, 1..50000 chars)",
  "filename": "string (optional, trimmed, 1..255 chars)",
  "mode": "ai | hybrid (optional, V1 extension; default: 'hybrid')"
}
```

### 2.3 Normalized Response Schema (`200 OK`)

```json
{
  "requestId": "req_01J...",
  "language": "python",
  "status": "completed",
  "statusMessage": "Completed analysis across 12 lines — 2 findings detected.",
  "source": "ai",
  "analyzedLines": 12,
  "analyzedAt": "2026-12-04T18:04:01.000Z",
  "counts": {
    "bugs": 1,
    "security": 1,
    "quality": 0,
    "suggestions": 0
  },
  "findings": [
    {
      "id": "ai-security-L3-C14",
      "ruleId": "dynamic-code-eval",
      "category": "security",
      "severity": "critical",
      "title": "Arbitrary code execution via eval()",
      "line": 3,
      "column": 14,
      "snippet": "result = eval(user_input)",
      "explanation": "eval() executes arbitrary Python expressions from untrusted input.",
      "suggestedFix": "Use ast.literal_eval() for literals or explicit parsing.",
      "source": "ai"
    }
  ]
}
```

#### Field Specifications (`findings[]`)

| Field | Type | Constraints / Notes |
|---|---|---|
| `id` | `string` | Unique deterministic or UUID identifier per finding |
| `ruleId` | `string` | Machine-readable rule/check slug |
| `category` | `'bugs' \| 'security' \| 'quality' \| 'suggestions'` | Matches BugFix UI pillars |
| `severity` | `'critical' \| 'high' \| 'medium' \| 'low' \| 'info'` | Matches `FindingSeverity` |
| `title` | `string` | Concise 1-line summary (max 140 chars) |
| `line` | `number` | 1-based integer, clamped to `1..analyzedLines` |
| `column` | `number \| null` | Optional 1-based column (`null` if line-level) |
| `snippet` | `string` | Trimmed source line (max 120 chars) |
| `explanation` | `string` | Why the pattern is risky or suboptimal |
| `suggestedFix` | `string` | Actionable remediation guidance (mapped to `suggestion` in UI) |
| `source` | `'static' \| 'ai'` | Identifies whether finding came from deterministic rules or AI |

### 2.4 Unsupported Language Response (`java` / `cpp`)

Until Java and C++ analyzers are genuinely implemented and tested, `/api/analyze` returns `status: 'unsupported'` with `findings: []`:

```json
{
  "requestId": "req_01J...",
  "language": "java",
  "status": "unsupported",
  "statusMessage": "Advanced analysis for Java is not yet supported.",
  "source": "static",
  "analyzedLines": 15,
  "analyzedAt": "2026-12-04T18:04:01.000Z",
  "counts": {
    "bugs": 0,
    "security": 0,
    "quality": 0,
    "suggestions": 0
  },
  "findings": []
}
```

### 2.5 Error Responses

| HTTP Status | `error` | Trigger Condition |
|---|---|---|
| `400` | `Bad Request` / `Validation Error` | Malformed JSON or Zod schema failure (`issues: [{ field, message }]`) |
| `405` | `Method Not Allowed` | Non-`POST` request (includes `Allow: POST` header) |
| `413` | `Payload Too Large` | Request body exceeds `128 KB` |
| `429` | `Too Many Requests` | Rate limit exceeded (includes `Retry-After`) |
| `501` | `Not Implemented` | Current scaffold state when AI provider is not wired |
| `502` | `Bad Gateway` | Upstream AI provider returned invalid/unparseable output |
| `503` | `Service Unavailable` | AI provider enabled but credentials missing/misconfigured |
| `504` | `Gateway Timeout` | Upstream AI provider exceeded request timeout |

---

## 3. `GET /api/health` (Planned V1)

Returns non-sensitive operational status:

```json
{
  "status": "ok",
  "supportedLanguages": ["python", "javascript"],
  "unsupportedLanguages": ["java", "cpp"],
  "ai": {
    "provider": "gemini",
    "configured": false
  }
}
```

> **Security Rule:** Never include `GEMINI_API_KEY`, key prefixes, or environment dumps in `/api/health` or any error payload.
