import type { AnalysisFinding } from '../types/codeguard.ts'
import {
  createFinding,
  HARDCODED_SECRET_PATTERN,
  stripStringsAndLineComment,
} from './ruleHelpers.ts'

const JS_EVAL_OR_FUNCTION_RE = /(?:^|[^.\w$])(?:eval\s*\(|new\s+Function\s*\()/
const JS_DOM_XSS_RE = /(?:\.innerHTML\s*=|\bdocument\.write\s*\()/
const JS_LOOSE_EQ_RE = /(?:^|[^=!<>])(?:==|!=)(?!=)/
const JS_NAN_EQ_RE = /(?:===?|!==?)\s*NaN\b|\bNaN\s*(?:===?|!==?)/
const JS_ASSIGN_IN_IF_RE = /\bif\s*\([^)]*[^=!<>]=[^=>][^)]*\)/
const JS_VAR_RE = /\bvar\s+(?:[a-zA-Z_$][\w$]*|[{[])/
const JS_CONSOLE_LOG_RE = /(?:^|[^.\w$])console\s*\.\s*log\s*\(/
const JS_EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/
const JS_TODO_RE = /(?:\/\/|\/\*|\*)\s*(TODO|FIXME)\b/i

export function analyzeJavaScriptLines(
  lines: readonly string[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  let inBlockComment = false

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1
    const trimmed = rawLine.trim()

    if (trimmed.length === 0) {
      return
    }

    if (JS_TODO_RE.test(rawLine)) {
      findings.push(
        createFinding({
          ruleId: 'js-todo-fixme',
          category: 'suggestions',
          severity: 'info',
          title: 'Unresolved TODO / FIXME comment',
          line: lineNumber,
          rawLine,
          explanation:
            'A pending TODO or FIXME comment was found in the source file.',
          suggestion:
            'Resolve the task or link it to a tracked issue before release.',
        }),
      )
    }

    if (inBlockComment) {
      const closeIndex = rawLine.indexOf('*/')
      if (closeIndex !== -1) {
        inBlockComment = false
      }
      return
    }

    if (trimmed.startsWith('//')) {
      return
    }

    if (trimmed.startsWith('/*')) {
      if (!trimmed.includes('*/')) {
        inBlockComment = true
      }
      return
    }

    const codeOnly = stripStringsAndLineComment(rawLine, '//')

    if (HARDCODED_SECRET_PATTERN.test(rawLine)) {
      findings.push(
        createFinding({
          ruleId: 'js-hardcoded-secret',
          category: 'security',
          severity: 'critical',
          title: 'Potential hardcoded secret or credential',
          line: lineNumber,
          rawLine,
          explanation:
            'A sensitive identifier appears to be initialized with a hardcoded string literal.',
          suggestion:
            'Move credentials to server-side environment variables and never bundle secrets into client code.',
        }),
      )
    }

    if (JS_EVAL_OR_FUNCTION_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-eval-function',
          category: 'security',
          severity: 'critical',
          title: 'Dynamic code execution (eval / new Function)',
          line: lineNumber,
          rawLine,
          explanation:
            'eval() and new Function() execute strings as JavaScript, creating code injection and CSP violations.',
          suggestion:
            'Use JSON.parse() for data or an explicit lookup table instead of dynamic evaluation.',
        }),
      )
    }

    if (JS_DOM_XSS_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-dom-xss',
          category: 'security',
          severity: 'high',
          title: 'Unsafe DOM HTML sink (innerHTML / document.write)',
          line: lineNumber,
          rawLine,
          explanation:
            'Assigning unescaped or untrusted strings to innerHTML or document.write() can introduce XSS vulnerabilities.',
          suggestion:
            'Use textContent for plain text or sanitize HTML with a trusted sanitizer before insertion.',
        }),
      )
    }

    if (JS_ASSIGN_IN_IF_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-assignment-in-condition',
          category: 'bugs',
          severity: 'high',
          title: 'Assignment inside if() condition',
          line: lineNumber,
          rawLine,
          explanation:
            'A single "=" inside an if() condition performs assignment instead of comparison and is a common typo.',
          suggestion:
            'Use "===" for comparison, or assign the variable before the if() statement.',
        }),
      )
    }

    if (JS_NAN_EQ_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-nan-comparison',
          category: 'bugs',
          severity: 'high',
          title: 'Direct comparison with NaN',
          line: lineNumber,
          rawLine,
          explanation:
            'In JavaScript, NaN === NaN and NaN == NaN always evaluate to false.',
          suggestion: 'Use Number.isNaN(value) to check for NaN.',
        }),
      )
    }

    if (JS_LOOSE_EQ_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-loose-equality',
          category: 'bugs',
          severity: 'medium',
          title: 'Loose equality operator (== or !=)',
          line: lineNumber,
          rawLine,
          explanation:
            'Loose equality performs implicit type coercion, which can produce subtle truthiness bugs.',
          suggestion: 'Prefer strict equality operators (=== and !==).',
        }),
      )
    }

    if (JS_EMPTY_CATCH_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-empty-catch',
          category: 'suggestions',
          severity: 'medium',
          title: 'Empty catch block',
          line: lineNumber,
          rawLine,
          explanation:
            'Swallowing errors silently in an empty catch block makes failures difficult to diagnose.',
          suggestion:
            'Handle the error explicitly, log it, or rethrow with context.',
        }),
      )
    }

    if (JS_VAR_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-var-declaration',
          category: 'quality',
          severity: 'medium',
          title: 'Legacy "var" declaration',
          line: lineNumber,
          rawLine,
          explanation:
            'var is function-scoped and hoisted, which can lead to accidental variable leakage or shadowing.',
          suggestion: 'Use const by default, or let when reassignment is needed.',
        }),
      )
    }

    if (JS_CONSOLE_LOG_RE.test(codeOnly)) {
      findings.push(
        createFinding({
          ruleId: 'js-console-log',
          category: 'quality',
          severity: 'low',
          title: 'console.log() left in code',
          line: lineNumber,
          rawLine,
          explanation:
            'Debug console.log() statements can clutter browser/server logs and leak internal state.',
          suggestion:
            'Remove debug logs before production or replace with a structured logger.',
        }),
      )
    }

    if (rawLine.length > 100) {
      findings.push(
        createFinding({
          ruleId: 'js-line-length',
          category: 'quality',
          severity: 'low',
          title: `Line exceeds 100 characters (${rawLine.length} chars)`,
          line: lineNumber,
          rawLine,
          explanation:
            'Long lines are harder to read in code reviews and narrow editor panes.',
          suggestion:
            'Break long expressions across multiple lines or extract intermediate variables.',
        }),
      )
    }
  })

  return findings
}
