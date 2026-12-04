# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Software developers, security-minded engineers, and code reviewers inspecting snippets for bugs, security risks, code quality issues, and refactoring suggestions.

## Product Purpose

**BugFix** (*Find Bugs. Fix Code.*) is a developer code assessment and improvement platform featuring a Monaco-powered editor and structured diagnostics across four categories: **Bugs**, **Security**, **Code Quality**, and **Suggestions**.

## Positioning

Local-first, zero-execution static code analysis in the browser for Python and JavaScript, paired with a Vercel serverless API scaffold (`/api/analyze`) prepared for future AI integration.

## Operating Context

- **Primary Mode:** Operate (dark-themed developer workbench).
- **Core Surfaces:** Dashboard, Code Analyzer (Monaco Editor + Results Panel), Analysis History, and Settings.
- **Supported Runtimes:** Python and JavaScript (local rule-based static analysis); Java and C++ (editor support with explicit unsupported-analysis notices).

## Capabilities and Constraints

- Never executes user-submitted code.
- Never fabricates AI analysis results or fake history records.
- Never exposes `GEMINI_API_KEY` or server secrets in frontend code.
- `/api/analyze` validates requests with Zod and returns `501 Not Implemented` until AI integration is enabled.

## Brand Commitments

- **Product Name:** BugFix
- **Tagline:** Find Bugs. Fix Code.
- **Brand Personality:** Premium Enterprise Software — restrained, high-contrast, scan-friendly, and free of decorative clutter.
