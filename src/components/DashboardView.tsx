import {
  ArrowRight,
  Bug,
  Code2,
  Gauge,
  Lightbulb,
  ShieldAlert,
} from 'lucide-react'
import { RESULT_CATEGORIES, SUPPORTED_LANGUAGES } from '../constants/languages'
import type { SupportedLanguageId } from '../types/codeguard'

interface DashboardViewProps {
  onOpenAnalyzer: (language?: SupportedLanguageId) => void
}

const STAT_CARDS = [
  {
    label: 'Bugs Detected',
    value: '—',
    note: 'Run a scan in Code Analyzer',
    icon: Bug,
  },
  {
    label: 'Security Risks',
    value: '—',
    note: 'Run a scan in Code Analyzer',
    icon: ShieldAlert,
  },
  {
    label: 'Code Quality',
    value: '—',
    note: 'Run a scan in Code Analyzer',
    icon: Gauge,
  },
  {
    label: 'Suggestions',
    value: '—',
    note: 'Run a scan in Code Analyzer',
    icon: Lightbulb,
  },
] as const

export function DashboardView({ onOpenAnalyzer }: DashboardViewProps) {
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

      <section className="metrics-grid" aria-label="Analysis overview">
        {STAT_CARDS.map(({ label, value, note, icon: Icon }) => (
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
