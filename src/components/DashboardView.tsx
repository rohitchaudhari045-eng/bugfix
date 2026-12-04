import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bug,
  Code2,
  History,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { RESULT_CATEGORIES, SUPPORTED_LANGUAGES } from '../constants/languages'
import {
  computeDashboardMetrics,
  HISTORY_UPDATED_EVENT,
  listHistoryRecords,
  type DashboardMetrics,
} from '../services/historyStore'
import type { SupportedLanguageId } from '../types/codeguard'

interface DashboardViewProps {
  onOpenAnalyzer: (language?: SupportedLanguageId) => void
}

function getLanguageLabel(id: SupportedLanguageId | null): string {
  if (!id) {
    return 'Unknown'
  }
  return SUPPORTED_LANGUAGES.find((lang) => lang.id === id)?.label ?? id
}

function formatRecentTimestamp(iso: string | null): string {
  if (!iso) {
    return 'None'
  }
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return 'None'
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function DashboardView({ onOpenAnalyzer }: DashboardViewProps) {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [storageError, setStorageError] = useState<string | null>(null)

  const refreshMetrics = useCallback(() => {
    setIsLoading(true)
    setStorageError(null)
    listHistoryRecords()
      .then((records) => {
        setMetrics(computeDashboardMetrics(records))
      })
      .catch((error: unknown) => {
        setStorageError(
          error instanceof Error
            ? error.message
            : 'Unable to read local analysis history.',
        )
      })
      .finally(() => {
        setIsLoading(false)
      })
  }, [])

  useEffect(() => {
    let active = true
    listHistoryRecords()
      .then((records) => {
        if (active) {
          setMetrics(computeDashboardMetrics(records))
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setStorageError(
            error instanceof Error
              ? error.message
              : 'Unable to read local analysis history.',
          )
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false)
        }
      })

    const handleHistoryChange = () => {
      listHistoryRecords()
        .then((records) => {
          if (active) {
            setMetrics(computeDashboardMetrics(records))
            setStorageError(null)
          }
        })
        .catch(() => {})
    }

    window.addEventListener(HISTORY_UPDATED_EVENT, handleHistoryChange)
    return () => {
      active = false
      window.removeEventListener(HISTORY_UPDATED_EVENT, handleHistoryChange)
    }
  }, [])

  const totalAnalysesValue = isLoading
    ? '…'
    : storageError || !metrics
      ? '—'
      : String(metrics.totalAnalyses)

  const totalFindingsValue = isLoading
    ? '…'
    : storageError || !metrics
      ? '—'
      : String(metrics.totalFindings)

  const highSeverityValue = isLoading
    ? '…'
    : storageError || !metrics
      ? '—'
      : String(metrics.highSeverityFindings)

  const recentActivityValue = isLoading
    ? '…'
    : storageError || !metrics
      ? '—'
      : formatRecentTimestamp(metrics.lastScanAt)

  const recentActivityNote = isLoading
    ? 'Reading local history'
    : storageError
      ? 'History unavailable'
      : metrics && metrics.lastScanAt
        ? `Latest: ${getLanguageLabel(metrics.lastLanguage)}`
        : 'No scans recorded yet'

  const statCards = [
    {
      label: 'Total Analyses',
      value: totalAnalysesValue,
      note: isLoading
        ? 'Reading local history'
        : storageError
          ? 'History unavailable'
          : metrics?.totalAnalyses === 0
            ? 'Run a scan in Code Analyzer'
            : 'Saved in browser IndexedDB',
      icon: History,
    },
    {
      label: 'Total Findings',
      value: totalFindingsValue,
      note: isLoading
        ? 'Reading local history'
        : storageError
          ? 'History unavailable'
          : metrics?.totalFindings === 0
            ? 'Zero issues recorded'
            : 'Across all saved scans',
      icon: Bug,
    },
    {
      label: 'High Severity',
      value: highSeverityValue,
      note: isLoading
        ? 'Reading local history'
        : storageError
          ? 'History unavailable'
          : 'Critical & High findings',
      icon: ShieldAlert,
    },
    {
      label: 'Recent Activity',
      value: recentActivityValue,
      note: recentActivityNote,
      icon: Activity,
    },
  ] as const

  return (
    <>
      <section className="surface-card dashboard-hero">
        <div className="hero-copy">
          <h2 className="hero-title">BugFix — Find Bugs. Fix Code.</h2>
          <p className="hero-description">
            Inspect Python and JavaScript snippets with local, zero-execution
            static analysis in the Monaco-powered Code Analyzer. Java and C++
            editor templates are available with explicit unsupported-analysis
            notices.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onOpenAnalyzer()}
        >
          <Code2 size={16} />
          <span>Open Code Analyzer</span>
          <ArrowRight size={15} />
        </button>
      </section>

      {storageError && (
        <div className="notice-banner is-warning history-error-banner" role="alert">
          <AlertTriangle size={16} className="notice-banner-icon" />
          <div className="history-error-row">
            <span>{storageError}</span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={refreshMetrics}
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
          </div>
        </div>
      )}

      <section className="metrics-grid" aria-label="Analysis overview">
        {statCards.map(({ label, value, note, icon: Icon }) => (
          <article key={label} className="surface-card metric-card">
            <div className="metric-top">
              <span>{label}</span>
              <Icon size={16} />
            </div>
            <div className="metric-value">{value}</div>
            <div className="metric-note">{note}</div>
          </article>
        ))}
      </section>

      <section className="dashboard-panels">
        <div className="surface-card info-card">
          <div>
            <h3 className="info-card-title">Supported Languages</h3>
            <p className="setting-help">
              Select a language to launch the Code Analyzer with a starter
              template.
            </p>
          </div>
          <div className="language-pill-grid">
            {SUPPORTED_LANGUAGES.map((lang) => (
              <button
                key={lang.id}
                type="button"
                className="language-tile"
                onClick={() => onOpenAnalyzer(lang.id)}
              >
                <span className="language-tile-name">{lang.label}</span>
                <span className="language-tile-ext">{lang.fileExtension}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="surface-card info-card">
          <div>
            <h3 className="info-card-title">Diagnostic Categories</h3>
            <p className="setting-help">
              Findings are organized across four structured assessment pillars:
            </p>
          </div>
          <div className="pillar-list">
            {RESULT_CATEGORIES.map((category) => (
              <div key={category.id} className="pillar-row">
                <div className="pillar-row-top">
                  <span className="category-title">{category.title}</span>
                  <span className="category-count-badge">Active</span>
                </div>
                <p className="category-desc">{category.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  )
}
