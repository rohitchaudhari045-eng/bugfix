import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, RefreshCw } from 'lucide-react'
import {
  describeBackendHealth,
  getCachedBackendHealth,
  type BackendHealthStatus,
} from '../services/analyzeClient'
import type { AnalyzerPreferences } from '../types/codeguard'

interface SettingsViewProps {
  preferences: AnalyzerPreferences
  onUpdatePreferences: (next: AnalyzerPreferences) => void
}

export function SettingsView({
  preferences,
  onUpdatePreferences,
}: SettingsViewProps) {
  const [health, setHealth] = useState<BackendHealthStatus | null>(null)
  const [isCheckingHealth, setIsCheckingHealth] = useState(true)

  const handleRefreshHealth = useCallback(() => {
    setIsCheckingHealth(true)
    void getCachedBackendHealth({ forceRefresh: true })
      .then((status) => {
        setHealth(status)
      })
      .finally(() => {
        setIsCheckingHealth(false)
      })
  }, [])

  useEffect(() => {
    let active = true
    void getCachedBackendHealth()
      .then((status) => {
        if (active) {
          setHealth(status)
        }
      })
      .finally(() => {
        if (active) {
          setIsCheckingHealth(false)
        }
      })
    return () => {
      active = false
    }
  }, [])

  const engineStatus = describeBackendHealth(health, isCheckingHealth)

  const toggleField = (
    field: 'minimap' | 'wordWrap' | 'lineNumbers',
  ) => {
    onUpdatePreferences({
      ...preferences,
      [field]: !preferences[field],
    })
  }

  return (
    <div className="settings-grid">
      <section className="surface-card settings-card">
        <div>
          <h2 className="info-card-title">Monaco Editor Preferences</h2>
          <p className="setting-help">
            Customize how code is displayed in the Code Analyzer.
          </p>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Font Size</div>
            <div className="setting-help">Editor text size in pixels</div>
          </div>
          <div className="select-control">
            <select
              aria-label="Editor font size"
              className="language-select"
              value={preferences.fontSize}
              onChange={(event) =>
                onUpdatePreferences({
                  ...preferences,
                  fontSize: Number(event.target.value),
                })
              }
            >
              <option value={12}>12 px</option>
              <option value={14}>14 px</option>
              <option value={16}>16 px</option>
              <option value={18}>18 px</option>
            </select>
            <ChevronDown size={14} className="select-chevron" />
          </div>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Tab Size</div>
            <div className="setting-help">Indentation width in spaces</div>
          </div>
          <div className="select-control">
            <select
              aria-label="Editor tab size"
              className="language-select"
              value={preferences.tabSize}
              onChange={(event) =>
                onUpdatePreferences({
                  ...preferences,
                  tabSize: Number(event.target.value),
                })
              }
            >
              <option value={2}>2 spaces</option>
              <option value={4}>4 spaces</option>
            </select>
            <ChevronDown size={14} className="select-chevron" />
          </div>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Minimap</div>
            <div className="setting-help">Show code overview on the right</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.minimap}
            aria-label="Toggle minimap"
            className={`toggle-btn ${preferences.minimap ? 'is-on' : ''}`}
            onClick={() => toggleField('minimap')}
          >
            <span className="toggle-knob" />
          </button>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Word Wrap</div>
            <div className="setting-help">Wrap long lines to viewport width</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.wordWrap}
            aria-label="Toggle word wrap"
            className={`toggle-btn ${preferences.wordWrap ? 'is-on' : ''}`}
            onClick={() => toggleField('wordWrap')}
          >
            <span className="toggle-knob" />
          </button>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Line Numbers</div>
            <div className="setting-help">Display line numbers in gutter</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.lineNumbers}
            aria-label="Toggle line numbers"
            className={`toggle-btn ${preferences.lineNumbers ? 'is-on' : ''}`}
            onClick={() => toggleField('lineNumbers')}
          >
            <span className="toggle-knob" />
          </button>
        </div>
      </section>

      <section className="surface-card settings-card">
        <div className="category-card-header">
          <div>
            <h2 className="info-card-title">Analysis Engine Status</h2>
            <p className="setting-help">
              Live backend and local static runtime status for BugFix.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleRefreshHealth}
            disabled={isCheckingHealth}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Backend API</div>
            <div className="setting-help">{engineStatus.apiDetail}</div>
          </div>
          <span className={`badge badge-${engineStatus.apiBadgeTone}`}>
            {engineStatus.apiBadgeLabel}
          </span>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">AI Provider</div>
            <div className="setting-help">{engineStatus.aiDetail}</div>
          </div>
          <span className={`badge badge-${engineStatus.aiBadgeTone}`}>
            {engineStatus.aiBadgeLabel}
          </span>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Supported Runtimes</div>
            <div className="setting-help">
              Python, JavaScript (local static); Java, C++ (unsupported)
            </div>
          </div>
          <span className="badge badge-accent">4 Languages</span>
        </div>
      </section>
    </div>
  )
}
