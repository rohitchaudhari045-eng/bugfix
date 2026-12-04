import type {
  AnalysisFinding,
  AnalysisReport,
  FindingSeverity,
  ResultCategoryId,
  SupportedLanguageId,
} from '../types/codeguard.ts'
import { analyzeJavaScriptLines } from './jsRules.ts'
import { analyzePythonLines } from './pythonRules.ts'

export const MAX_LOCAL_ANALYSIS_CHARS = 50_000

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
}

function emptyCounts(): Record<ResultCategoryId, number> {
  return {
    bugs: 0,
    security: 0,
    quality: 0,
    suggestions: 0,
  }
}

function countByCategory(
  findings: readonly AnalysisFinding[],
): Record<ResultCategoryId, number> {
  const counts = emptyCounts()
  for (const finding of findings) {
    counts[finding.category] += 1
  }
  return counts
}

function sortFindings(findings: readonly AnalysisFinding[]): AnalysisFinding[] {
  return [...findings].sort((a, b) => {
    const severityDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    if (severityDiff !== 0) {
      return severityDiff
    }
    return a.line - b.line
  })
}

/**
 * Runs purely local, rule-based static checks on source text.
 * Never executes user code and never calls any external AI API.
 */
export function analyzeCodeLocally(
  language: SupportedLanguageId,
  code: string,
): AnalysisReport {
  const analyzedAt = new Date().toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  if (code.length > MAX_LOCAL_ANALYSIS_CHARS) {
    return {
      language,
      status: 'error',
      statusMessage: `Source code exceeds the ${MAX_LOCAL_ANALYSIS_CHARS.toLocaleString()} character local analysis limit (${code.length.toLocaleString()} characters).`,
      analyzedLines: 0,
      analyzedAt,
      findings: [],
      counts: emptyCounts(),
    }
  }

  const normalizedLines = code.replace(/\r\n/g, '\n').split('\n')
  const analyzedLines = code.trim().length === 0 ? 0 : normalizedLines.length

  if (language === 'java' || language === 'cpp') {
    const label = language === 'java' ? 'Java' : 'C++'
    return {
      language,
      status: 'unsupported',
      statusMessage: `Advanced static analysis for ${label} is not yet supported. Local rule-based checks are currently available for Python and JavaScript.`,
      analyzedLines,
      analyzedAt,
      findings: [],
      counts: emptyCounts(),
    }
  }

  const rawFindings =
    language === 'python'
      ? analyzePythonLines(normalizedLines)
      : analyzeJavaScriptLines(normalizedLines)

  const findings = sortFindings(rawFindings)
  const counts = countByCategory(findings)
  const total = findings.length
  const languageLabel = language === 'python' ? 'Python' : 'JavaScript'

  const statusMessage =
    total === 0
      ? `Completed local ${languageLabel} static scan across ${analyzedLines} lines — no rule matches found.`
      : `Completed local ${languageLabel} static scan across ${analyzedLines} lines — ${total} ${total === 1 ? 'finding' : 'findings'} detected.`

  return {
    language,
    status: 'completed',
    statusMessage,
    analyzedLines,
    analyzedAt,
    findings,
    counts,
  }
}
