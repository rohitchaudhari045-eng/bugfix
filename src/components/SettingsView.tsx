import { ChevronDown } from 'lucide-react'
import type { AnalyzerPreferences } from '../types/codeguard'

interface SettingsViewProps {
  preferences: AnalyzerPreferences
  onUpdatePreferences: (next: AnalyzerPreferences) => void
}

export function SettingsView({
  preferences,
  onUpdatePreferences,
}: SettingsViewProps) {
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
        <div>
          <h2 className="info-card-title">Analysis Engine Status</h2>
          <p className="setting-help">
            Backend integration details for BugFix.
          </p>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Connection State</div>
            <div className="setting-help">
              No AI analysis endpoint is configured yet
            </div>
          </div>
          <span className="badge badge-warning">Disconnected</span>
        </div>

        <div className="setting-row">
          <div>
            <div className="setting-label">Supported Runtimes</div>
            <div className="setting-help">
              Python, JavaScript, Java, C++
            </div>
          </div>
          <span className="badge badge-accent">4 Languages</span>
        </div>
      </section>
    </div>
  )
}
