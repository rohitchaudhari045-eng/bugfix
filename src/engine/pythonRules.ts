import type { AnalysisFinding } from '../types/codeguard.ts'
import {
  columnFromMatch,
  createFinding,
  HARDCODED_SECRET_PATTERN,
  stripStringsAndLineComment,
} from './ruleHelpers.ts'

const PYTHON_MUTABLE_DEFAULT_RE =
  /^\s*(?:async\s+)?def\s+\w+\s*\([^)]*=\s*(?:\[\s*\]|\{\s*\}|set\s*\(\s*\))/
const PYTHON_BARE_EXCEPT_RE = /^\s*except\s*:/
const PYTHON_NONE_EQ_RE = /(?:==|!=)\s*None\b|\bNone\s*(?:==|!=)/
const PYTHON_EVAL_EXEC_RE = /(?:^|[^.\w])(?:eval|exec)\s*\(/
const PYTHON_SHELL_TRUE_RE = /\bshell\s*=\s*True\b/
const PYTHON_OS_SYSTEM_RE = /\bos\.system\s*\(/
const PYTHON_PICKLE_LOAD_RE = /\bpickle\.loads?\s*\(/
const PYTHON_WILDCARD_IMPORT_RE = /^\s*from\s+[\w.]+\s+import\s+\*/
const PYTHON_PRINT_RE = /(?:^|[^.\w])print\s*\(/
const PYTHON_DEF_RE = /^\s*(?:async\s+)?def\s+([a-zA-Z_]\w*)\s*\(/
const PYTHON_RETURN_HINT_RE = /\)\s*->\s*[^:]+:/
const PYTHON_TODO_RE = /#\s*(TODO|FIXME)\b/i

// New Phase 15B rules
const PYTHON_IMPORT_RE = /^\s*import\s+(.+)$/
const PYTHON_FROM_IMPORT_RE = /^\s*from\s+([\w.]+)\s+import\s+([^(*]+)$/
const PYTHON_TERMINATOR_RE = /^(?:return|raise|break|continue)\b/
const PYTHON_BLOCK_CONT_RE =
  /^(?:except|elif|else|finally|def|async\s+def|class|@)\b/
const PYTHON_OPEN_CALL_RE = /(?:^|[^.\w])open\s*\(/
const PYTHON_WITH_STMT_RE = /^\s*(?:async\s+)?with\b/
const PYTHON_YAML_LOAD_RE = /\byaml\.load\s*\(/
const PYTHON_SAFE_YAML_RE = /\b(?:SafeLoader|CSafeLoader)\b|\bLoader\s*=/
const PYTHON_VERIFY_FALSE_RE = /\bverify\s*=\s*False\b/
const PYTHON_WEAK_HASH_RE = /\bhashlib\.(?:md5|sha1)\s*\(/

interface PythonImportBinding {
  name: string
  line: number
  column: number
  rawLine: string
}

function countUnescapedTripleQuotes(
  line: string,
  delimiter: '"""' | "'''",
): number {
  let count = 0
  let idx = line.indexOf(delimiter)
  while (idx !== -1) {
    const precededByBackslash = idx > 0 && line[idx - 1] === '\\'
    if (!precededByBackslash) {
      count += 1
    }
    idx = line.indexOf(delimiter, idx + 3)
  }
  return count
}

function extractPythonImportBindings(
  codeOnly: string,
  lineNumber: number,
  rawLine: string,
): PythonImportBinding[] {
  const bindings: PythonImportBinding[] = []

  const importMatch = PYTHON_IMPORT_RE.exec(codeOnly)
  if (importMatch) {
    const parts = importMatch[1].split(',')
    for (const part of parts) {
      const cleaned = part.trim()
      if (!cleaned) continue
      const asMatch = /^[\w.]+\s+as\s+([a-zA-Z_]\w*)$/.exec(cleaned)
      const name = asMatch ? asMatch[1] : cleaned.split('.')[0]
      if (name && /^[a-zA-Z_]\w*$/.test(name)) {
        const colIdx = rawLine.indexOf(name)
        bindings.push({
          name,
          line: lineNumber,
          column: colIdx >= 0 ? colIdx + 1 : 1,
          rawLine,
        })
      }
    }
    return bindings
  }

  const fromMatch = PYTHON_FROM_IMPORT_RE.exec(codeOnly)
  if (fromMatch) {
    const moduleName = fromMatch[1]
    if (moduleName === '__future__') {
      return bindings
    }
    const parts = fromMatch[2].split(',')
    for (const part of parts) {
      const cleaned = part.trim()
      if (!cleaned || cleaned === '*') continue
      const asMatch = /^[a-zA-Z_]\w*\s+as\s+([a-zA-Z_]\w*)$/.exec(cleaned)
      const name = asMatch ? asMatch[1] : cleaned
      if (name && /^[a-zA-Z_]\w*$/.test(name)) {
        const colIdx = rawLine.indexOf(name)
        bindings.push({
          name,
          line: lineNumber,
          column: colIdx >= 0 ? colIdx + 1 : 1,
          rawLine,
        })
      }
    }
  }

  return bindings
}

export function analyzePythonLines(lines: readonly string[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  let activeTripleQuote: '"""' | "'''" | null = null

  const nonCommentLines: Array<{ lineNumber: number; codeOnly: string }> = []
  const importBindings: PythonImportBinding[] = []

  let pendingTerminator: { indent: number } | null = null

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1
    const trimmed = rawLine.trim()

    if (trimmed.length === 0) {
      return
    }

    if (activeTripleQuote !== null) {
      if (countUnescapedTripleQuotes(rawLine, activeTripleQuote) % 2 === 1) {
        activeTripleQuote = null
      }
      return
    }

    const doubleTripleCount = countUnescapedTripleQuotes(rawLine, '"""')
    const singleTripleCount = countUnescapedTripleQuotes(rawLine, "'''")

    if (doubleTripleCount % 2 === 1) {
      activeTripleQuote = '"""'
      return
    }
    if (singleTripleCount % 2 === 1) {
      activeTripleQuote = "'''"
      return
    }

    const todoMatch = PYTHON_TODO_RE.exec(rawLine)
    if (todoMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-todo-fixme',
          category: 'suggestions',
          severity: 'info',
          confidence: 'high',
          title: 'Unresolved TODO / FIXME comment',
          line: lineNumber,
          column: columnFromMatch(todoMatch),
          rawLine,
          explanation:
            'A pending TODO or FIXME marker was found in the source file.',
          suggestion:
            'Track the task in your issue tracker or resolve it before shipping.',
        }),
      )
    }

    if (trimmed.startsWith('#')) {
      return
    }

    const codeOnly = stripStringsAndLineComment(rawLine, '#')
    const codeTrimmed = codeOnly.trim()
    const indent = rawLine.length - rawLine.trimStart().length

    nonCommentLines.push({ lineNumber, codeOnly })
    importBindings.push(
      ...extractPythonImportBindings(codeOnly, lineNumber, rawLine),
    )

    if (pendingTerminator !== null) {
      if (
        indent === pendingTerminator.indent &&
        !PYTHON_BLOCK_CONT_RE.test(codeTrimmed)
      ) {
        findings.push(
          createFinding({
            ruleId: 'py-unreachable-code',
            category: 'bugs',
            severity: 'medium',
            confidence: 'medium',
            title: 'Potentially unreachable statement after control-flow exit',
            line: lineNumber,
            column: indent + 1,
            rawLine,
            explanation:
              'This statement follows a return, raise, break, or continue at the same indentation level and may never execute.',
            suggestion:
              'Remove dead code or move the statement before the terminating branch.',
          }),
        )
      }
      pendingTerminator = null
    }

    if (
      indent > 0 &&
      PYTHON_TERMINATOR_RE.test(codeTrimmed) &&
      !codeTrimmed.endsWith('\\') &&
      !codeTrimmed.endsWith('(') &&
      !codeTrimmed.endsWith('[') &&
      !codeTrimmed.endsWith('{')
    ) {
      pendingTerminator = { indent }
    }

    const secretMatch = HARDCODED_SECRET_PATTERN.exec(rawLine)
    if (secretMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-hardcoded-secret',
          category: 'security',
          severity: 'critical',
          confidence: 'high',
          title: 'Potential hardcoded secret or credential',
          line: lineNumber,
          column: columnFromMatch(secretMatch),
          rawLine,
          explanation:
            'A sensitive variable name appears to be assigned a hardcoded string literal.',
          suggestion:
            'Load secrets from environment variables (os.environ) or a secrets manager.',
        }),
      )
    }

    const evalMatch = PYTHON_EVAL_EXEC_RE.exec(codeOnly)
    if (evalMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-eval-exec',
          category: 'security',
          severity: 'critical',
          confidence: 'high',
          title: 'Use of eval() or exec()',
          line: lineNumber,
          column: columnFromMatch(evalMatch),
          rawLine,
          explanation:
            'eval() and exec() execute arbitrary Python code and pose a severe injection risk if input is untrusted.',
          suggestion:
            'Use ast.literal_eval() for literals or replace dynamic evaluation with explicit dispatch.',
        }),
      )
    }

    const shellMatch =
      PYTHON_SHELL_TRUE_RE.exec(codeOnly) ?? PYTHON_OS_SYSTEM_RE.exec(codeOnly)
    if (shellMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-command-injection',
          category: 'security',
          severity: 'high',
          confidence: 'high',
          title: 'Shell execution enabled (shell=True / os.system)',
          line: lineNumber,
          column: columnFromMatch(shellMatch),
          rawLine,
          explanation:
            'Invoking a subshell with shell=True or os.system() can lead to OS command injection if arguments include user input.',
          suggestion:
            'Use subprocess.run([...], shell=False) with an explicit argument list.',
        }),
      )
    }

    const pickleMatch = PYTHON_PICKLE_LOAD_RE.exec(codeOnly)
    if (pickleMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-unsafe-pickle',
          category: 'security',
          severity: 'high',
          confidence: 'high',
          title: 'Unsafe deserialization with pickle',
          line: lineNumber,
          column: columnFromMatch(pickleMatch),
          rawLine,
          explanation:
            'pickle.load() / pickle.loads() can execute arbitrary code when deserializing untrusted data.',
          suggestion:
            'Prefer JSON or another data-only serialization format for untrusted inputs.',
        }),
      )
    }

    const yamlMatch = PYTHON_YAML_LOAD_RE.exec(codeOnly)
    if (yamlMatch && !PYTHON_SAFE_YAML_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-unsafe-yaml',
          category: 'security',
          severity: 'high',
          confidence: 'high',
          title: 'Unsafe yaml.load() without SafeLoader',
          line: lineNumber,
          column: columnFromMatch(yamlMatch),
          rawLine,
          explanation:
            'yaml.load() without SafeLoader can construct arbitrary Python objects from untrusted YAML input.',
          suggestion:
            'Use yaml.safe_load() or pass Loader=yaml.SafeLoader explicitly.',
        }),
      )
    }

    const verifyFalseMatch = PYTHON_VERIFY_FALSE_RE.exec(codeOnly)
    if (verifyFalseMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-tls-verify-false',
          category: 'security',
          severity: 'high',
          confidence: 'high',
          title: 'TLS certificate verification disabled (verify=False)',
          line: lineNumber,
          column: columnFromMatch(verifyFalseMatch),
          rawLine,
          explanation:
            'Disabling TLS certificate verification exposes HTTPS requests to man-in-the-middle attacks.',
          suggestion:
            'Remove verify=False and provide a valid CA bundle if using custom certificates.',
        }),
      )
    }

    const weakHashMatch = PYTHON_WEAK_HASH_RE.exec(codeOnly)
    if (weakHashMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-weak-hash',
          category: 'security',
          severity: 'medium',
          confidence: 'high',
          title: 'Weak cryptographic hash algorithm (MD5 / SHA-1)',
          line: lineNumber,
          column: columnFromMatch(weakHashMatch),
          rawLine,
          explanation:
            'MD5 and SHA-1 are vulnerable to collision attacks and should not be used for security-sensitive hashing.',
          suggestion:
            'Use hashlib.sha256() for integrity checks or argon2/bcrypt/scrypt for passwords.',
        }),
      )
    }

    const mutableMatch = PYTHON_MUTABLE_DEFAULT_RE.exec(codeOnly)
    if (mutableMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-mutable-default-arg',
          category: 'bugs',
          severity: 'high',
          confidence: 'high',
          title: 'Mutable default argument in function definition',
          line: lineNumber,
          column: columnFromMatch(mutableMatch),
          rawLine,
          explanation:
            'Default mutable objects ([], {}, set()) are created once at function definition time and shared across all calls.',
          suggestion:
            'Default the parameter to None and initialize a new collection inside the function body.',
        }),
      )
    }

    const bareExceptMatch = PYTHON_BARE_EXCEPT_RE.exec(codeOnly)
    if (bareExceptMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-bare-except',
          category: 'bugs',
          severity: 'medium',
          confidence: 'high',
          title: 'Bare except clause',
          line: lineNumber,
          column: columnFromMatch(bareExceptMatch),
          rawLine,
          explanation:
            'A bare except: catches BaseException subclasses including KeyboardInterrupt and SystemExit, masking real failures.',
          suggestion:
            'Catch specific exception classes (for example, except ValueError as exc:).',
        }),
      )
    }

    const noneEqMatch = PYTHON_NONE_EQ_RE.exec(codeOnly)
    if (noneEqMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-none-equality',
          category: 'bugs',
          severity: 'low',
          confidence: 'high',
          title: 'Equality comparison with None',
          line: lineNumber,
          column: columnFromMatch(noneEqMatch),
          rawLine,
          explanation:
            'Using == or != with None can behave unexpectedly with custom __eq__ implementations and violates PEP 8.',
          suggestion: 'Use identity checks: "is None" or "is not None".',
        }),
      )
    }

    const wildcardMatch = PYTHON_WILDCARD_IMPORT_RE.exec(codeOnly)
    if (wildcardMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-wildcard-import',
          category: 'quality',
          severity: 'medium',
          confidence: 'high',
          title: 'Wildcard import (import *)',
          line: lineNumber,
          column: columnFromMatch(wildcardMatch),
          rawLine,
          explanation:
            'Wildcard imports pollute the module namespace, obscure symbol origins, and can silently shadow names.',
          suggestion: 'Import only the specific symbols or module you need.',
        }),
      )
    }

    const openMatch = PYTHON_OPEN_CALL_RE.exec(codeOnly)
    if (openMatch && !PYTHON_WITH_STMT_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-open-without-with',
          category: 'quality',
          severity: 'medium',
          confidence: 'medium',
          title: 'File open() without a "with" context manager',
          line: lineNumber,
          column: columnFromMatch(openMatch),
          rawLine,
          explanation:
            'Calling open() without a with statement risks leaking file descriptors if an exception occurs before close().',
          suggestion:
            'Wrap file access in "with open(...) as handle:" so it closes automatically.',
        }),
      )
    }

    const printMatch = PYTHON_PRINT_RE.exec(codeOnly)
    if (printMatch) {
      findings.push(
        createFinding({
          ruleId: 'py-print-call',
          category: 'quality',
          severity: 'info',
          confidence: 'high',
          title: 'print() statement detected',
          line: lineNumber,
          column: columnFromMatch(printMatch),
          rawLine,
          explanation:
            'Direct print() calls lack log levels, timestamps, and structured formatting in larger applications.',
          suggestion:
            'Consider using Python’s logging module for production diagnostics.',
        }),
      )
    }

    if (rawLine.length > 100) {
      findings.push(
        createFinding({
          ruleId: 'py-line-length',
          category: 'quality',
          severity: 'low',
          confidence: 'high',
          title: `Line exceeds 100 characters (${rawLine.length} chars)`,
          line: lineNumber,
          column: 101,
          rawLine,
          explanation:
            'Overly long lines reduce readability in side-by-side diffs and editors.',
          suggestion:
            'Wrap the expression across multiple lines or extract a helper variable.',
        }),
      )
    }

    const defMatch = PYTHON_DEF_RE.exec(codeOnly)
    if (
      defMatch &&
      codeTrimmed.endsWith(':') &&
      !PYTHON_RETURN_HINT_RE.test(codeOnly)
    ) {
      findings.push(
        createFinding({
          ruleId: 'py-missing-return-hint',
          category: 'suggestions',
          severity: 'info',
          confidence: 'medium',
          title: `Missing return type annotation on "${defMatch[1]}"`,
          line: lineNumber,
          column: columnFromMatch(defMatch),
          rawLine,
          explanation:
            'Adding explicit return type hints improves static type checking and editor autocomplete.',
          suggestion: `Add a return type annotation (e.g., -> None or -> ReturnType) to "${defMatch[1]}".`,
        }),
      )
    }
  })

  // Heuristic unused-import pass across non-comment lines
  for (const binding of importBindings) {
    const usageRe = new RegExp(`\\b${binding.name}\\b`)
    const isUsed = nonCommentLines.some(
      (entry) => entry.lineNumber !== binding.line && usageRe.test(entry.codeOnly),
    )
    if (!isUsed) {
      findings.push(
        createFinding({
          ruleId: 'py-unused-import',
          category: 'quality',
          severity: 'low',
          confidence: 'medium',
          title: `Unused import "${binding.name}"`,
          line: binding.line,
          column: binding.column,
          rawLine: binding.rawLine,
          explanation:
            `"${binding.name}" is imported but does not appear to be referenced in this snippet.`,
          suggestion: `Remove the unused "${binding.name}" import if it is not needed.`,
        }),
      )
    }
  }

  return findings
}
