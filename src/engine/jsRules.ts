import type { AnalysisFinding } from '../types/codeguard.ts'
import {
  columnFromMatch,
  createFinding,
  HARDCODED_SECRET_PATTERN,
} from './ruleHelpers.ts'

const JS_EVAL_OR_FUNCTION_RE = /(?:^|[^.\w$])(?:eval\s*\(|new\s+Function\s*\()/
const JS_DOM_XSS_RE =
  /(?:\.(?:innerHTML|outerHTML)\s*=|\.insertAdjacentHTML\s*\(|\bdocument\.write\s*\()/
const JS_LOOSE_EQ_RE = /(?:^|[^=!<>])(?:==|!=)(?!=)/
const JS_NAN_EQ_RE = /(?:===?|!==?)\s*NaN\b|\bNaN\s*(?:===?|!==?)/
const JS_ASSIGN_IN_IF_RE = /\bif\s*\([^)]*[^=!<>]=[^=>][^)]*\)/
const JS_VAR_RE = /\bvar\s+(?:[a-zA-Z_$][\w$]*|[{[])/
const JS_CONSOLE_LOG_RE = /(?:^|[^.\w$])console\s*\.\s*log\s*\(/
const JS_EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/
const JS_TODO_RE = /(?:\/\/|\/\*|\*)\s*(TODO|FIXME)\b/i

// New Phase 15B rules
const JS_PROMISE_ASYNC_EXEC_RE = /\bnew\s+Promise\s*\(\s*async\b/
const JS_STRING_TIMER_EVAL_RE = /\b(?:setTimeout|setInterval)\s*\(\s*(['"`])/
const JS_SELF_COMPARISON_RE = /\b([a-zA-Z_$][\w$]*)\s*(?:===?|!==?)\s*\1\b/
const JS_IMPORT_STMT_RE =
  /^\s*import\s+(?!type\b)(.+?)\s+from\s+['"`][^'"`]+['"`]/

interface JsImportBinding {
  name: string
  line: number
  column: number
  rawLine: string
}

/**
 * Single-pass JS line scanner that tracks multi-line /* ... * / block comments
 * even when they start or end mid-line, masks string literal contents, and
 * strips // comments outside strings.
 */
function scanJavaScriptLine(
  line: string,
  inBlockComment: boolean,
): { codeOnly: string; withoutComments: string; nextInBlockComment: boolean } {
  let codeOnly = ''
  let withoutComments = ''
  let block = inBlockComment
  let quote: "'" | '"' | '`' | null = null
  let escaped = false

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    const next = line[i + 1]

    if (block) {
      if (ch === '*' && next === '/') {
        block = false
        i += 1
      }
      continue
    }

    if (quote !== null) {
      withoutComments += ch
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === quote) {
        codeOnly += quote
        quote = null
      }
      continue
    }

    if (ch === '/' && next === '/') {
      break
    }

    if (ch === '/' && next === '*') {
      block = true
      i += 1
      continue
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      codeOnly += ch
      withoutComments += ch
      continue
    }

    codeOnly += ch
    withoutComments += ch
  }

  return { codeOnly, withoutComments, nextInBlockComment: block }
}

function extractJsImportBindings(
  withoutComments: string,
  lineNumber: number,
  rawLine: string,
): JsImportBinding[] {
  const match = JS_IMPORT_STMT_RE.exec(withoutComments)
  if (!match) {
    return []
  }

  const clause = match[1].trim()
  const bindings: JsImportBinding[] = []

  const addBinding = (ident: string) => {
    const cleaned = ident.trim()
    if (!cleaned || !/^[a-zA-Z_$][\w$]*$/.test(cleaned)) {
      return
    }
    const idx = rawLine.indexOf(cleaned)
    bindings.push({
      name: cleaned,
      line: lineNumber,
      column: idx >= 0 ? idx + 1 : 1,
      rawLine,
    })
  }

  // Handle namespace import: * as ns
  const nsMatch = /\*\s+as\s+([a-zA-Z_$][\w$]*)/.exec(clause)
  if (nsMatch) {
    addBinding(nsMatch[1])
  }

  // Handle named imports: { a, b as c }
  const namedMatch = /\{([^}]*)\}/.exec(clause)
  if (namedMatch) {
    for (const part of namedMatch[1].split(',')) {
      const item = part.trim().replace(/^type\s+/, '')
      if (!item) continue
      const asMatch = /^[a-zA-Z_$][\w$]*\s+as\s+([a-zA-Z_$][\w$]*)$/.exec(item)
      addBinding(asMatch ? asMatch[1] : item)
    }
  }

  // Handle default import before comma or brace
  const defaultPart = clause
    .replace(/\{[^}]*\}/, '')
    .replace(/\*\s+as\s+[a-zA-Z_$][\w$]*/, '')
    .replace(/,/g, '')
    .trim()
  if (defaultPart) {
    addBinding(defaultPart)
  }

  return bindings
}

export function analyzeJavaScriptLines(
  lines: readonly string[],
): AnalysisFinding[] {
  const findings: AnalysisFinding[] = []
  let inBlockComment = false

  const codeLines: Array<{ lineNumber: number; codeOnly: string }> = []
  const importBindings: JsImportBinding[] = []

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1
    const trimmed = rawLine.trim()

    if (trimmed.length === 0) {
      return
    }

    const todoMatch = JS_TODO_RE.exec(rawLine)
    if (todoMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-todo-fixme',
          category: 'suggestions',
          severity: 'info',
          confidence: 'high',
          title: 'Unresolved TODO / FIXME comment',
          line: lineNumber,
          column: columnFromMatch(todoMatch),
          rawLine,
          explanation:
            'A pending TODO or FIXME comment was found in the source file.',
          suggestion:
            'Resolve the task or link it to a tracked issue before release.',
        }),
      )
    }

    const scanned = scanJavaScriptLine(rawLine, inBlockComment)
    inBlockComment = scanned.nextInBlockComment

    const { codeOnly, withoutComments } = scanned
    if (codeOnly.trim().length === 0) {
      return
    }

    codeLines.push({ lineNumber, codeOnly })
    importBindings.push(
      ...extractJsImportBindings(withoutComments, lineNumber, rawLine),
    )

    const secretMatch = HARDCODED_SECRET_PATTERN.exec(withoutComments)
    if (secretMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-hardcoded-secret',
          category: 'security',
          severity: 'critical',
          confidence: 'high',
          title: 'Potential hardcoded secret or credential',
          line: lineNumber,
          column: columnFromMatch(secretMatch),
          rawLine,
          explanation:
            'A sensitive identifier appears to be initialized with a hardcoded string literal.',
          suggestion:
            'Move credentials to server-side environment variables and never bundle secrets into client code.',
        }),
      )
    }

    const evalMatch = JS_EVAL_OR_FUNCTION_RE.exec(codeOnly)
    if (evalMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-eval-function',
          category: 'security',
          severity: 'critical',
          confidence: 'high',
          title: 'Dynamic code execution (eval / new Function)',
          line: lineNumber,
          column: columnFromMatch(evalMatch),
          rawLine,
          explanation:
            'eval() and new Function() execute strings as JavaScript, creating code injection and CSP violations.',
          suggestion:
            'Use JSON.parse() for data or an explicit lookup table instead of dynamic evaluation.',
        }),
      )
    }

    const timerEvalMatch = JS_STRING_TIMER_EVAL_RE.exec(withoutComments)
    if (timerEvalMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-string-timer-eval',
          category: 'security',
          severity: 'high',
          confidence: 'high',
          title: 'String-based timer evaluation (setTimeout / setInterval)',
          line: lineNumber,
          column: columnFromMatch(timerEvalMatch),
          rawLine,
          explanation:
            'Passing a string literal to setTimeout() or setInterval() behaves like eval() and can enable code injection or violate strict CSP.',
          suggestion:
            'Pass a function reference or arrow function instead of a code string.',
        }),
      )
    }

    const domXssMatch = JS_DOM_XSS_RE.exec(codeOnly)
    if (domXssMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-dom-xss',
          category: 'security',
          severity: 'high',
          confidence: 'high',
          title:
            'Unsafe DOM HTML sink (innerHTML / outerHTML / insertAdjacentHTML / document.write)',
          line: lineNumber,
          column: columnFromMatch(domXssMatch),
          rawLine,
          explanation:
            'Writing unescaped or untrusted strings to innerHTML, outerHTML, insertAdjacentHTML(), or document.write() can introduce DOM XSS vulnerabilities.',
          suggestion:
            'Use textContent for plain text or sanitize HTML with a trusted sanitizer such as DOMPurify before insertion.',
        }),
      )
    }

    const promiseExecMatch = JS_PROMISE_ASYNC_EXEC_RE.exec(codeOnly)
    if (promiseExecMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-promise-async-executor',
          category: 'bugs',
          severity: 'high',
          confidence: 'high',
          title: 'Async function passed to new Promise() executor',
          line: lineNumber,
          column: columnFromMatch(promiseExecMatch),
          rawLine,
          explanation:
            'Errors thrown inside an async Promise executor are not caught by the outer Promise constructor and can cause unhandled rejections.',
          suggestion:
            'Use an async function directly with await instead of wrapping it in new Promise(async ...).',
        }),
      )
    }

    const assignIfMatch = JS_ASSIGN_IN_IF_RE.exec(codeOnly)
    if (assignIfMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-assignment-in-condition',
          category: 'bugs',
          severity: 'high',
          confidence: 'medium',
          title: 'Assignment inside if() condition',
          line: lineNumber,
          column: columnFromMatch(assignIfMatch),
          rawLine,
          explanation:
            'A single "=" inside an if() condition performs assignment instead of comparison and is a common typo.',
          suggestion:
            'Use "===" for comparison, or assign the variable before the if() statement.',
        }),
      )
    }

    const nanMatch = JS_NAN_EQ_RE.exec(codeOnly)
    if (nanMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-nan-comparison',
          category: 'bugs',
          severity: 'high',
          confidence: 'high',
          title: 'Direct comparison with NaN',
          line: lineNumber,
          column: columnFromMatch(nanMatch),
          rawLine,
          explanation:
            'In JavaScript, NaN === NaN and NaN == NaN always evaluate to false.',
          suggestion: 'Use Number.isNaN(value) to check for NaN.',
        }),
      )
    }

    // Prevent duplicate js-loose-equality on the same == NaN / != NaN operator
    const codeWithoutNanEq = codeOnly.replace(JS_NAN_EQ_RE, ' ')
    const looseEqMatch = JS_LOOSE_EQ_RE.exec(codeWithoutNanEq)
    if (looseEqMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-loose-equality',
          category: 'bugs',
          severity: 'medium',
          confidence: 'high',
          title: 'Loose equality operator (== or !=)',
          line: lineNumber,
          column: columnFromMatch(looseEqMatch),
          rawLine,
          explanation:
            'Loose equality performs implicit type coercion, which can produce subtle truthiness bugs.',
          suggestion: 'Prefer strict equality operators (=== and !==).',
        }),
      )
    }

    const selfCmpMatch = JS_SELF_COMPARISON_RE.exec(codeOnly)
    if (selfCmpMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-self-comparison',
          category: 'bugs',
          severity: 'medium',
          confidence: 'high',
          title: `Redundant self-comparison on "${selfCmpMatch[1]}"`,
          line: lineNumber,
          column: columnFromMatch(selfCmpMatch),
          rawLine,
          explanation:
            'Comparing a variable to itself is usually a copy-paste mistake or an obscure NaN check.',
          suggestion:
            'Compare against the intended target variable, or use Number.isNaN() if checking for NaN.',
        }),
      )
    }

    const emptyCatchMatch = JS_EMPTY_CATCH_RE.exec(codeOnly)
    if (emptyCatchMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-empty-catch',
          category: 'suggestions',
          severity: 'medium',
          confidence: 'high',
          title: 'Empty catch block',
          line: lineNumber,
          column: columnFromMatch(emptyCatchMatch),
          rawLine,
          explanation:
            'Swallowing errors silently in an empty catch block makes failures difficult to diagnose.',
          suggestion:
            'Handle the error explicitly, log it, or rethrow with context.',
        }),
      )
    }

    const varMatch = JS_VAR_RE.exec(codeOnly)
    if (varMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-var-declaration',
          category: 'quality',
          severity: 'medium',
          confidence: 'high',
          title: 'Legacy "var" declaration',
          line: lineNumber,
          column: columnFromMatch(varMatch),
          rawLine,
          explanation:
            'var is function-scoped and hoisted, which can lead to accidental variable leakage or shadowing.',
          suggestion: 'Use const by default, or let when reassignment is needed.',
        }),
      )
    }

    const consoleMatch = JS_CONSOLE_LOG_RE.exec(codeOnly)
    if (consoleMatch) {
      findings.push(
        createFinding({
          ruleId: 'js-console-log',
          category: 'quality',
          severity: 'low',
          confidence: 'high',
          title: 'console.log() left in code',
          line: lineNumber,
          column: columnFromMatch(consoleMatch),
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
          confidence: 'high',
          title: `Line exceeds 100 characters (${rawLine.length} chars)`,
          line: lineNumber,
          column: 101,
          rawLine,
          explanation:
            'Long lines are harder to read in code reviews and narrow editor panes.',
          suggestion:
            'Break long expressions across multiple lines or extract intermediate variables.',
        }),
      )
    }
  })

  // Heuristic unused-import pass across non-comment lines
  for (const binding of importBindings) {
    const usageRe = new RegExp(`\\b${binding.name}\\b`)
    const isUsed = codeLines.some(
      (entry) => entry.lineNumber !== binding.line && usageRe.test(entry.codeOnly),
    )
    if (!isUsed) {
      findings.push(
        createFinding({
          ruleId: 'js-unused-import',
          category: 'quality',
          severity: 'low',
          confidence: 'medium',
          title: `Unused import "${binding.name}"`,
          line: binding.line,
          column: binding.column,
          rawLine: binding.rawLine,
          explanation:
            `"${binding.name}" is imported but does not appear to be referenced in this snippet.`,
          suggestion: `Remove the unused "${binding.name}" import to keep the module clean.`,
        }),
      )
    }
  }

  return findings
}
