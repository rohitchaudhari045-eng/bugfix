import type {
  AnalysisFinding,
  FindingConfidence,
  FindingSeverity,
  ResultCategoryId,
} from '../types/codeguard.ts'

export interface RuleMatchInput {
  ruleId: string
  category: ResultCategoryId
  severity: FindingSeverity
  confidence?: FindingConfidence
  title: string
  line: number
  column?: number
  rawLine: string
  explanation: string
  suggestion: string
}

const MAX_SNIPPET_LENGTH = 120

export function formatSnippet(rawLine: string): string {
  const trimmed = rawLine.trim()
  if (trimmed.length <= MAX_SNIPPET_LENGTH) {
    return trimmed
  }
  return `${trimmed.slice(0, MAX_SNIPPET_LENGTH - 3)}...`
}

export function columnFromMatch(match: RegExpExecArray | null): number | undefined {
  if (!match || typeof match.index !== 'number') {
    return undefined
  }
  return match.index + 1
}

export function createFinding(input: RuleMatchInput): AnalysisFinding {
  return {
    id: `${input.ruleId}-L${input.line}`,
    ruleId: input.ruleId,
    category: input.category,
    severity: input.severity,
    confidence: input.confidence ?? 'high',
    title: input.title,
    line: input.line,
    column: input.column,
    snippet: formatSnippet(input.rawLine),
    explanation: input.explanation,
    suggestion: input.suggestion,
    source: 'static',
  }
}

/**
 * Single-pass scanner for a single line of code:
 * - Masks contents of quoted string literals ('...', "...", `...`) so patterns
 *   inside strings do not trigger false positives.
 * - Truncates trailing line comments (# or //) ONLY when outside string literals,
 *   preventing URLs like "https://..." or "#anchor" from truncating real code.
 */
export function stripStringsAndLineComment(
  line: string,
  commentPrefix: '#' | '//',
): string {
  let out = ''
  let quote: "'" | '"' | '`' | null = null
  let escaped = false

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]

    if (quote !== null) {
      if (escaped) {
        escaped = false
        continue
      }
      if (ch === '\\') {
        escaped = true
        continue
      }
      if (ch === quote) {
        out += quote
        quote = null
      }
      continue
    }

    if (commentPrefix === '#' && ch === '#') {
      break
    }

    if (commentPrefix === '//' && ch === '/' && line[i + 1] === '/') {
      break
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch
      out += ch
      continue
    }

    out += ch
  }

  return out
}

export const HARDCODED_SECRET_PATTERN =
  /\b(?:api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|private[_-]?key)\b\s*[:=]\s*(['"`])(?![\s'"`]*$)(?!\$\{)[^'"`]{4,}\1/i
