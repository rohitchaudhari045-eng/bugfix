import type {
  AnalysisFinding,
  AnalysisReport,
  FindingSeverity,
  ResultCategoryId,
} from '../types/codeguard.ts'

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function isDuplicateFinding(
  existing: AnalysisFinding,
  candidate: AnalysisFinding,
): boolean {
  if (existing.line !== candidate.line) {
    return false
  }
  if (existing.category !== candidate.category) {
    return false
  }
  if (existing.ruleId.toLowerCase() === candidate.ruleId.toLowerCase()) {
    return true
  }
  return normalizeText(existing.title) === normalizeText(candidate.title)
}

/**
 * Merges static and AI findings without ever replacing static findings.
 * Deduplicates identical issues on the same line and category.
 */
export function mergeHybridReport(
  staticReport: AnalysisReport,
  aiReport: AnalysisReport,
): AnalysisReport {
  if (
    staticReport.status === 'unsupported' ||
    aiReport.status === 'unsupported'
  ) {
    return staticReport
  }

  const merged: AnalysisFinding[] = staticReport.findings.map((f) => ({
    ...f,
    source: f.source ?? 'static',
  }))

  let addedAiCount = 0
  for (const aiFinding of aiReport.findings) {
    const normalizedCandidate: AnalysisFinding = {
      ...aiFinding,
      source: 'ai',
    }
    const alreadyExists = merged.some((existing) =>
      isDuplicateFinding(existing, normalizedCandidate),
    )
    if (!alreadyExists) {
      merged.push(normalizedCandidate)
      addedAiCount += 1
    }
  }

  merged.sort((a, b) => {
    const severityDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    if (severityDiff !== 0) {
      return severityDiff
    }
    return a.line - b.line
  })

  const counts: Record<ResultCategoryId, number> = {
    bugs: 0,
    security: 0,
    quality: 0,
    suggestions: 0,
  }
  for (const finding of merged) {
    counts[finding.category] += 1
  }

  const staticCount = staticReport.findings.length
  const statusMessage =
    merged.length === 0
      ? `Completed hybrid scan across ${staticReport.analyzedLines} lines — no issues detected.`
      : `Completed hybrid scan across ${staticReport.analyzedLines} lines — ${staticCount} static + ${addedAiCount} AI ${addedAiCount === 1 ? 'finding' : 'findings'}.`

  return {
    ...staticReport,
    statusMessage,
    findings: merged,
    counts,
  }
}
