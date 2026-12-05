import { Suspense, lazy, useEffect, useState } from 'react'
import './App.css'
import { CodeAnalyzerView } from './components/CodeAnalyzerView'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { SUPPORTED_LANGUAGES } from './constants/languages'
import {
  getCachedBackendHealth,
  type BackendHealthStatus,
} from './services/analyzeClient'
import type {
  AnalyzerPreferences,
  NavSection,
  SupportedLanguageId,
} from './types/codeguard'

const DashboardView = lazy(() =>
  import('./components/DashboardView').then((m) => ({
    default: m.DashboardView,
  })),
)
const HistoryView = lazy(() =>
  import('./components/HistoryView').then((m) => ({
    default: m.HistoryView,
  })),
)
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
)

function createInitialCodeMap(): Record<SupportedLanguageId, string> {
  return SUPPORTED_LANGUAGES.reduce(
    (acc, lang) => {
      acc[lang.id] = lang.starterCode
      return acc
    },
    {} as Record<SupportedLanguageId, string>,
  )
}

const DEFAULT_PREFERENCES: AnalyzerPreferences = {
  fontSize: 14,
  tabSize: 4,
  minimap: false,
  wordWrap: true,
  lineNumbers: true,
}

export function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('analyzer')
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [selectedLanguage, setSelectedLanguage] =
    useState<SupportedLanguageId>('python')
  const [codeByLanguage, setCodeByLanguage] = useState<
    Record<SupportedLanguageId, string>
  >(createInitialCodeMap)
  const [preferences, setPreferences] =
    useState<AnalyzerPreferences>(DEFAULT_PREFERENCES)
  const [backendHealth, setBackendHealth] =
    useState<BackendHealthStatus | null>(null)
  const [isCheckingHealth, setIsCheckingHealth] = useState(true)

  useEffect(() => {
    let active = true
    void getCachedBackendHealth().then((status) => {
      if (active) {
        setBackendHealth(status)
        setIsCheckingHealth(false)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const handleChangeCode = (language: SupportedLanguageId, nextCode: string) => {
    setCodeByLanguage((prev) => ({
      ...prev,
      [language]: nextCode,
    }))
  }

  const handleOpenAnalyzer = (language?: SupportedLanguageId) => {
    if (language) {
      setSelectedLanguage(language)
    }
    setActiveSection('analyzer')
  }

  return (
    <div className="app-shell">
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        backendHealth={backendHealth}
        isCheckingHealth={isCheckingHealth}
      />

      <div className="main-region">
        <TopBar
          activeSection={activeSection}
          isMobileMenuOpen={isMobileMenuOpen}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          backendHealth={backendHealth}
          isCheckingHealth={isCheckingHealth}
        />

        <main className="workspace-content">
          {activeSection === 'analyzer' && (
            <CodeAnalyzerView
              selectedLanguage={selectedLanguage}
              onChangeLanguage={setSelectedLanguage}
              codeByLanguage={codeByLanguage}
              onChangeCode={handleChangeCode}
              preferences={preferences}
              backendHealth={backendHealth}
              onUpdateBackendHealth={setBackendHealth}
            />
          )}

          <Suspense
            fallback={
              <div className="surface-card" role="status" aria-live="polite">
                Loading workspace view…
              </div>
            }
          >
            {activeSection === 'dashboard' && (
              <DashboardView onOpenAnalyzer={handleOpenAnalyzer} />
            )}

            {activeSection === 'history' && (
              <HistoryView onOpenAnalyzer={() => handleOpenAnalyzer()} />
            )}

            {activeSection === 'settings' && (
              <SettingsView
                preferences={preferences}
                onUpdatePreferences={setPreferences}
              />
            )}
          </Suspense>
        </main>
      </div>
    </div>
  )
}

export default App
