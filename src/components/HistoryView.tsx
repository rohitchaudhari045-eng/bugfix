import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  Code2,
  History,
  Info,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import { SUPPORTED_LANGUAGES } from '../constants/languages'
import {
  clearHistoryRecords,
  deleteHistoryRecord,
  filterHistoryRecords,
  listHistoryRecords,
} from '../services/historyStore'
import type {
  AnalysisHistoryRecord,
  FindingSeverity,
  SupportedLanguageId,
} from '../types/codeguard'

interface HistoryViewProps {
  onOpenAnalyzer: () => void
}

const SEVERITY_ORDER: readonly FindingSeverity[] = [
  'critical',
  'high',
  'medium',
  'low',
  'info',
]

const SEVERITY_LABELS: Record<FindingSeverity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
}

const SOURCE_LABELS: Record<AnalysisHistoryRecord['source'], string> = {
  static: 'Static',
  ai: 'AI',
  hybrid: 'Hybrid',
}

function getLanguageLabel(id: SupportedLanguageId): string {
  return SUPPORTED_LANGUAGES.find((lang) => lang.id === id)?.label ?? id
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function HistoryView({ onOpenAnalyzer }: HistoryViewProps) {
  const [records, setRecords] = useState<AnalysisHistoryRecord[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [languageFilter, setLanguageFilter] = useState<
    'all' | SupportedLanguageId
  >('all')
  const [severityFilter, setSeverityFilter] = useState<
    'all' | FindingSeverity
  >('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [confirmClearAll, setConfirmClearAll] = useState(false)

  const loadRecords = useCallback(async () => {
    setIsLoading(true)
    setStorageError(null)
    try {
      const items = await listHistoryRecords()
      setRecords(items)
      setSelectedId((prev) => {
        if (prev && items.some((item) => item.id === prev)) {
          return prev
        }
        return items[0]?.id ?? null
      })
    } catch (error) {
      setStorageError(
        error instanceof Error
          ? error.message
          : 'Unable to load local analysis history.',
      )
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    listHistoryRecords()
      .then((items) => {
        if (!active) {
          return
        }
        setRecords(items)
        setSelectedId((prev) => {
          if (prev && items.some((item) => item.id === prev)) {
            return prev
          }
          return items[0]?.id ?? null
        })
      })
      .catch((error: unknown) => {
        if (!active) {
          return
        }
        setStorageError(
          error instanceof Error
            ? error.message
            : 'Unable to load local analysis history.',
        )
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    return () => {
      active = false
    }
  }, [])

  const filteredRecords = useMemo(
    () =>
      filterHistoryRecords(records, {
        query: searchQuery,
        language: languageFilter,
        severity: severityFilter,
      }),
    [records, searchQuery, languageFilter, severityFilter],
  )

  const selectedRecord = useMemo(
    () =>
      filteredRecords.find((item) => item.id === selectedId) ??
      filteredRecords[0] ??
      null,
    [filteredRecords, selectedId],
  )

  const handleDeleteOne = async (id: string) => {
    setStorageError(null)
    try {
      await deleteHistoryRecord(id)
      setRecords((prev) => {
        const next = prev.filter((item) => item.id !== id)
        if (selectedId === id) {
          setSelectedId(next[0]?.id ?? null)
        }
        return next
      })
    } catch (error) {
      setStorageError(
        error instanceof Error
          ? error.message
          : 'Failed to delete history entry.',
      )
    }
  }

  const handleClearAll = async () => {
    setStorageError(null)
    try {
      await clearHistoryRecords()
      setRecords([])
      setSelectedId(null)
      setConfirmClearAll(false)
    } catch (error) {
      setStorageError(
        error instanceof Error
          ? error.message
          : 'Failed to clear local history.',
      )
    }
  }

  return (
    <div className="history-shell">
      <div className="notice-banner history-privacy-banner" role="status">
        <Info size={16} className="notice-banner-icon" />
        <div>
          History is stored locally in this browser (IndexedDB). Submitted
          source code is not stored, and data is never sent to a server
          automatically. Clearing browser site data will remove local history.
        </div>
      </div>

      {storageError && (
        <div className="notice-banner is-warning history-error-banner" role="alert">
          <AlertTriangle size={16} className="notice-banner-icon" />
          <div className="history-error-row">
            <span>{storageError}</span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadRecords()}
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <section className="surface-card empty-panel" aria-label="Loading history">
          <div className="empty-icon-ring" aria-hidden="true">
            <History size={22} />
          </div>
          <h2 className="empty-title">Loading analysis history…</h2>
          <p className="empty-description">
            Reading saved diagnostic summaries from local browser storage.
          </p>
        </section>
      ) : records.length === 0 ? (
        <section className="surface-card empty-panel" aria-label="Analysis history">
          <div className="empty-icon-ring" aria-hidden="true">
            <History size={22} />
          </div>
          <h2 className="empty-title">No analysis history recorded</h2>
          <p className="empty-description">
            Run a Python or JavaScript scan in the Code Analyzer to save
            diagnostic summaries locally in this browser.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onOpenAnalyzer}
          >
            <Code2 size={16} />
            <span>Go to Code Analyzer</span>
          </button>
        </section>
      ) : (
        <>
          <section className="surface-card history-toolbar" aria-label="Filter history">
            <div className="history-filters">
              <div className="history-search-wrap">
                <Search size={15} className="history-search-icon" />
                <input
                  type="search"
                  aria-label="Search by analysis ID or language"
                  className="history-search-input"
                  placeholder="Search by analysis ID or language..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>

              <div className="select-control">
                <select
                  aria-label="Filter history by language"
                  className="language-select"
                  value={languageFilter}
                  onChange={(event) =>
                    setLanguageFilter(
                      event.target.value as 'all' | SupportedLanguageId,
                    )
                  }
                >
                  <option value="all">All Languages</option>
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang.id} value={lang.id}>
                      {lang.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="select-chevron" />
              </div>

              <div className="select-control">
                <select
                  aria-label="Filter history by severity"
                  className="language-select"
                  value={severityFilter}
                  onChange={(event) =>
                    setSeverityFilter(
                      event.target.value as 'all' | FindingSeverity,
                    )
                  }
                >
                  <option value="all">All Severities</option>
                  {SEVERITY_ORDER.map((sev) => (
                    <option key={sev} value={sev}>
                      {SEVERITY_LABELS[sev]}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="select-chevron" />
              </div>
            </div>

            <div className="history-clear-group">
              {confirmClearAll ? (
                <>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => void handleClearAll()}
                  >
                    Confirm Clear All
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setConfirmClearAll(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setConfirmClearAll(true)}
                >
                  <Trash2 size={14} />
                  <span>Clear All</span>
                </button>
              )}
            </div>
          </section>

          {filteredRecords.length === 0 ? (
            <section className="surface-card empty-panel">
              <h2 className="empty-title">No matching history records</h2>
              <p className="empty-description">
                Adjust your search query or language/severity filters to view
                saved scans.
              </p>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setSearchQuery('')
                  setLanguageFilter('all')
                  setSeverityFilter('all')
                }}
              >
                Reset Filters
              </button>
            </section>
          ) : (
            <div className="history-grid">
              <section
                className="surface-card history-list-panel"
                aria-label="Saved analyses"
              >
                <div className="results-header">
                  <div className="results-title-wrap">
                    <h2 className="results-title">Saved Scans</h2>
                    <p className="results-subtitle">
                      {filteredRecords.length} of {records.length}{' '}
                      {records.length === 1 ? 'record' : 'records'}
                    </p>
                  </div>
                </div>

                <div className="history-list">
                  {filteredRecords.map((record) => {
                    const isSelected = selectedRecord?.id === record.id
                    return (
                      <div
                        key={record.id}
                        className={`history-row ${isSelected ? 'is-selected' : ''}`}
                      >
                        <button
                          type="button"
                          className="history-row-main"
                          onClick={() => setSelectedId(record.id)}
                          aria-pressed={isSelected}
                        >
                          <div className="history-row-top">
                            <span className="history-row-lang">
                              {getLanguageLabel(record.language)}
                            </span>
                            <span
                              className={`source-badge ${
                                record.source === 'static' ? 'is-static' : 'is-ai'
                              }`}
                            >
                              {SOURCE_LABELS[record.source]}
                            </span>
                            <span className="category-count-badge">
                              {record.findings.length}{' '}
                              {record.findings.length === 1 ? 'finding' : 'findings'}
                            </span>
                          </div>
                          <div className="history-row-meta">
                            <span className="history-row-id">{record.id}</span>
                            <span>{formatTimestamp(record.timestamp)}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={() => void handleDeleteOne(record.id)}
                          aria-label={`Delete analysis ${record.id}`}
                          title="Delete record"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </section>

              {selectedRecord && (
                <section
                  className="surface-card history-detail-panel"
                  aria-label="Saved report details"
                >
                  <div className="results-header">
                    <div className="results-title-wrap">
                      <h2 className="results-title">
                        {getLanguageLabel(selectedRecord.language)} Scan Details
                      </h2>
                      <p className="results-subtitle">
                        {selectedRecord.id} •{' '}
                        {formatTimestamp(selectedRecord.timestamp)} •{' '}
                        {selectedRecord.analyzedLines} lines
                      </p>
                    </div>
                    <span className="badge badge-accent">
                      {SOURCE_LABELS[selectedRecord.source]}
                    </span>
                  </div>

                  <div className="history-detail-body">
                    <p className="finding-explanation">
                      {selectedRecord.statusMessage}
                    </p>

                    <div className="history-severity-strip">
                      {SEVERITY_ORDER.map((sev) => (
                        <div key={sev} className="history-sev-chip">
                          <span className={`severity-badge is-${sev}`}>
                            {SEVERITY_LABELS[sev]}
                          </span>
                          <span className="summary-pill-count">
                            {selectedRecord.severityCounts[sev]}
                          </span>
                        </div>
                      ))}
                    </div>

                    {selectedRecord.findings.length === 0 ? (
                      <div className="category-empty">
                        <span className="category-empty-title">
                          No findings recorded
                        </span>
                        <span className="category-empty-detail">
                          This scan completed with zero detected issues.
                        </span>
                      </div>
                    ) : (
                      <div className="findings-list">
                        {selectedRecord.findings.map((finding) => (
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
                                    finding.source === 'ai'
                                      ? 'is-ai'
                                      : 'is-static'
                                  }`}
                                >
                                  {finding.source === 'ai' ? 'AI' : 'Static'}
                                </span>
                                {finding.confidence && (
                                  <span className="confidence-badge">
                                    {finding.confidence} conf.
                                  </span>
                                )}
                                <span className="finding-title">
                                  {finding.title}
                                </span>
                              </div>
                              <span className="category-count-badge">
                                Line {finding.line}
                                {finding.column ? `:${finding.column}` : ''}
                              </span>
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
                    )}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
