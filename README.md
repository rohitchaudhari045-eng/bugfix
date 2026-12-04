# BugFix

**Find Bugs. Fix Code.**

BugFix is an enterprise-grade code assessment and improvement platform built with React, TypeScript, Vite, and Monaco Editor. It provides local, zero-execution static code analysis for **Python** and **JavaScript**, plus a Vercel serverless API scaffold (`/api/analyze`) prepared for future AI integration.

## Features

- **Code Analyzer:** Monaco-powered editor with syntax highlighting for Python, JavaScript, Java, and C++, line/character status bar, Reset/Clear actions, and clickable `Line X` jump navigation.
- **Local Static Analysis Engine:** Purely client-side, rule-based checks for **Python** and **JavaScript** organized into **Bugs**, **Security**, **Code Quality**, and **Suggestions** with severity levels (`Critical`, `High`, `Medium`, `Low`, `Info`), snippets, explanations, and improvement suggestions.
- **Honest Unsupported-Language Handling:** Java and C++ clearly report `Unsupported` status without fabricating findings.
- **Dashboard, History & Settings:** Workspace overview, empty-state Analysis History placeholder, and live Monaco editor preferences (font size, tab size, minimap, word wrap, line numbers).
- **Backend API Scaffold:** `POST /api/analyze` ([api/analyze.ts](api/analyze.ts)) with Zod request validation and server-only `GEMINI_API_KEY` configuration (currently returning `501 Not Implemented` until AI integration is enabled).

## Scripts

```bash
npm run dev       # Start local Vite development server
npm run build     # Type-check (tsc -b) and build production bundle
npm run lint      # Run ESLint
node --test tests/jsRules.test.ts tests/pythonRules.test.ts tests/unsupportedLanguages.test.ts
```

## Security

See [SECURITY.md](SECURITY.md) for the dependency security audit and remediation policy.
