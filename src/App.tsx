import { useState } from 'react'
import './App.css'
import { CodeAnalyzerView } from './components/CodeAnalyzerView'
import { DashboardView } from './components/DashboardView'
import { HistoryView } from './components/HistoryView'
import { SettingsView } from './components/SettingsView'
import { Sidebar } from './components/Sidebar'
import { TopBar } from './components/TopBar'
import { SUPPORTED_LANGUAGES } from './constants/languages'
import type {
  AnalyzerPreferences,
  NavSection,
  SupportedLanguageId,
} from './types/codeguard'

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
      />

      <div className="main-region">
        <TopBar
          activeSection={activeSection}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
        />

        <main className="workspace-content">
          {activeSection === 'dashboard' && (
            <DashboardView onOpenAnalyzer={handleOpenAnalyzer} />
          )}

          {activeSection === 'analyzer' && (
            <CodeAnalyzerView
              selectedLanguage={selectedLanguage}
              onChangeLanguage={setSelectedLanguage}
              codeByLanguage={codeByLanguage}
              onChangeCode={handleChangeCode}
              preferences={preferences}
            />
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
        </main>
      </div>
    </div>
  )
}

export default App
