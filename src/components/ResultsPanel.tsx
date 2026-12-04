import { useState } from 'react'
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Gauge,
  Info,
  Lightbulb,
  ShieldAlert,
} from 'lucide-react'
import { RESULT_CATEGORIES } from '../constants/languages'
import type {
  AnalysisReport,
  FindingSeverity,
  ResultCategoryId,
} from '../types/codeguard'

interface ResultsPanelProps {
  selectedLanguageLabel: string
  supportsLocalAnalysis: boolean
  report: AnalysisReport | null
  isStale: boolean
  isAiPending?: boolean
  aiNotice?: string | null
  onJumpToLine?: (line: number, column?: number) => void
}

const CATEGORY_ICONS: Record<ResultCategoryId, typeof Bug> = {
  bugs: Bug,
  security: ShieldAlert,
  quality: Gauge,
  suggestions: Lightbulb,
}

const SEVERITY_LABELS: Record<FindingSeverity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
}

export function ResultsPanel({
  selectedLanguageLabel,
  supportsLocalAnalysis,
  report,
  isStale,
  isAiPending = false,
  aiNotice = null,
  onJumpToLine,
}: ResultsPanelProps) {
  const [focusedCategory, setFocusedCategory] =
    useState<ResultCategoryId | null>(null)

  const isUnsupported =
    !supportsLocalAnalysis || report?.status === 'unsupported'
  const isError = report?.status === 'error'
  const totalFindings = report?.findings.length ?? 0

  const headerBadgeText = (() => {
    if (!report) {
      return supportsLocalAnalysis ? 'Ready' : 'Unsupported'
    }
    if (report.status === 'unsupported') {
      return 'Unsupported'
    }
    if (report.status === 'error') {
      return 'Limit Exceeded'
    }
    if (isStale) {
      return 'Outdated'
    }
    return `${totalFindings} ${totalFindings === 1 ? 'Finding' : 'Findings'}`
  })()

  const visibleCategories = focusedCategory
    ? RESULT_CATEGORIES.filter((c) => c.id === focusedCategory)
    : RESULT_CATEGORIES

  return (
    <section className="surface-card results-panel" aria-label="Analysis results">
      <div className="results-header">
        <div className="results-title-wrap">
          <h2 className="results-title">Analysis Results</h2>
          <p className="results-subtitle">
            Target runtime: {selectedLanguageLabel}
            {report && report.status === 'completed'
              ? ` • Scanned at ${report.analyzedAt}`
              : ''}
          </p>
        </div>
        <span
          className={`badge ${
            isUnsupported || isError || isStale
              ? 'badge-warning'
              : report && totalFindings === 0
                ? 'badge-success'
                : 'badge-accent'
          }`}
        >
          {headerBadgeText}
        </span>
      </div>

      {isUnsupported ? (
        <div className="notice-banner is-warning" role="status">
          <AlertTriangle size={16} className="notice-banner-icon" />
          <div>
            <strong>{selectedLanguageLabel}</strong> advanced static analysis is
            not yet supported. Local rule-based checks are currently available
            for <strong>Python</strong> and <strong>JavaScript</strong>.
          </div>
        </div>
      ) : isError && report ? (
        <div className="notice-banner is-warning" role="alert">
          <AlertTriangle size={16} className="notice-banner-icon" />
          <div>{report.statusMessage}</div>
        </div>
      ) : report ? (
        <div
          className={`notice-banner ${totalFindings === 0 ? 'is-success' : ''}`}
          role="status"
        >
          {totalFindings === 0 ? (
            <CheckCircle2 size={16} className="notice-banner-icon" />
          ) : (
            <Info size={16} className="notice-banner-icon" />
          )}
          <div>
            <span>{report.statusMessage}</span>
            {isAiPending && (
              <span className="ai-pending-note">
                {' '}
                Requesting AI review...
              </span>
            )}
            {aiNotice && <span className="ai-fallback-note"> {aiNotice}</span>}
            {isStale && (
              <span className="stale-note">
                {' '}
                Code was modified after this scan — click Analyze Code to
                re-run.
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="notice-banner" role="status">
          <Info size={16} className="notice-banner-icon" />
          <div>
            Editor is ready. Click <strong>Analyze Code</strong> to run local
            rule-based static checks on your {selectedLanguageLabel} code.
          </div>
        </div>
      )}

      <div className="results-summary-bar">
        {RESULT_CATEGORIES.map((category) => {
          const Icon = CATEGORY_ICONS[category.id]
          const isSelected = focusedCategory === category.id
          const count =
            report && report.status === 'completed'
              ? report.counts[category.id]
              : '—'

          return (
            <button
              key={category.id}
              type="button"
              className={`summary-pill ${isSelected ? 'is-selected' : ''}`}
              aria-pressed={isSelected}
              onClick={() =>
                setFocusedCategory((prev) =>
                  prev === category.id ? null : category.id,
                )
              }
              title={
                isSelected
                  ? 'Click to show all categories'
                  : `Filter to ${category.title}`
              }
            >
              <div className="summary-pill-top">
                <Icon size={14} />
                <span className="summary-pill-count">{count}</span>
              </div>
              <span className="summary-pill-label">{category.title}</span>
            </button>
          )
        })}
      </div>

      <div className="results-sections">
        {visibleCategories.map((category) => {
          const Icon = CATEGORY_ICONS[category.id]
          const isHighlighted = focusedCategory === category.id
          const categoryFindings =
            report && report.status === 'completed'
              ? report.findings.filter((item) => item.category === category.id)
              : []

          return (
            <article
              key={category.id}
              className={`category-section ${isHighlighted ? 'is-highlighted' : ''}`}
            >
              <div className="category-card-header">
                <div className="category-card-title-group">
                  <div
                    className={`category-icon-box is-${category.id}`}
                    aria-hidden="true"
                  >
                    <Icon size={16} />
                  </div>
                  <div>
                    <h3 className="category-title">{category.title}</h3>
                    <p className="category-desc">{category.description}</p>
                  </div>
                </div>
                <span className="category-count-badge">
                  {isUnsupported
                    ? 'N/A'
                    : `${categoryFindings.length} ${categoryFindings.length === 1 ? 'item' : 'items'}`}
                </span>
              </div>

              {categoryFindings.length > 0 ? (
                <div className="findings-list">
                  {categoryFindings.map((finding) => (
                    <div key={finding.id} className="finding-item">
                      <div className="finding-item-header">
                        <div className="finding-title-row">
                          <span
                            className={`severity-badge is-${finding.severity}`}
                          >
                            {SEVERITY_LABELS[finding.severity]}
                          </span>
                          <span
                            className={`source-badge ${
                              finding.source === 'ai' ? 'is-ai' : 'is-static'
                            }`}
                          >
                            {finding.source === 'ai' ? 'AI' : 'Static'}
                          </span>
                          {finding.confidence && (
                            <span className="confidence-badge">
                              {finding.confidence} conf.
                            </span>
                          )}
                          <span className="finding-title">{finding.title}</span>
                        </div>
                        <button
                          type="button"
                          className="line-jump-btn"
                          onClick={() =>
                            onJumpToLine?.(finding.line, finding.column)
                          }
                          title={`Jump to line ${finding.line}`}
                        >
                          Line {finding.line}
                          {finding.column ? `:${finding.column}` : ''}
                        </button>
                      </div>

                      {finding.snippet && (
                        <code className="finding-snippet">
                          {finding.snippet}
                        </code>
                      )}

                      <p className="finding-explanation">
                        {finding.explanation}
                      </p>
                      <p className="finding-suggestion">
                        <strong>Suggestion:</strong> {finding.suggestion}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="category-empty">
                  <span className="category-empty-title">
                    {isUnsupported
                      ? `Not supported for ${selectedLanguageLabel}`
                      : report
                        ? category.emptyStateTitle
                        : 'Awaiting scan'}
                  </span>
                  <span className="category-empty-detail">
                    {isUnsupported
                      ? 'Rule-based static analysis is currently available for Python and JavaScript.'
                      : report
                        ? category.emptyStateDetail
                        : 'Run Analyze Code to inspect this category.'}
                  </span>
                </div>
              )}
            </article>
          )
        })}
      </div>
    </section>
  )
}
