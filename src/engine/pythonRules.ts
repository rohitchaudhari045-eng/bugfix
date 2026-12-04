import type { AnalysisFinding } from '../types/codeguard.ts'
import {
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

export function analyzePythonLines(lines: readonly string[]): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  let activeTripleQuote: '"""' | "'''" | null = null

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

    if (PYTHON_TODO_RE.test(rawLine)) {
      findings.push(
        createFinding({
          ruleId: 'py-todo-fixme',
          category: 'suggestions',
          severity: 'info',
          title: 'Unresolved TODO / FIXME comment',
          line: lineNumber,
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

    if (HARDCODED_SECRET_PATTERN.test(rawLine)) {
      findings.push(
        createFinding({
          ruleId: 'py-hardcoded-secret',
          category: 'security',
          severity: 'critical',
          title: 'Potential hardcoded secret or credential',
          line: lineNumber,
          rawLine,
          explanation:
            'A sensitive variable name appears to be assigned a hardcoded string literal.',
          suggestion:
            'Load secrets from environment variables (os.environ) or a secrets manager.',
        }),
      )
    }

    if (PYTHON_EVAL_EXEC_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-eval-exec',
          category: 'security',
          severity: 'critical',
          title: 'Use of eval() or exec()',
          line: lineNumber,
          rawLine,
          explanation:
            'eval() and exec() execute arbitrary Python code and pose a severe injection risk if input is untrusted.',
          suggestion:
            'Use ast.literal_eval() for literals or replace dynamic evaluation with explicit dispatch.',
        }),
      )
    }

    if (
      PYTHON_SHELL_TRUE_RE.test(codeOnly) ||
      PYTHON_OS_SYSTEM_RE.test(codeOnly)
    ) {
      findings.push(
        createFinding({
          ruleId: 'py-command-injection',
          category: 'security',
          severity: 'high',
          title: 'Shell execution enabled (shell=True / os.system)',
          line: lineNumber,
          rawLine,
          explanation:
            'Invoking a subshell with shell=True or os.system() can lead to OS command injection if arguments include user input.',
          suggestion:
            'Use subprocess.run([...], shell=False) with an explicit argument list.',
        }),
      )
    }

    if (PYTHON_PICKLE_LOAD_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-unsafe-pickle',
          category: 'security',
          severity: 'high',
          title: 'Unsafe deserialization with pickle',
          line: lineNumber,
          rawLine,
          explanation:
            'pickle.load() / pickle.loads() can execute arbitrary code when deserializing untrusted data.',
          suggestion:
            'Prefer JSON or another data-only serialization format for untrusted inputs.',
        }),
      )
    }

    if (PYTHON_MUTABLE_DEFAULT_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-mutable-default-arg',
          category: 'bugs',
          severity: 'high',
          title: 'Mutable default argument in function definition',
          line: lineNumber,
          rawLine,
          explanation:
            'Default mutable objects ([], {}, set()) are created once at function definition time and shared across all calls.',
          suggestion:
            'Default the parameter to None and initialize a new collection inside the function body.',
        }),
      )
    }

    if (PYTHON_BARE_EXCEPT_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-bare-except',
          category: 'bugs',
          severity: 'medium',
          title: 'Bare except clause',
          line: lineNumber,
          rawLine,
          explanation:
            'A bare except: catches BaseException subclasses including KeyboardInterrupt and SystemExit, masking real failures.',
          suggestion:
            'Catch specific exception classes (for example, except ValueError as exc:).',
        }),
      )
    }

    if (PYTHON_NONE_EQ_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-none-equality',
          category: 'bugs',
          severity: 'low',
          title: 'Equality comparison with None',
          line: lineNumber,
          rawLine,
          explanation:
            'Using == or != with None can behave unexpectedly with custom __eq__ implementations and violates PEP 8.',
          suggestion: 'Use identity checks: "is None" or "is not None".',
        }),
      )
    }

    if (PYTHON_WILDCARD_IMPORT_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-wildcard-import',
          category: 'quality',
          severity: 'medium',
          title: 'Wildcard import (import *)',
          line: lineNumber,
          rawLine,
          explanation:
            'Wildcard imports pollute the module namespace, obscure symbol origins, and can silently shadow names.',
          suggestion: 'Import only the specific symbols or module you need.',
        }),
      )
    }

    if (PYTHON_PRINT_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'py-print-call',
          category: 'quality',
          severity: 'info',
          title: 'print() statement detected',
          line: lineNumber,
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
          title: `Line exceeds 100 characters (${rawLine.length} chars)`,
          line: lineNumber,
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
      codeOnly.trim().endsWith(':') &&
      !PYTHON_RETURN_HINT_RE.test(codeOnly)
    ) {
      findings.push(
        createFinding({
          ruleId: 'py-missing-return-hint',
          category: 'suggestions',
          severity: 'info',
          title: `Missing return type annotation on "${defMatch[1]}"`,
          line: lineNumber,
          rawLine,
          explanation:
            'Adding explicit return type hints improves static type checking and editor autocomplete.',
          suggestion: `Add a return type annotation (e.g., -> None or -> ReturnType) to "${defMatch[1]}".`,
        }),
      )
    }
  })

  return findings
}
