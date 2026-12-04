# Security & Dependency Audit Policy

**Last Audit Date:** 4 December 2026

This document records the dependency security audit and remediation decisions for **BugFix**.

---

## 1. Resolved Advisories (Same-Major `overrides`)

The following vulnerabilities were remediated using same-major `overrides` in `package.json` while preserving `monaco-editor@0.58.0` and `@vercel/node@36.0.0`:

- **`dompurify`** updated to **`3.5.1`** (addresses `GHSA-qm7q-q8h9-jg8q` and `GHSA-hrxw-jjj6-2g2j` under `monaco-editor@0.58.0`).
- **`@vercel/static-config` nested `ajv`** updated to **`8.20.0`** (addresses `GHSA-2g4f-4pwh-qvx6`).
- **`@vercel/node` nested `path-to-regexp`** updated to **`6.3.0`** (addresses `GHSA-9wv6-86v2-598j`).

---

## 2. Remaining Audit Status

**Status:** **6 vulnerabilities** (**3 high**, **3 moderate**, **0 critical**)

> **Important Note:** These remaining vulnerabilities are **accepted temporarily** as upstream risks and are **not considered fixed**.

### Affected Dependency Chains

- `@vercel/node` -> `undici` -> `@fastify/busboy`
- `@vercel/node` -> `@vercel/nft` -> `glob` -> `minimatch`
- `@vercel/node` -> `@vercel/nft` -> `@mapbox/node-pre-gyp` -> `tar`

### Why Major-Version Overrides Were Avoided

Major-version `overrides` (such as forcing `undici` 5.x -> 6.x+, `@fastify/busboy` 2.x -> 3.x+, `glob` 13.x -> 14.x+, `minimatch` 10.x -> 11.x+, or `tar` 7.x -> 8.x+) were **intentionally avoided** because they cross major semver boundaries and violate declared dependency ranges under `@vercel/node@36.0.0`, `@vercel/nft@1.10.0`, and `@mapbox/node-pre-gyp@2.0.3`, creating compatibility and runtime breakage risks in Vercel's build/serverless toolchain.

None of these `@vercel/node` transitive dependencies are bundled into the client-side Vite production build (`dist/`).

---

## 3. Dependency Maintenance Policy

- **Never use `npm audit fix --force`** on the current dependency tree. Doing so attempts to downgrade `@vercel/node` from `36.0.0` to `4.0.0`, which is a breaking downgrade.
- **Reassess** when stable upstream Vercel dependencies (`@vercel/node` newer than `36.0.0` and `@mapbox/node-pre-gyp` supporting `tar@^8.0.0`) are released.
- **Always re-run verification** after any dependency or lockfile change:
  ```bash
  npm audit
  npm run build
  npm run lint
  node --test tests/jsRules.test.ts tests/pythonRules.test.ts tests/unsupportedLanguages.test.ts
  ```
